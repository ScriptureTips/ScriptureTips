import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  checkLayout,
  DEFAULT_LAYOUT,
  type LayoutSettings,
  layoutSettings,
  type PrintSettings,
  withPrint,
} from "@scripturetips/book";
import {
  and,
  asc,
  desc,
  edition,
  editionRelease,
  editionReleaseChapter,
  eq,
  releaseCheckpoint,
  sql,
} from "@scripturetips/db";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database, isUniqueViolation } from "../database.ts";
import {
  type ContentBook,
  type ContentCollection,
  type ContentVerse,
  type EditionContent,
  EditionContentService,
} from "./edition-content.service.ts";
import { type EditionRow, EditionsService } from "./editions.service.ts";

/** What a release keeps beside its chapters' text. */
export type ReleaseContent = Omit<EditionContent, "books"> & {
  /** The links and annotations the edition printed (builds don't print them yet). */
  readonly collections: ContentCollection[];
  /** The books it holds, in order, with their chapter counts. */
  readonly contents: readonly { readonly osis: string; readonly chapters: number }[];
};

/** A paper size, in mm. */
export interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** Rows written at a time. */
const CHAPTERS_AT_ONCE = 100;

/** What a release's card shows of the settings it was last previewed, or published, with. */
export interface ReleaseCard {
  readonly width: number;
  readonly height: number;
  readonly margins: LayoutSettings["format"]["margins"];
  /** The full build's page count, once there's one. */
  readonly pages: number | null;
  /** How it's bound: a saddle-stitched book's PDFs include its sheets (`booklets.pdf`). */
  readonly binding: LayoutSettings["format"]["binding"];
}

export interface ReleaseView {
  readonly id: string;
  readonly edition: { readonly id: string; readonly title: string; readonly slug: string };
  /** Its release version; null while it's a draft. */
  readonly version: number | null;
  /** The publication name, given when it was published; null while it's a draft. */
  readonly name: string | null;
  /** The user's name for it; null for releases made before they were named. */
  readonly label: string | null;
  /** The paper size chosen when it was made; null for releases made before it was asked. */
  readonly page: PageSize | null;
  readonly createdAt: string;
  readonly publishedAt: string | null;
  /** The books it holds, in order, with their chapter counts. */
  readonly books: ReleaseContent["contents"];
  readonly card: ReleaseCard | null;
}

export type ReleaseRow = typeof editionRelease.$inferSelect;

/**
 * The releases of the user's editions (book-designer.md §8). Making one keeps a copy of the
 * edition's content as it is then, which nothing changes; its checkpoints hold how it's printed
 * (`CheckpointsService`), and publishing it locks it.
 */
