/**
 * What a release holds, for the build editor's *Content* tool (book-designer.md §8): its books,
 * the translations whose translator's notes it has (by book), and its collections; and what a
 * release's choice (`ContentChoice`, packages/book) prints of them. Previews and full builds
 * print the same.
 *
 * Kept free of Nest, as `../prepare` uses it.
 */

import {
  type Attribution,
  type ContentChoice,
  type ContentIndex,
  chosenBook,
  noteFrom,
  OWN_NOTES,
  printsBook,
} from "@scripturetips/book";
import {
  and,
  type Database,
  editionRelease,
  editionReleaseChapter,
  eq,
  inArray,
  sql,
  translation,
} from "@scripturetips/db";
import { countWords } from "@scripturetips/reference/light";
import { printedItems, withItems } from "./annotation-notes.ts";
import type { ContentCollection } from "./edition-content.service.ts";

/** A translation whose notes a release has, and the books they're in, in the release's order. */
export interface ReleaseNoteSource {
  /** Its catalog ID, or `OWN_NOTES` for the compilation's own notes. */
  readonly id: string;
  readonly abbreviation: string;
  readonly name: string;
  /** Its text is printed too: it's credited for that, whatever notes are left out. */
  readonly text: boolean;
  readonly books: readonly string[];
  /**
   * Its notes were imported (the Content tool), onto the books whose verses aren't all its own
   * text: they aren't offered again.
   */
  readonly imported?: boolean;
}

/** What a release's `content` holds that this reads (apps/api `ReleaseContent`). */
export interface HeldContent {
  readonly title: string;
  readonly abbreviation: string;
  readonly attributions: readonly Attribution[];
  readonly sources: readonly { readonly catalogId: string; readonly abbreviation: string }[];
  readonly collections: readonly ContentCollection[];
  readonly contents: readonly { readonly osis: string; readonly chapters: number }[];
  /** Kept once it's been worked out (releases made before it have none until then). */
  readonly notes?: readonly ReleaseNoteSource[];
  /** Each book's words (`contentWords`), kept once they've been counted: its text is fixed. */
  readonly words?: Readonly<Record<string, number>>;
  /** The rule they were counted with (`WORD_RULE`). */
  readonly wordRule?: number;
  /** Its translator's notes' words by source and book, kept until notes are imported. */
  readonly noteWords?: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

/** The words of a verse's content: its text runs, wherever they're nested. */
export function wordsOf(content: unknown): number {
  let text = "";
  const walk = (node: unknown) => {
    if (typeof node === "string") text += node;
    else if (Array.isArray(node)) for (const n of node) walk(n);
    else if (node && typeof node === "object" && "content" in node) walk(node.content);
  };
  walk(content);
  // A reference ("John 3:16") is one word (packages/reference `countWords`).
  return countWords(text);
}

/**
 * The rule the kept counts were made with (`content.wordRule`): counts kept under another are
 * made again. 2: a reference is one word (the owner's rule, 2026-12-08); 3: and whatever is shaped
 * like one, as translator's notes cite them (the same day).
 */
export const WORD_RULE = 3;

/** A note's reference to its verse (USFM `fr`), which the verse says already. */
export const isRef = (n: unknown): boolean =>
  typeof n === "object" &&
  n !== null &&
  (n as { type?: unknown }).type === "char" &&
  (n as { marker?: unknown }).marker === "fr";

/** The words of a release, by book, and of its translator's notes, by note source and book. */
export interface ContentWords {
  readonly books: Record<string, number>;
  readonly notes: Record<string, Record<string, number>>;
}

/**
 * The words of each of a release's books and of its translator's notes, as *Choose compilation*
 * counts them (`wordsOf`; a note without its reference), for the *Books* and *Translator's
 * notes* tools (the owner's request, 2026-12-08). Counted a book at a time (a whole Bible takes
 * too much memory at once) the first time, then kept on the release, each under its own key, so a
 * write of the content beside them can't lose them or what it was written with. Its text is
 * fixed; its notes change on an import of another translation's, which drops `noteWords`.
 */
export async function contentWords(
  db: Database,
  release: { readonly id: string; readonly content: unknown },
): Promise<ContentWords> {
  const content = release.content as HeldContent;
  if (content.words && content.noteWords && content.wordRule === WORD_RULE)
    return { books: { ...content.words }, notes: { ...content.noteWords } };
  const byAbbreviation = abbreviations(content);
  const books: Record<string, number> = {};
  const notes: Record<string, Record<string, number>> = {};
  for (const { osis } of content.contents) {
    const rows = await db
      .select({ verses: editionReleaseChapter.verses })
      .from(editionReleaseChapter)
      .where(
        and(eq(editionReleaseChapter.releaseId, release.id), eq(editionReleaseChapter.book, osis)),
      );
    let words = 0;
    for (const v of rows.flatMap(
      (r) => r.verses as { source?: string; content?: unknown; notes?: unknown[] }[],
    )) {
      words += wordsOf(v.content);
      for (const n of v.notes ?? []) {
        const id = noteFrom(
          v.source !== undefined ? { source: v.source, notes: [] } : { notes: [] },
          n,
          byAbbreviation,
        );
        const body = ((n as { body?: unknown[] }).body ?? []).filter((x) => !isRef(x));
        const of = notes[id] ?? {};
        of[osis] = (of[osis] ?? 0) + wordsOf(body);
        notes[id] = of;
      }
    }
    books[osis] = words;
  }
  await db
    .update(editionRelease)
    .set({
      content: sql`jsonb_set(jsonb_set(jsonb_set(${editionRelease.content}, '{words}', ${JSON.stringify(books)}::jsonb), '{noteWords}', ${JSON.stringify(notes)}::jsonb), '{wordRule}', ${String(WORD_RULE)}::jsonb)`,
    })
    .where(eq(editionRelease.id, release.id));
  return { books, notes };
}

/** A collection's key in its release: its ID, or for one kept before IDs were, its place. */
export const collectionKey = (c: ContentCollection, i: number): string => c.id ?? `#${i + 1}`;

/** The items of a collection, by ID: its links, then its annotations. */
export const itemsOf = (c: ContentCollection): string[] => [
  ...c.links.map((l) => l.id),
  ...c.annotations.map((a) => a.id),
];

/** Translation abbreviations to catalog IDs, for the notes added from other translations. */
export const abbreviations = (content: HeldContent): Map<string, string> =>
  new Map(content.sources.map((s) => [s.abbreviation, s.catalogId]));

/**
 * The translations whose notes the release has. Worked out from its chapters the first time
 * (in the database, a whole Bible's are too many to read) and kept in its content.
 */
export async function noteSources(
  db: Database,
  release: { readonly id: string; readonly content: unknown },
): Promise<ReleaseNoteSource[]> {
  const content = release.content as HeldContent;
  if (content.notes) return [...content.notes];
  const rows = await db.execute<{
    book: string;
    from: string | null;
    own: boolean;
    source: string | null;
  }>(sql`
    select c.book, n->>'from' as "from", coalesce(n->>'origin' = 'own', false) as own,
        v->>'source' as source, min(c.position) as at
      from edition_release_chapter c
        cross join lateral jsonb_array_elements(c.verses) v
        cross join lateral jsonb_array_elements(coalesce(v->'notes', '[]'::jsonb)) n
      where c.release_id = ${release.id}
      group by 1, 2, 3, 4
      order by at`);
  const texts = await db.execute<{ source: string }>(sql`
    select distinct v->>'source' as source
      from edition_release_chapter c cross join lateral jsonb_array_elements(c.verses) v
      where c.release_id = ${release.id} and v->>'source' is not null`);
  const byAbbreviation = abbreviations(content);
  const books = new Map<string, string[]>();
  for (const r of rows) {
    const note = {
      ...(r.from !== null ? { from: r.from } : {}),
      ...(r.own ? { origin: "own" } : {}),
    };
    const id = noteFrom(
      r.source !== null ? { source: r.source, notes: [] } : { notes: [] },
      note,
      byAbbreviation,
    );
    const of = books.get(id) ?? [];
    if (!of.includes(r.book)) of.push(r.book);
    books.set(id, of);
  }
  const order = new Map(content.contents.map((b, i) => [b.osis, i]));
  const catalog = [...books.keys()].filter((id) => id !== OWN_NOTES);
  const named = catalog.length
    ? await db
        .select({
          id: translation.catalogId,
          abbreviation: translation.abbreviation,
          name: translation.name,
        })
        .from(translation)
        .where(inArray(translation.catalogId, catalog))
    : [];
  const text = new Set([...texts].map((r) => r.source));
  const notes = [...books].map(([id, of]): ReleaseNoteSource => {
    const t = named.find((n) => n.id === id);
    return {
      id,
      abbreviation: id === OWN_NOTES ? content.abbreviation : (t?.abbreviation ?? id),
      name: id === OWN_NOTES ? content.title : (t?.name ?? id),
      text: id !== OWN_NOTES && text.has(id),
      books: of.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)),
    };
  });
  // The compilation's own first, then the translations its text is from, then the others.
  notes.sort(
    (a, b) =>
      Number(b.id === OWN_NOTES) - Number(a.id === OWN_NOTES) ||
      Number(b.text) - Number(a.text) ||
      a.abbreviation.localeCompare(b.abbreviation),
  );
  await db
    .update(editionRelease)
    .set({ content: { ...content, notes } })
    .where(eq(editionRelease.id, release.id));
  return notes;
}

