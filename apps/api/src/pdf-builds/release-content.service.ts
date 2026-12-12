import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  type ContentChoice,
  type Inline,
  type LayoutSettings,
  layoutSettings,
  noteEntry,
  noteFrom,
} from "@scripturetips/book";
import {
  and,
  asc,
  editionRelease,
  editionReleaseChapter,
  eq,
  inArray,
  sql,
  translation,
  translatorNote,
  verseText,
} from "@scripturetips/db";
import { attributionFor, canIncludeNotes } from "@scripturetips/licenses";
import type { User } from "../auth/session.ts";
import { plainText } from "../compilations/wording.ts";
import { DATABASE, type Database } from "../database.ts";
import {
  type ContentCollection,
  type ContentVerse,
  EditionContentService,
} from "./edition-content.service.ts";
import { EditionTranslatorNotesService } from "./edition-translator-notes.service.ts";
import { ReleaseBuildService } from "./release-build.service.ts";
import {
  abbreviations,
  type ContentWords,
  collectionKey,
  contentWords,
  isRef,
  itemsOf,
  noteSources,
  type ReleaseNoteSource,
} from "./release-content.ts";
import { type ReleaseContent, type ReleaseRow, ReleasesService } from "./releases.service.ts";
import { addNotes, regroup } from "./translator-notes.ts";

/** A passage, as canonical OSIS. */
interface Span {
  readonly start: string;
  readonly end: string;
}

/** What the build editor's *Content* tool shows of a release (book-designer.md §8). */
export interface ContentView {
  /** Its books, in order, with their chapter and word counts. */
  readonly books: readonly {
    readonly osis: string;
    readonly chapters: number;
    readonly words: number;
  }[];
  /**
   * The translations whose notes it has (`own`: the compilation's), the books they're in, and
   * their words in each book.
   */
  readonly notes: readonly (Omit<ReleaseNoteSource, "text"> & {
    readonly words: Readonly<Record<string, number>>;
  })[];
  /** Its collections, by key, with their links and annotations. */
  readonly collections: readonly {
    readonly key: string;
    readonly title: string;
    readonly items: readonly ContentItem[];
  }[];
}

/** A book's translator's notes in some of its chapters, for the *Notes on this page* tool. */
export interface PageNotes {
  /** By translation (`own`: the compilation's), in the order they're first found. */
  readonly sources: readonly {
    readonly id: string;
    readonly abbreviation: string;
    readonly name: string;
    readonly notes: readonly {
      /** Its ID in the book (`noteEntry`), what `ContentChoice.entries` leaves out. */
      readonly entry: string;
      /** Its verse, "3:16". */
      readonly ref: string;
      readonly text: string;
    }[];
  }[];
}

/** What can be imported into a release: the user's collections, and translations' notes. */
export interface ImportChoices {
  /** The user's collections it hasn't, with their items as they read now (shown to tick). */
  readonly collections: readonly { id: string; title: string; items: readonly ContentItem[] }[];
  /** Translations with notes it hasn't: those whose license doesn't let them in aren't `allowed`. */
  readonly translations: readonly {
    id: string;
    abbreviation: string;
    name: string;
    allowed: boolean;
  }[];
}

/**
 * A release's content for the build editor's *Content* tool (book-designer.md §8): what it holds,
 * and importing a collection or another translation's notes into a draft. An import is left out of
 * the release's settings and its build's, so they still describe what it was previewed and built
 * with.
 */
