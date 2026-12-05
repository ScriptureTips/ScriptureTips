/**
 * What a release prints of its content (book-designer.md §8, the build editor's *Content* tool):
 * its books, in the release's order unless sorted, each translation's translator's notes by book,
 * and its annotations, all of them unless left out. A checkpoint keeps what's left out, and the
 * order, with its settings, so settings made before there was a choice keep their key. Pure.
 */

/** What's left out, by id, and the books' order; nothing is changed when it's undefined. */
export interface ContentChoice {
  /** Books left out, by OSIS ID. */
  readonly books?: readonly string[];
  /**
   * The books in the order they're printed, by OSIS ID, when it isn't the release's: those it
   * doesn't name follow, in the release's order (`bookOrder`).
   */
  readonly order?: readonly string[];
  /**
   * Translator's notes left out: by translation (its catalog ID, or `OWN_NOTES` for the
   * compilation's own), the books whose notes are.
   */
  readonly notes?: Readonly<Record<string, readonly string[]>>;
  /** Annotations left out: by collection (its key in the release), the items that are. */
  readonly annotations?: Readonly<Record<string, readonly string[]>>;
  /**
   * Translator's notes left out one by one (the *Notes on this page* tool): by book (OSIS), each
   * as its verse and its place among the verse's notes, `chapter:verse:position` (`noteEntry`).
   */
  readonly entries?: Readonly<Record<string, readonly string[]>>;
}

/** A translator's note's ID in its book, for `ContentChoice.entries`. */
export const noteEntry = (chapter: number, verse: number, position: number): string =>
  `${chapter}:${verse}:${position}`;

const ENTRY = /^\d+:\d+:\d+$/;

/** A choice as a request may send it, any part of it undefined. */
export type LooseChoice = { readonly [K in keyof ContentChoice]?: ContentChoice[K] | undefined };

/** The compilation's own translator's notes, which are no translation's. */
export const OWN_NOTES = "own";

const list = (ids: readonly string[] | undefined): string[] => [...new Set(ids ?? [])].sort();

function byKey(
  map: Readonly<Record<string, readonly string[]>> | undefined,
): Record<string, string[]> | undefined {
  const entries = Object.keys(map ?? {})
    .sort()
    .map((k) => [k, list(map?.[k])] as const)
    .filter(([, ids]) => ids.length > 0);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/**
 * The choice in one form whatever order it came in: its lists sorted (the order of books kept as
 * it is), without repeats, and without what leaves nothing out; undefined when nothing is.
 */
export function contentChoice(c: LooseChoice | undefined): ContentChoice | undefined {
  const books = list(c?.books);
  const order = [...new Set(c?.order ?? [])];
  const notes = byKey(c?.notes);
  const annotations = byKey(c?.annotations);
  const entries = byKey(
    Object.fromEntries(
      Object.entries(c?.entries ?? {}).map(([k, ids]) => [k, ids.filter((id) => ENTRY.test(id))]),
    ),
  );
  const out: ContentChoice = {
    ...(books.length > 0 ? { books } : {}),
    ...(order.length > 0 ? { order } : {}),
    ...(notes ? { notes } : {}),
    ...(annotations ? { annotations } : {}),
    ...(entries ? { entries } : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
}

/** What a release holds, for `withinRelease`. */
export interface ContentIndex {
  /** In the release's order. */
  readonly books: readonly string[];
  /** Each translation with notes in it, by key, and the books they're in. */
  readonly notes: Readonly<Record<string, readonly string[]>>;
  /** Each collection, by key, and its items. */
  readonly annotations: Readonly<Record<string, readonly string[]>>;
}

/**
 * The choice with only what the release holds: ids it doesn't have would make another key. The
 * order is kept only when it isn't the release's own.
 */
export function withinRelease(
  c: ContentChoice | undefined,
  held: ContentIndex,
): ContentChoice | undefined {
  const keep = (ids: readonly string[] | undefined, of: readonly string[] | undefined) =>
    (ids ?? []).filter((id) => of?.includes(id));
  const within = (
    map: Readonly<Record<string, readonly string[]>> | undefined,
    of: Readonly<Record<string, readonly string[]>>,
  ) => Object.fromEntries(Object.entries(map ?? {}).map(([k, ids]) => [k, keep(ids, of[k])]));
  const order = bookOrder(c, held.books);
  return contentChoice({
    books: keep(c?.books, held.books),
    order: order.every((osis, i) => osis === held.books[i]) ? [] : order,
    notes: within(c?.notes, held.notes),
    annotations: within(c?.annotations, held.annotations),
    // Too many to check one by one against a whole Bible's notes: only the book is.
    entries: Object.fromEntries(
      Object.entries(c?.entries ?? {}).filter(([osis]) => held.books.includes(osis)),
    ),
  });
}

/** Whether a book is printed. */
export const printsBook = (c: ContentChoice | undefined, osis: string): boolean =>
  !c?.books?.includes(osis);

/**
 * The release's books (`books`, in its order) in the order they're printed: those the choice's
 * order names first, as it has them, then the rest in the release's order.
 */
export function bookOrder(c: ContentChoice | undefined, books: readonly string[]): string[] {
  const named = (c?.order ?? []).filter((osis) => books.includes(osis));
  return [...new Set([...named, ...books])];
}

/** A verse as a release keeps it, as far as its notes go. */
interface NotedVerse {
  /** The catalog ID of the translation its words are from. */
  readonly source?: string;
  readonly chapter?: number;
  readonly verse?: number;
  readonly notes: readonly unknown[];
}

/**
 * Which translation a verse's note is from: the translation it was added from (`from`, its
 * abbreviation, as `byAbbreviation` maps it to its catalog ID), the compilation itself
 * (`OWN_NOTES`), or the translation the verse's words are from.
 */
export function noteFrom(
  verse: NotedVerse,
  note: unknown,
  byAbbreviation: ReadonlyMap<string, string>,
): string {
  const n = note as { from?: string; origin?: string };
  if (n.from !== undefined) return byAbbreviation.get(n.from) ?? n.from;
  if (n.origin === "own") return OWN_NOTES;
  return verse.source ?? OWN_NOTES;
}

/**
 * A book with the notes left out taken from its verses. Their marks in the text go with them
 * (`describeCompilation` sets no mark without its note).
 */
export function chosenBook<
  V extends NotedVerse,
  B extends {
    readonly osis: string;
    readonly chapters: readonly { readonly verses: readonly V[] }[];
  },
>(book: B, c: ContentChoice | undefined, byAbbreviation: ReadonlyMap<string, string>): B {
  const out = new Set(
    Object.entries(c?.notes ?? {})
      .filter(([, books]) => books.includes(book.osis))
      .map(([from]) => from),
  );
  // And those left out one by one.
  const entries = new Set(c?.entries?.[book.osis] ?? []);
  if (out.size === 0 && entries.size === 0) return book;
  const left = (v: V, n: unknown) =>
    out.has(noteFrom(v, n, byAbbreviation)) ||
    entries.has(
      noteEntry(v.chapter ?? 0, v.verse ?? 0, (n as { position?: number }).position ?? -1),
    );
  return {
    ...book,
    chapters: book.chapters.map((ch) => ({
      ...ch,
      verses: ch.verses.map((v) => ({ ...v, notes: v.notes.filter((n) => !left(v, n)) })),
    })),
  } as B;
}