/** What the release holds, for keeping a choice to it (`withinRelease`, packages/book). */
export const contentIndex = (
  content: HeldContent,
  notes: readonly ReleaseNoteSource[],
): ContentIndex => ({
  books: content.contents.map((b) => b.osis),
  notes: Object.fromEntries(notes.map((n) => [n.id, n.books])),
  annotations: Object.fromEntries(
    content.collections.map((c, i) => [collectionKey(c, i), itemsOf(c)]),
  ),
});

/**
 * The credits printed with a choice: a translation that supplies only notes isn't credited when
 * none of its notes are printed.
 */
export function credited(
  attributions: readonly Attribution[],
  notes: readonly ReleaseNoteSource[],
  choice: ContentChoice | undefined,
): Attribution[] {
  const silent = new Set(
    notes
      .filter(
        (n) =>
          !n.text &&
          n.books.every((b) => !printsBook(choice, b) || choice?.notes?.[n.id]?.includes(b)),
      )
      .map((n) => n.id),
  );
  return attributions.filter((a) => !silent.has(a.source));
}

/**
 * The books printed with a choice, each with the notes left out taken from it, and the
 * annotations and links it prints added to its verses as notes (`withItems`).
 */
export const chosenBooks = <
  B extends {
    readonly osis: string;
    readonly chapters: readonly {
      readonly verses: readonly {
        readonly source?: string;
        readonly canonical?: readonly string[];
        readonly content: unknown;
        readonly notes: readonly unknown[];
      }[];
    }[];
  },
>(
  books: readonly B[],
  content: HeldContent,
  choice: ContentChoice | undefined,
): B[] => {
  const byAbbreviation = abbreviations(content);
  const items = printedItems(content.collections, choice, collectionKey);
  return books
    .filter((b) => printsBook(choice, b.osis))
    .map((b) => withItems(chosenBook(b, choice, byAbbreviation), items));
};