@Injectable()
export class ReleasesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(EditionsService) private readonly editions: EditionsService,
    @Inject(EditionContentService) private readonly editionContent: EditionContentService,
  ) {}

  /** The edition's releases, published first (by version, newest first), then drafts, newest first. */
  async list(owner: User, editionId: string): Promise<ReleaseView[]> {
    const e = await this.editions.own(owner, editionId);
    const rows = await this.db
      .select()
      .from(editionRelease)
      .where(eq(editionRelease.editionId, e.id))
      .orderBy(sql`${editionRelease.version} desc nulls last`, desc(editionRelease.createdAt));
    return Promise.all(rows.map((r) => this.view(e, r)));
  }

  /**
   * A new draft release, named and with its paper size: a copy of the edition's content now.
   * Refused when the edition has a release of that name, the size can't hold a book, a license
   * doesn't let the text be used or changed at all, or there's no text.
   */
  async create(
    owner: User,
    editionId: string,
    { name, page }: { name: string; page: PageSize },
  ): Promise<ReleaseView> {
    const e = await this.editions.own(owner, editionId);
    const problem = checkLayout({
      ...DEFAULT_LAYOUT,
      format: { ...DEFAULT_LAYOUT.format, ...page },
    });
    if (problem) throw new BadRequestException({ code: problem });
    const taken = () => new ConflictException({ code: "release-name-taken" });
    // Asked before the content is gathered, which takes a while; the index settles a race.
    const [same] = await this.db
      .select({ id: editionRelease.id })
      .from(editionRelease)
      .where(
        and(
          eq(editionRelease.editionId, e.id),
          sql`lower(${editionRelease.label}) = lower(${name})`,
        ),
      );
    if (same) throw taken();
    const { books, ...rest } = await this.editionContent.gather(owner, e);
    const chapters = books.flatMap((b) =>
      b.chapters.map((ch) => ({ book: b.osis, chapter: ch.chapter, verses: ch.verses })),
    );
    if (chapters.length === 0) throw new BadRequestException({ code: "nothing-to-build" });
    const content: ReleaseContent = {
      ...rest,
      collections: await this.editionContent.collections(e.id),
      contents: books.map((b) => ({ osis: b.osis, chapters: b.chapters.length })),
    };
    const write = this.db.transaction(async (tx) => {
      const [made] = await tx
        .insert(editionRelease)
        .values({ editionId: e.id, content, label: name, page })
        .returning();
      if (!made) throw new Error("no release");
      for (let i = 0; i < chapters.length; i += CHAPTERS_AT_ONCE)
        await tx
          .insert(editionReleaseChapter)
          .values(
            chapters
              .slice(i, i + CHAPTERS_AT_ONCE)
              .map((ch, j) => ({ ...ch, releaseId: made.id, position: i + j })),
          );
      return made;
    });
    const row = await write.catch((error: unknown) => {
      throw isUniqueViolation(error) ? taken() : error;
    });
    return this.view(e, row);
  }

  async get(owner: User, id: string): Promise<ReleaseView> {
    const { release, edition: e } = await this.own(owner, id);
    return this.view(e, release);
  }

  /** The user's release `id` with its edition, or a 404. */
  async own(owner: User, id: string): Promise<{ release: ReleaseRow; edition: EditionRow }> {
    const [found] = await this.db
      .select({ release: editionRelease, editionId: edition.id })
      .from(editionRelease)
      .innerJoin(edition, eq(edition.id, editionRelease.editionId))
      .where(and(eq(editionRelease.id, id), eq(edition.ownerId, owner.id)));
    if (!found) throw new NotFoundException({ code: "unknown-release" });
    return { release: found.release, edition: await this.editions.own(owner, found.editionId) };
  }

  /**
   * The content a release keeps, in reading order; only `book`'s if it's given, read from the
   * database alone (a whole Bible's chapters take some 130 MB of memory once read). The release
   * is the caller's to have checked (`own`).
   */
  async content(release: ReleaseRow, only?: string): Promise<EditionContent> {
    const rows = await this.db
      .select()
      .from(editionReleaseChapter)
      .where(
        and(
          eq(editionReleaseChapter.releaseId, release.id),
          only === undefined ? undefined : eq(editionReleaseChapter.book, only),
        ),
      )
      .orderBy(asc(editionReleaseChapter.position));
    const books: ContentBook[] = [];
    for (const r of rows) {
      let book = books.at(-1);
      if (book?.osis !== r.book) {
        book = { osis: r.book, chapters: [] };
        books.push(book);
      }
      book.chapters.push({ chapter: r.chapter, verses: r.verses as ContentVerse[] });
    }
    return { ...(release.content as ReleaseContent), books };
  }

  private async view(e: EditionRow, r: ReleaseRow): Promise<ReleaseView> {
    // The card shows the settings it was published with, or a draft's latest.
    const [shown] = await this.db
      .select({
        settings: releaseCheckpoint.settings,
        print: releaseCheckpoint.print,
        pages: releaseCheckpoint.pages,
      })
      .from(releaseCheckpoint)
      .where(
        r.checkpointId
          ? eq(releaseCheckpoint.id, r.checkpointId)
          : eq(releaseCheckpoint.releaseId, r.id),
      )
      .orderBy(desc(releaseCheckpoint.createdAt))
      .limit(1);
    const own = shown ? layoutSettings(shown.settings as LayoutSettings).format : null;
    // As it's bound now: its print settings, where it has its own.
    const format = own && shown?.print ? withPrint(own, shown.print as PrintSettings) : own;
    return {
      id: r.id,
      edition: { id: e.id, title: e.title, slug: e.slug },
      version: r.version,
      name: r.name,
      label: r.label,
      page: r.page as PageSize | null,
      createdAt: r.createdAt.toISOString(),
      publishedAt: r.publishedAt?.toISOString() ?? null,
      books: (r.content as ReleaseContent).contents,
      card: format
        ? {
            width: format.width,
            height: format.height,
            margins: format.margins,
            pages: shown?.pages ?? null,
            binding: format.binding,
          }
        : null,
    };
  }
}
