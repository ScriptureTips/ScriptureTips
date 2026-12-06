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
  compilation,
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
  type EditionSource,
} from "./edition-content.service.ts";
import {
  type EditionRow,
  EditionsService,
  type EditionView,
  mayPrint,
} from "./editions.service.ts";
import { copyDesigns } from "./page-designs.ts";
import type { ReleaseNoteSource } from "./release-content.ts";

/** What a release keeps beside its chapters' text. */
export type ReleaseContent = Omit<EditionContent, "books"> & {
  /** The links and annotations the edition printed (builds don't print them yet). */
  readonly collections: ContentCollection[];
  /** The books it holds, in order, with their chapter counts. */
  readonly contents: readonly { readonly osis: string; readonly chapters: number }[];
  /** The translations whose notes it has, by book, once worked out (`noteSources`). */
  readonly notes?: readonly ReleaseNoteSource[];
};

/** A paper size, in mm. */
export interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** Rows written at a time. */
const CHAPTERS_AT_ONCE = 100;

/** A chapter as a release keeps it. */
interface ChapterRow {
  readonly book: string;
  readonly chapter: number;
  readonly verses: ContentVerse[];
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** A 400 when the paper size can't hold a book. */
function checkPage(page: PageSize): void {
  const problem = checkLayout({ ...DEFAULT_LAYOUT, format: { ...DEFAULT_LAYOUT.format, ...page } });
  if (problem) throw new BadRequestException({ code: problem });
}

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
  /** Its edition, and the slug of the compilation it was made from (null once that's deleted). */
  readonly edition: { readonly id: string; readonly title: string; readonly slug: string | null };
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
   * A new edition of one of the user's compilations, with its first release (book-designer.md
   * §8): a copy of the compilation's text now, with the translator's notes of the translations
   * it's from where their licenses let them in, on the paper size chosen. Neither is made if the
   * release is refused: the size can't hold a book, a license doesn't let the text be used or
   * changed at all, or there's no text. Collections and other translations' notes are imported
   * into it later (the *Content* tool).
   */
  async createEdition(
    owner: User,
    { compilation: slug, title, page }: { compilation: string; title: string; page: PageSize },
  ): Promise<{ edition: EditionView; release: ReleaseView }> {
    mayPrint(owner);
    const [c] = await this.db
      .select()
      .from(compilation)
      .where(and(eq(compilation.ownerId, owner.id), eq(compilation.slug, slug.toLowerCase())));
    if (!c) throw new NotFoundException({ code: "unknown-compilation" });
    checkPage(page);
    const taken = await this.snapshot(owner, { compilationId: c.id, slug: c.slug });
    const made = await this.db.transaction(async (tx) => {
      const [e] = await tx
        .insert(edition)
        .values({ compilationId: c.id, ownerId: owner.id, title })
        .returning();
      if (!e) throw new Error("no edition");
      return this.write(tx, e.id, taken, { label: null, page });
    });
    return {
      edition: await this.editions.get(owner, made.editionId),
      release: await this.get(owner, made.id),
    };
  }

  /**
   * A copy of a release, published or not (book-designer.md §8, *Make a copy*): a new draft in
   * the same edition, named, with its content and every checkpoint's settings and print settings,
   * and its page designs, each as its latest version, placed nowhere (docs/designer.md §9). Not
   * its PDFs, previews or arrangements: the copy is built again. Refused when the edition has a
   * release of that name.
   */
  async copy(owner: User, releaseId: string, name: string): Promise<ReleaseView> {
    const { release, edition: e } = await this.own(owner, releaseId);
    await this.nameFree(e.id, name);
    const write = this.db.transaction(async (tx) => {
      const [made] = await tx
        .insert(editionRelease)
        .values({ editionId: e.id, content: release.content, label: name, page: release.page })
        .returning();
      if (!made) throw new Error("no release");
      await tx.execute(sql`
        insert into ${editionReleaseChapter} (release_id, position, book, chapter, verses)
          select ${made.id}, position, book, chapter, verses from ${editionReleaseChapter}
            where release_id = ${release.id}`);
      await tx.execute(sql`
        insert into ${releaseCheckpoint} (release_id, settings, key, print, created_at)
          select ${made.id}, settings, key, print, created_at from ${releaseCheckpoint}
            where release_id = ${release.id}`);
      await copyDesigns(tx, { releaseId: release.id }, made.id);
      return made;
    });
    const row = await write.catch((error: unknown) => {
      throw isUniqueViolation(error)
        ? new ConflictException({ code: "release-name-taken" })
        : error;
    });
    return this.view(e, row);
  }

  /**
   * Renames a release (its `name`, unlike any other of the edition's; null for none) or its
   * edition (`title`, which all its releases share): the only place either is renamed.
   */
  async rename(
    owner: User,
    releaseId: string,
    to: { title?: string | undefined; name?: string | null | undefined },
  ): Promise<ReleaseView> {
    const { release, edition: e } = await this.own(owner, releaseId);
    // A published release is locked; its edition's name, which all its releases share, isn't.
    if (to.name !== undefined && release.publishedAt)
      throw new ConflictException({ code: "release-published" });
    if (to.title !== undefined)
      await this.db
        .update(edition)
        .set({ title: to.title, updatedAt: new Date() })
        .where(eq(edition.id, e.id));
    if (to.name !== undefined) {
      if (to.name !== null && to.name.toLowerCase() !== release.label?.toLowerCase())
        await this.nameFree(e.id, to.name);
      await this.db
        .update(editionRelease)
        .set({ label: to.name, updatedAt: new Date() })
        .where(eq(editionRelease.id, release.id))
        .catch((error: unknown) => {
          throw isUniqueViolation(error)
            ? new ConflictException({ code: "release-name-taken" })
            : error;
        });
    }
    return this.get(owner, release.id);
  }

  /** Every release of the user's editions: by edition, oldest first, then as `list` orders them. */
  async all(owner: User): Promise<ReleaseView[]> {
    mayPrint(owner);
    const rows = await this.db
      .select({ release: editionRelease })
      .from(editionRelease)
      .innerJoin(edition, eq(edition.id, editionRelease.editionId))
      .where(eq(edition.ownerId, owner.id))
      .orderBy(
        asc(edition.createdAt),
        asc(edition.id),
        sql`${editionRelease.version} desc nulls last`,
        desc(editionRelease.createdAt),
      );
    const editions = new Map<string, EditionRow>();
    const out: ReleaseView[] = [];
    for (const { release } of rows) {
      let e = editions.get(release.editionId);
      if (!e) {
        e = await this.editions.own(owner, release.editionId);
        editions.set(e.id, e);
      }
      out.push(await this.view(e, release));
    }
    return out;
  }

  /** A 409 when the edition has a release of that name, whatever its capitals. */
  private async nameFree(editionId: string, name: string): Promise<void> {
    const [same] = await this.db
      .select({ id: editionRelease.id })
      .from(editionRelease)
      .where(
        and(
          eq(editionRelease.editionId, editionId),
          sql`lower(${editionRelease.label}) = lower(${name})`,
        ),
      );
    if (same) throw new ConflictException({ code: "release-name-taken" });
  }

  /**
   * What a first release keeps of its compilation: refused if there's no text. Collections are
   * imported into it later.
   */
  private async snapshot(
    owner: User,
    from: EditionSource,
  ): Promise<{ content: ReleaseContent; chapters: ChapterRow[] }> {
    const { books, ...rest } = await this.editionContent.gather(owner, from);
    const chapters = books.flatMap((b) =>
      b.chapters.map((ch) => ({ book: b.osis, chapter: ch.chapter, verses: ch.verses })),
    );
    if (chapters.length === 0) throw new BadRequestException({ code: "nothing-to-build" });
    return {
      content: {
        ...rest,
        collections: [],
        contents: books.map((b) => ({ osis: b.osis, chapters: b.chapters.length })),
      },
      chapters,
    };
  }

  /** Writes a release of the edition with its chapters, in the transaction given. */
  private async write(
    tx: Tx,
    editionId: string,
    { content, chapters }: { content: ReleaseContent; chapters: ChapterRow[] },
    { label, page }: { label: string | null; page: PageSize },
  ): Promise<ReleaseRow> {
    const [made] = await tx
      .insert(editionRelease)
      .values({ editionId, content, label, page })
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