@Injectable()
export class ReleaseContentService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ReleasesService) private readonly releases: ReleasesService,
    @Inject(ReleaseBuildService) private readonly builds: ReleaseBuildService,
    @Inject(EditionContentService) private readonly editionContent: EditionContentService,
    @Inject(EditionTranslatorNotesService)
    private readonly translatorNotes: EditionTranslatorNotesService,
  ) {}

  async view(owner: User, releaseId: string): Promise<ContentView> {
    const { release } = await this.releases.own(owner, releaseId);
    return this.viewOf(release);
  }

  /**
   * The translator's notes on a book's chapters `from` to `to`, by translation, each with its
   * verse and text (the *Notes on this page* tool, book-designer.md §8).
   */
  async pageNotes(
    owner: User,
    releaseId: string,
    book: string,
    from: number,
    to: number,
  ): Promise<PageNotes> {
    const { release } = await this.releases.own(owner, releaseId);
    const held = release.content as ReleaseContent;
    const rows = await this.db
      .select({ chapter: editionReleaseChapter.chapter, verses: editionReleaseChapter.verses })
      .from(editionReleaseChapter)
      .where(
        and(
          eq(editionReleaseChapter.releaseId, release.id),
          eq(editionReleaseChapter.book, book),
          sql`${editionReleaseChapter.chapter} between ${from} and ${to}`,
        ),
      )
      .orderBy(asc(editionReleaseChapter.position));
    const named = new Map((await noteSources(this.db, release)).map((n) => [n.id, n]));
    const byAbbreviation = abbreviations(held);
    const sources = new Map<string, { entry: string; ref: string; text: string }[]>();
    for (const r of rows)
      for (const v of r.verses as (ContentVerse & { chapter?: number; verse?: number })[]) {
        const chapter = v.chapter ?? r.chapter;
        const verse = v.verse ?? 0;
        for (const n of v.notes as { position?: number; body?: Inline[] }[]) {
          const id = noteFrom(v, n, byAbbreviation);
          const list = sources.get(id) ?? [];
          list.push({
            entry: noteEntry(chapter, verse, n.position ?? -1),
            ref: `${chapter}:${verse}`,
            // Without the note's own reference ("3:16 "), which the verse says already.
            text: plainText((n.body ?? []).filter((x) => !isRef(x)))
              .replace(/\s+/g, " ")
              .trim(),
          });
          sources.set(id, list);
        }
      }
    return {
      sources: [...sources].map(([id, notes]) => ({
        id,
        abbreviation: named.get(id)?.abbreviation ?? id,
        name: named.get(id)?.name ?? id,
        notes,
      })),
    };
  }

  /** The user's collections and the translations with notes that the release hasn't. */
  async importable(owner: User, releaseId: string): Promise<ImportChoices> {
    const { release } = await this.releases.own(owner, releaseId);
    const held = release.content as ReleaseContent;
    const notes = await noteSources(this.db, release);
    const taken = new Set(held.collections.flatMap((c) => (c.id ? [c.id] : [])));
    // Each with its items, shown to tick before it's imported (the owner's design, 2026-12-08).
    const mine = (await this.editionContent.ownCollections(owner))
      .filter((c) => c.id !== undefined && !taken.has(c.id))
      .map((c) => ({ id: c.id as string, title: c.title, items: itemsView(c) }));
    const noted = await this.db
      .selectDistinct({ id: verseText.translationId })
      .from(translatorNote)
      .innerJoin(verseText, eq(verseText.id, translatorNote.verseTextId));
    // A translation whose notes it has is offered only when they came with its text alone and the
    // release has text from other translations, whose verses could have its notes too.
    const textSources = held.sources
      .map((s) => s.catalogId)
      .filter((id) => !notes.some((n) => n.id === id && !n.text));
    const has = new Set(
      notes
        .filter((n) => !n.text || n.imported || textSources.every((id) => id === n.id))
        .map((n) => n.id),
    );
    const translations = (
      noted.length
        ? await this.db
            .select()
            .from(translation)
            .where(
              inArray(
                translation.id,
                noted.map((n) => n.id),
              ),
            )
            .orderBy(asc(translation.abbreviation))
        : []
    )
      .filter((t) => !has.has(t.catalogId))
      .map((t) => ({
        id: t.catalogId,
        abbreviation: t.abbreviation,
        name: t.name,
        allowed: canIncludeNotes(t.licenseKey),
      }));
    return { collections: mine, translations };
  }

  /** Copies the user's collection into a draft release, its items as they read now. */
  async importCollection(owner: User, releaseId: string, id: string): Promise<ContentView> {
    const { release } = await this.builds.idleDraft(owner, releaseId);
    const held = release.content as ReleaseContent;
    if (held.collections.some((c) => c.id === id))
      throw new ConflictException({ code: "collection-already-imported" });
    const copy = await this.editionContent.collection(owner, id);
    if (!copy) throw new NotFoundException({ code: "unknown-collection" });
    const items = itemsOf(copy);
    await this.db.transaction(async (tx) => {
      await tx
        .update(editionRelease)
        .set({ content: { ...held, collections: [...held.collections, copy] } })
        .where(eq(editionRelease.id, release.id));
      const key = collectionKey(copy, held.collections.length);
      await leaveOut(tx, release.id, items.length ? { annotations: { [key]: items } } : {});
    });
    return this.viewOf(await this.reread(release));
  }

  /**
   * Adds another translation's notes to a draft release, on the first verse of the release each
   * is on, where its license lets them in. Credited like a translation that supplies only notes.
   */
  async importNotes(owner: User, releaseId: string, catalogId: string): Promise<ContentView> {
    const { release } = await this.builds.idleDraft(owner, releaseId);
    const held = release.content as ReleaseContent;
    const notes = await noteSources(this.db, release);
    // Its notes may be in already with its text, on the books it's the text of: they're added to
    // the others (`importable`).
    const had = notes.find((n) => n.id === catalogId);
    if (had && (!had.text || had.imported))
      throw new ConflictException({ code: "notes-already-imported" });
    const [t] = await this.db
      .select()
      .from(translation)
      .where(eq(translation.catalogId, catalogId));
    if (!t) throw new NotFoundException({ code: "unknown-translation" });
    if (!canIncludeNotes(t.licenseKey)) throw new BadRequestException({ code: "notes-excluded" });
    await this.db.transaction(async (tx) => {
      const books: string[] = [];
      // A Bible book at a time: a whole Bible's chapters take too much memory at once.
      for (const { osis } of held.contents) {
        // A book that has its notes already (with its text) is left as it is, so the settings
        // saved before print it as they did.
        if (had?.books.includes(osis)) continue;
        const rows = await tx
          .select({
            position: editionReleaseChapter.position,
            verses: editionReleaseChapter.verses,
          })
          .from(editionReleaseChapter)
          .where(
            and(
              eq(editionReleaseChapter.releaseId, release.id),
              eq(editionReleaseChapter.book, osis),
            ),
          )
          .orderBy(asc(editionReleaseChapter.position));
        const chapters = rows.map((r) => r.verses as ContentVerse[]);
        const verses = chapters.flat();
        // Not onto its own text's verses, which have its notes (a verse it's left with none).
        const own = new Set(
          verses.filter((v) => v.source === t.catalogId).flatMap((v) => v.canonical),
        );
        const others = (await this.translatorNotes.notes([t], verses)).filter(
          (n) => !n.canonical.some((c) => own.has(c)),
        );
        if (others.length === 0) continue;
        const { verses: noted, added } = addNotes(verses, others);
        if (added === 0) continue;
        books.push(osis);
        const runs = regroup(noted, chapters);
        for (const [i, r] of rows.entries()) {
          const run = runs[i] ?? [];
          if (run.every((v, j) => v === chapters[i]?.[j])) continue;
          await tx
            .update(editionReleaseChapter)
            .set({ verses: run })
            .where(
              and(
                eq(editionReleaseChapter.releaseId, release.id),
                eq(editionReleaseChapter.position, r.position),
              ),
            );
        }
      }
      if (books.length === 0) throw new BadRequestException({ code: "no-notes-in-release" });
      const text = held.sources.some((s) => s.catalogId === t.catalogId);
      const a = attributionFor(t.licenseKey);
      // Its notes' words are counted again with the notes added (`contentWords`).
      const { noteWords: _counted, ...kept } = held;
      const content: ReleaseContent = {
        ...kept,
        notes: had
          ? notes.map((n) =>
              n.id === catalogId
                ? {
                    ...n,
                    imported: true,
                    books: held.contents
                      .map((b) => b.osis)
                      .filter((b) => n.books.includes(b) || books.includes(b)),
                  }
                : n,
            )
          : [
              ...notes,
              {
                id: t.catalogId,
                abbreviation: t.abbreviation,
                name: t.name,
                text,
                books,
                imported: true,
              },
            ],
        sources: text
          ? held.sources
          : [...held.sources, { catalogId: t.catalogId, abbreviation: t.abbreviation }],
        attributions:
          a && !held.attributions.some((x) => x.source === t.catalogId)
            ? [
                ...held.attributions,
                {
                  source: t.catalogId,
                  abbreviation: t.abbreviation,
                  designation: a.designation,
                  statement: a.statement,
                  links: a.links,
                } as ReleaseContent["attributions"][number],
              ]
            : held.attributions,
      };
      await tx.update(editionRelease).set({ content }).where(eq(editionRelease.id, release.id));
      await leaveOut(tx, release.id, { notes: { [t.catalogId]: books } });
    });
    return this.viewOf(await this.reread(release));
  }

  private async reread(release: ReleaseRow): Promise<ReleaseRow> {
    const [row] = await this.db
      .select()
      .from(editionRelease)
      .where(eq(editionRelease.id, release.id));
    if (!row) throw new NotFoundException({ code: "unknown-release" });
    return row;
  }

  private async viewOf(release: ReleaseRow): Promise<ContentView> {
    const held = release.content as ReleaseContent;
    const notes = await noteSources(this.db, release);
    const words: ContentWords = await contentWords(this.db, release);
    return {
      books: held.contents.map((b) => ({ ...b, words: words.books[b.osis] ?? 0 })),
      notes: notes.map(({ id, abbreviation, name, books }) => ({
        id,
        abbreviation,
        name,
        books,
        words: words.notes[id] ?? {},
      })),
      collections: held.collections.map((c, i) => ({
        key: collectionKey(c, i),
        title: c.title,
        items: itemsView(c),
      })),
    };
  }
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** A link or annotation of a collection, as the *Content* tool shows it. */
export interface ContentItem {
  readonly id: string;
  readonly kind: "link" | "annotation";
  readonly source: Span;
  /** A link's other end. */
  readonly target: Span | null;
  /** An annotation's text, or a link's note. */
  readonly text: string | null;
}

