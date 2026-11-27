import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  and,
  asc,
  edition,
  editionRelease,
  editionReleaseChapter,
  eq,
  ne,
  sql,
} from "@scripturetips/db";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database } from "../database.ts";
import {
  type ContentBook,
  type ContentCollection,
  type ContentVerse,
  type EditionContent,
  EditionContentService,
} from "./edition-content.service.ts";
import { EditionsService } from "./editions.service.ts";

/** What a release keeps beside its chapters' text. */
export type ReleaseContent = Omit<EditionContent, "books"> & {
  /** The links and annotations the edition printed (builds don't print them yet). */
  readonly collections: ContentCollection[];
};

/** Rows written at a time. */
const CHAPTERS_AT_ONCE = 100;

export interface ReleaseView {
  readonly id: string;
  /** Its number among its edition's releases (the R of R1E2). */
  readonly number: number;
  readonly title: string;
  /** False for a release made before releases kept their content: it can't be built. */
  readonly hasContent: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

type Row = typeof editionRelease.$inferSelect;

const view = (r: Row): ReleaseView => ({
  id: r.id,
  number: r.number,
  title: r.title,
  hasContent: r.content !== null,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

/**
 * The releases of the user's editions (book-designer.md §4, §8). Creating one keeps a copy of the
 * edition's content as it is then, which nothing changes, under the edition's next number; only
 * its name can be changed. How it's printed is each of its builds'.
 */
@Injectable()
export class ReleasesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(EditionsService) private readonly editions: EditionsService,
    @Inject(EditionContentService) private readonly editionContent: EditionContentService,
  ) {}

  async get(owner: User, slug: string, editionId: string, id: string): Promise<ReleaseView> {
    const e = await this.editions.own(owner, slug, editionId);
    return view(await this.row(e.id, id));
  }

  async create(owner: User, slug: string, editionId: string, title: string): Promise<ReleaseView> {
    const e = await this.editions.own(owner, slug, editionId);
    // Asked first: gathering a whole Bible takes a while.
    await this.nameFree(e.id, title);
    const { books, ...rest } = await this.editionContent.gather(owner, slug, e);
    const chapters = books.flatMap((b) =>
      b.chapters.map((ch) => ({ book: b.osis, chapter: ch.chapter, verses: ch.verses })),
    );
    if (chapters.length === 0) throw new BadRequestException({ code: "nothing-to-build" });
    const content: ReleaseContent = {
      ...rest,
      collections: await this.editionContent.collections(e.id),
    };
    const row = await this.db.transaction(async (tx) => {
      // The edition's row is held until the release is in, so numbers go out one at a time.
      const [counted] = await tx
        .update(edition)
        .set({ releaseCount: sql`${edition.releaseCount} + 1` })
        .where(eq(edition.id, e.id))
        .returning({ number: edition.releaseCount });
      if (!counted) throw new NotFoundException({ code: "unknown-edition" });
      const [made] = await tx
        .insert(editionRelease)
        .values({ editionId: e.id, number: counted.number, title, content })
        .onConflictDoNothing()
        .returning();
      // Undone with the rest, so the number isn't lost.
      if (!made) throw new ConflictException({ code: "release-title-taken" });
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
    return view(row);
  }

  /**
   * The content a release keeps, in reading order; a 409 for one that keeps none. The release is
   * the caller's to have checked (`get`).
   */
  async content(releaseId: string): Promise<EditionContent> {
    const [release] = await this.db
      .select({ content: editionRelease.content })
      .from(editionRelease)
      .where(eq(editionRelease.id, releaseId));
    if (!release?.content) throw new ConflictException({ code: "release-without-content" });
    const rows = await this.db
      .select()
      .from(editionReleaseChapter)
      .where(eq(editionReleaseChapter.releaseId, releaseId))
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

  async rename(
    owner: User,
    slug: string,
    editionId: string,
    id: string,
    title: string,
  ): Promise<ReleaseView> {
    const e = await this.editions.own(owner, slug, editionId);
    const existing = await this.row(e.id, id);
    await this.nameFree(e.id, title, existing.id);
    const [row] = await this.db
      .update(editionRelease)
      .set({ title, updatedAt: new Date() })
      .where(eq(editionRelease.id, existing.id))
      .returning();
    return view(row ?? existing);
  }

  /** A 409 if another of the edition's releases has the name. */
  private async nameFree(editionId: string, title: string, own?: string): Promise<void> {
    const [taken] = await this.db
      .select({ id: editionRelease.id })
      .from(editionRelease)
      .where(
        and(
          eq(editionRelease.editionId, editionId),
          eq(editionRelease.title, title),
          own ? ne(editionRelease.id, own) : undefined,
        ),
      );
    if (taken) throw new ConflictException({ code: "release-title-taken" });
  }

  /** The edition's release `id`, or a 404. */
  private async row(editionId: string, id: string): Promise<Row> {
    const [found] = await this.db
      .select()
      .from(editionRelease)
      .where(and(eq(editionRelease.id, id), eq(editionRelease.editionId, editionId)));
    if (!found) throw new NotFoundException({ code: "unknown-release" });
    return found;
  }
}