/** A collection's items as the *Content* tool shows them: its links, then its annotations. */
function itemsView(c: ContentCollection): ContentItem[] {
  return [
    ...c.links.map((l) => ({
      id: l.id,
      kind: "link" as const,
      source: l.source,
      target: l.target,
      text: l.note,
    })),
    ...c.annotations.map((a) => ({
      id: a.id,
      kind: "annotation" as const,
      source: a.source,
      target: null,
      text: a.body,
    })),
  ];
}

/**
 * Leaves what was imported out of the release's settings and its build's: they still describe
 * what it was previewed and built with, and it keeps its previews and PDFs.
 */
async function leaveOut(tx: Tx, releaseId: string, out: ContentChoice): Promise<void> {
  if (!out.notes && !out.annotations) return;
  const [r] = await tx
    .select({ settings: editionRelease.settings, builtSettings: editionRelease.builtSettings })
    .from(editionRelease)
    .where(eq(editionRelease.id, releaseId));
  if (!r) return;
  // Added to what they leave out already: a translation imported onto more books may have some
  // of its books left out.
  const joined = (
    had: Readonly<Record<string, readonly string[]>> | undefined,
    more: Readonly<Record<string, readonly string[]>> | undefined,
  ) => {
    const all: Record<string, string[]> = Object.fromEntries(
      Object.entries(had ?? {}).map(([k, ids]) => [k, [...ids]]),
    );
    for (const [k, ids] of Object.entries(more ?? {}))
      all[k] = [...new Set([...(all[k] ?? []), ...ids])];
    return all;
  };
  const without = (stored: unknown): LayoutSettings | null => {
    if (!stored) return null;
    const s = layoutSettings(stored as LayoutSettings);
    return layoutSettings({
      ...s,
      content: {
        ...s.content,
        notes: joined(s.content?.notes, out.notes),
        annotations: joined(s.content?.annotations, out.annotations),
      },
    });
  };
  await tx
    .update(editionRelease)
    .set({ settings: without(r.settings), builtSettings: without(r.builtSettings) })
    .where(eq(editionRelease.id, releaseId));
}

/** A note's reference to its verse (USFM `fr`). */
