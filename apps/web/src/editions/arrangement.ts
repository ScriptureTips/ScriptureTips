import { type Design, isDesign } from "@scripturetips/designer";
import type { Build } from "./api.ts";

/**
 * The arrangement of a built print as the API gives it (book-designer.md §6.6): copied from
 * packages/book `arrangement.ts`, whose templates read files with Node, so the browser takes only
 * the shapes it shows.
 */
export const PICTURE_PAPERS = ["gloss", "silk", "matt", "uncoated"] as const;
export type PicturePaperKind = (typeof PICTURE_PAPERS)[number];
export const PAPER_GSM = { min: 60, max: 400 } as const;
export const DEFAULT_PICTURE_PAPER = { kind: "gloss", gsm: 170 } as const;

export type PageFit = "fill" | "fit";
export type PageArea = "bleed" | "margins";

/**
 * A picture page with one document, as pages were designed before layers: still printed as it
 * is, and turned into layers by the page editor when it's changed (pageDesign.ts).
 */
export interface SingleDesign {
  document: string | null;
  documentPage: number;
  fit: PageFit;
  area: PageArea;
  caption: string;
}

/** How a picture page is laid out: layers (`@scripturetips/designer`), or the single document. */
export type PageDesign = SingleDesign | Design;

/** Whether a design puts anything on its page. */
export const isDesigned = (d: PageDesign | undefined): boolean =>
  d !== undefined && (isDesign(d) ? d.layers.length > 0 : d.document !== null);

export interface LeafInsert {
  id: string;
  /** The pages of text before it (a saddle stitch's: an even number). */
  after: number;
  leaves: number;
  paper: { kind: PicturePaperKind; gsm: number };
  anchor: string | null;
  /** The design of each page, by its place in the insert (from 0); a page without one is blank. */
  designs?: Record<string, PageDesign>;
  /** The pages that open a spread across them and the next (designer.md §5.1). */
  spreads?: number[];
  /**
   * The design of the empty page before its pictures, where it goes between two books that share
   * a sheet: the back of the first book's last leaf, printed with the text.
   */
  back?: PageDesign;
}

export interface Arrangement {
  /** Booklets made shorter, by number: their text sheets. */
  fixed: Record<string, number>;
  inserts: LeafInsert[];
}

export type PlannedPage =
  /** `mirrored`: its sides are swapped by leaves between two books, and it's set again for that. */
  | { kind: "text"; text: number; number: number; mirrored?: boolean }
  | { kind: "blank" }
  /** The empty page before an insert's pictures (`LeafInsert.back`). */
  | { kind: "back"; insert: string }
  | { kind: "picture"; insert: string; page: number };

export interface PlannedBooklet {
  number: number;
  textSheets: number;
  fixed: boolean;
  /** Its first page (an index into the plan's pages) and how many it has. */
  start: number;
  length: number;
  textLeaves: number;
  /** The text leaves before it, in the booklets before. */
  firstLeaf: number;
  /** Its sheets, outside in: the pages (indexes into the plan's) on each side's halves. */
  sheets: {
    front: { left: number; right: number };
    back: { left: number; right: number };
  }[];
}

export interface Plan {
  binding: string;
  pages: PlannedPage[];
  booklets: PlannedBooklet[];
  insertPages: Record<string, number>;
  dropped: string[];
  textLeaves: number;
}

export interface ArrangementState {
  build: Build;
  arrangement: Arrangement;
  plan: Plan;
  /** The text's pages: the first and last verse on each, null where none, and the books it opens. */
  map: { first: string | null; last: string | null; books?: readonly string[] }[];
  /** Each designed picture page's thumbnail fingerprint, by `{insert}/{page}` (or `/back`). */
  thumbnails?: Readonly<Record<string, string>>;
}

/** A picture page's own design, if it has one. */
export const designOn = (
  state: Pick<ArrangementState, "arrangement">,
  insert: string,
  page: number,
): PageDesign | undefined => {
  const found = state.arrangement.inserts.find((i) => i.id === insert);
  return page === BACK_PAGE ? found?.back : found?.designs?.[String(page)];
};

/** The page number, in an insert, of the empty page before its pictures. */
export const BACK_PAGE = -1;

/**
 * The spread a picture page shows part of (designer.md §5.1): opened on the insert's page
 * `first`, it takes the page after, whose half is the right one. Its design is the first page's.
 */
export interface SpreadPart {
  readonly design: PageDesign | undefined;
  readonly first: number;
  readonly half: "left" | "right";
}

export function spreadOn(
  state: Pick<ArrangementState, "arrangement">,
  insert: string,
  page: number,
): SpreadPart | undefined {
  const spreads = state.arrangement.inserts.find((i) => i.id === insert)?.spreads ?? [];
  if (spreads.includes(page))
    return { design: designOn(state, insert, page), first: page, half: "left" };
  return page > 0 && spreads.includes(page - 1)
    ? { design: designOn(state, insert, page - 1), first: page - 1, half: "right" }
    : undefined;
}

/** What a picture page shows: its spread's design, or its own. */
export const shownOn = (
  state: Pick<ArrangementState, "arrangement">,
  insert: string,
  page: number,
): PageDesign | undefined => {
  const part = spreadOn(state, insert, page);
  return part ? part.design : designOn(state, insert, page);
};

/**
 * Where a new insert goes when the user says "after page `page`" of the arranged book (the pages
 * as numbered there, picture leaves already added counted), as the text pages before it: always
 * at the end of the page's sheet, or the place of the insert a picture page belongs to. Null
 * where the page isn't one a leaf can follow (past the end, or a blank page).
 */
export function boundaryAfterBookPage(
  plan: Plan,
  inserts: readonly LeafInsert[],
  page: number,
): number | null {
  if (page === 0) return 0;
  const p = plan.pages[page - 1];
  if (!p || p.kind === "blank") return null;
  if (p.kind !== "text") return inserts.find((i) => i.id === p.insert)?.after ?? null;
  // A saddle stitch's text keeps its leaves in pairs of pages.
  if (plan.binding === "saddle") return 2 * Math.ceil(p.text / 2);
  // The leaf's end in the arranged book, whose sides leaves before it may have swapped.
  const end = page + (page % 2);
  return plan.pages.slice(0, end).filter((x) => x.kind === "text").length;
}

/** A new insert's ID: unique among the arrangement's. */
export function newInsertId(inserts: readonly LeafInsert[]): string {
  const taken = new Set(inserts.map((i) => i.id));
  for (let n = 1; ; n++) if (!taken.has(`p${n}`)) return `p${n}`;
}

/** The arrangement with a booklet's size fixed, or (`sheets` null) left to the automatic split. */
export function withBookletSize(
  a: Arrangement,
  booklet: number,
  sheets: number | null,
): Arrangement {
  const fixed = { ...a.fixed };
  if (sheets === null) delete fixed[String(booklet)];
  else fixed[String(booklet)] = sheets;
  return { ...a, fixed };
}

/**
 * The arrangement with an insert added, changed or (`null`) removed, in book order. Inserts at
 * one place keep their order: a new one goes after those there, or before `ahead`.
 */
export function withInsert(
  a: Arrangement,
  id: string,
  change: LeafInsert | null,
  ahead?: string,
): Arrangement {
  const inserts = [...a.inserts];
  const was = inserts.findIndex((i) => i.id === id);
  if (!change) {
    if (was >= 0) inserts.splice(was, 1);
  } else if (was >= 0) inserts[was] = change;
  else {
    const before = inserts.findIndex((i) => i.id === ahead);
    inserts.splice(before < 0 ? inserts.length : before, 0, change);
  }
  // A stable sort: the order at one place is kept.
  return { ...a, inserts: inserts.sort((x, y) => x.after - y.after) };
}

/** The arrangement with one picture page's design set, or (`null`) left blank. */
export function withDesign(
  a: Arrangement,
  insert: string,
  page: number,
  design: PageDesign | null,
): Arrangement {
  const found = a.inserts.find((i) => i.id === insert);
  if (!found) return a;
  if (page === BACK_PAGE) {
    const { back: _old, ...rest } = found;
    return withInsert(a, insert, design ? { ...rest, back: design } : rest);
  }
  const designs = { ...found.designs };
  if (design) designs[String(page)] = design;
  else delete designs[String(page)];
  const { designs: _old, ...rest } = found;
  return withInsert(a, insert, Object.keys(designs).length > 0 ? { ...rest, designs } : rest);
}

/** An insert's pages as the book counts them: each with its place in the book (from 1). */
export function insertPageNumbers(plan: Plan, insert: string): { page: number; at: number }[] {
  return plan.pages.flatMap((p, i) =>
    p.kind === "picture" && p.insert === insert
      ? [{ page: p.page, at: i + 1 }]
      : p.kind === "back" && p.insert === insert
        ? [{ page: BACK_PAGE, at: i + 1 }]
        : [],
  );
}

/** The lowest resolution that prints well (book-designer.md §6.2). */
export const MIN_DPI = 300;

/** A booklet's pages as the book numbers them: "1–32", or "—" when it has no numbered page. */
export function bookletPages(plan: Plan, b: Pick<PlannedBooklet, "start" | "length">): string {
  const numbers = plan.pages
    .slice(b.start, b.start + b.length)
    .flatMap((p) => (p.kind === "text" ? [p.number] : []));
  const first = numbers[0];
  const last = numbers.at(-1);
  return first === undefined || last === undefined ? "—" : `${first}–${last}`;
}

/** The first and last verse of a booklet's text ("Ruth 1:1"), from the text's page map. */
export function bookletVerses(
  state: ArrangementState,
  b: Pick<PlannedBooklet, "start" | "length">,
): { first: string; last: string } | null {
  const texts = state.plan.pages
    .slice(b.start, b.start + b.length)
    .flatMap((p) => (p.kind === "text" ? [p.text] : []));
  const first = texts.map((n) => state.map[n - 1]?.first).find((v) => v);
  const last = texts
    .map((n) => state.map[n - 1]?.last)
    .reverse()
    .find((v) => v);
  return first && last ? { first, last } : null;
}

/** A picture page the page editor turns to: a page, or a spread by its first page. */
export interface PictureStop {
  insert: string;
  page: number;
  /** Its place in the book, from 1: odd ones are right-hand. */
  at: number;
}

/**
 * The picture pages in the book's order, as the page editor's *Previous* and *Next* turn through
 * them (the owner's design, 2026-12-10): a leaf's front (a right-hand page), then its back, a
 * left-hand page facing the next leaf's front where the leaves follow each other. Each page with
 * the picture page opposite it, whatever insert it's in (two inserts can meet, and a saddle
 * stitch's partner leaves fall elsewhere). A spread is one stop, at its first page.
 */
export function pictureStops(state: ArrangementState): PictureStop[] {
  return state.plan.pages.flatMap((p, k) => {
    if (p.kind === "back") return [{ insert: p.insert, page: BACK_PAGE, at: k + 1 }];
    if (p.kind !== "picture") return [];
    const part = spreadOn(state, p.insert, p.page);
    if (part && part.first !== p.page) return [];
    return [{ insert: p.insert, page: p.page, at: k + 1 }];
  });
}

/** Where flipping through is: a booklet (0 is a whole book) and the pair of pages shown. */
export interface Flipping {
  readonly booklet: number;
  readonly leaf: number;
  /** A page opened from flipping through is being designed: the arrows still turn the pairs. */
  readonly editing?: boolean;
}

/**
 * The page facing the one at `index` (from 0) in the open book, or null where none does: the first
 * page is a right-hand one, and a saddle stitch's booklets don't face each other.
 */
export function oppositeIndex(
  plan: Pick<Plan, "pages" | "booklets">,
  index: number,
): number | null {
  const booklet = plan.booklets.find((b) => index >= b.start && index < b.start + b.length);
  const start = booklet?.start ?? 0;
  const end = booklet ? booklet.start + booklet.length : plan.pages.length;
  const opposite = index % 2 === 0 ? index - 1 : index + 1;
  return opposite >= start && opposite < end ? opposite : null;
}

/**
 * The picture page to design on a pair of pages turned to while designing: the one on the side
 * being worked on, else the other; null where the pair holds none.
 */
export function pictureOnLeaf(
  plan: Pick<Plan, "pages">,
  booklet: { readonly start: number; readonly length: number },
  leaf: number,
  right: boolean,
): { insert: string; page: number } | null {
  const sides = right ? [2 * leaf, 2 * leaf - 1] : [2 * leaf - 1, 2 * leaf];
  for (const i of sides) {
    const page = i >= 0 && i < booklet.length ? plan.pages[booklet.start + i] : undefined;
    if (page?.kind === "picture") return { insert: page.insert, page: page.page };
  }
  return null;
}

/** The pair of facing pages holding the page at `index` (from 0): the first is alone, at the right. */
export const leafHolding = (index: number): number => Math.floor((index + 1) / 2);

/** Where each book opens in the arranged book, by its page's index, for jumping to it. */
export const bookStarts = (
  state: Pick<ArrangementState, "plan" | "map">,
): { name: string; index: number }[] =>
  state.plan.pages.flatMap((p, index) =>
    p.kind === "text" ? (state.map[p.text - 1]?.books ?? []).map((name) => ({ name, index })) : [],
  );

/** A line of the workspace of a bound book (not saddle stitched), in the arranged book's order. */
export type ShelfItem =
  /** A book, or (`part`) one of the parts its picture leaves split it into. */
  | {
      kind: "book";
      name: string;
      /** Its first page in the arranged book (an index), to flip through from. */
      index: number;
      part: boolean;
      first: string | null;
      last: string | null;
    }
  /** A page before the first book: the title page (the text's first), or the credits. */
  | { kind: "front"; page: "title" | "credits"; index: number }
  /** A run of picture leaves added at one place. */
  | { kind: "leaves"; insert: string }
  /** The empty page before the pictures at one place, designed as `insert`'s `back`. */
  | { kind: "back"; insert: string }
  /**
   * A place for picture leaves, before each of the others and at the end: the pages of text before
   * it; the book, part or front page it's before, or the leaves (`ahead`, at the page `page` of the arranged
   * book) the new ones go ahead of.
   */
  | {
      kind: "gap";
      after: number;
      before: ShelfBook | ShelfFront | null;
      ahead?: string | undefined;
      page?: number;
    };

type ShelfBook = Extract<ShelfItem, { kind: "book" }>;
type ShelfFront = Extract<ShelfItem, { kind: "front" }>;

const firstPicture = (pages: Plan["pages"], from: number): string | undefined => {
  const found = pages.slice(from).find((p) => p.kind === "picture");
  return found?.kind === "picture" ? found.insert : undefined;
};

/**
 * A bound book's workspace (the owner's design, 2026-12-11): its title and credits pages, its
 * books and the picture leaves where they are, a book split by them as parts, with a place for more leaves before each and at
 * the end. Where two books share a sheet, the leaves put between them come after an empty page,
 * which one of them holds (`LeafInsert.back`).
 */
export function shelfOf(state: Pick<ArrangementState, "plan" | "map">): ShelfItem[] {
  const items: ShelfItem[] = [];
  let current: string | null = null;
  // The book or part the pages are being added to; none after leaves.
  let open: ShelfBook | null = null;
  // The text pages so far: where a place for leaves is.
  let texts = 0;
  const book = (name: string, index: number): ShelfBook => {
    const made: ShelfBook = { kind: "book", name, index, part: false, first: null, last: null };
    items.push({ kind: "gap", after: texts, before: made }, made);
    return made;
  };
  state.plan.pages.forEach((p, index) => {
    if (p.kind === "back" || p.kind === "picture") {
      open = null;
      const last = items.at(-1);
      if (last?.kind === "leaves" && last.insert === p.insert) return;
      // No place between an empty page and the pictures it's before.
      if (last?.kind !== "back")
        items.push({
          kind: "gap",
          after: texts,
          before: null,
          // Before an empty page, ahead of the pictures that follow it.
          ahead: p.kind === "back" ? firstPicture(state.plan.pages, index) : p.insert,
          page: index + 1,
        });
      items.push({ kind: p.kind === "back" ? "back" : "leaves", insert: p.insert });
      return;
    }
    if (p.kind !== "text") return;
    const page = state.map[p.text - 1];
    const opens = page?.books?.length ? page.books.join(", ") : null;
    if (opens) {
      current = opens;
      open = book(opens, index);
    } else if (current && !open) open = book(current, index);
    else if (!current) {
      const front: ShelfFront = {
        kind: "front",
        page: p.text === 1 ? "title" : "credits",
        index,
      };
      // The title page and credits are one leaf: nothing goes between them.
      if (items.at(-1)?.kind === "front") items.push(front);
      else items.push({ kind: "gap", after: texts, before: front }, front);
    }
    texts = p.text;
    if (open) {
      open.first ??= page?.first ?? null;
      open.last = page?.last ?? open.last;
    }
  });
  if (current) items.push({ kind: "gap", after: state.map.length, before: null });
  const books = items.flatMap((i) => (i.kind === "book" ? [i] : []));
  for (const b of books) b.part = books.filter((x) => x.name === b.name).length > 1;
  return items;
}

/** A part's verses: "Genesis 1:1 – 11:32". */
export const partVerses = (first: string | null, last: string | null): string | null =>
  first && last ? `${first} – ${last.split(" ").at(-1)}` : null;

/**
 * Whether a saddle stitch's booklet takes leaves put after `after` pages of text, as the plan
 * places them (packages/book `planBook`): a place between two booklets belongs to the one before
 * it, except the book's front.
 */
export const inBooklet = (
  b: Pick<PlannedBooklet, "number" | "firstLeaf" | "textLeaves">,
  after: number,
): boolean =>
  (b.number === 1 ? after >= 2 * b.firstLeaf : after > 2 * b.firstLeaf) &&
  after <= 2 * (b.firstLeaf + b.textLeaves);

/** The pages as packages/book's spread rules read them: an empty page is a blank one to them. */
export const forSpreads = (pages: readonly PlannedPage[]) =>
  pages.map((p) => (p.kind === "back" ? { kind: "blank" as const } : p));

/** Whether any text page falls on its other side, so the PDFs take it from the mirrored text. */
export const hasMirrored = (plan: Pick<Plan, "pages">): boolean =>
  plan.pages.some((p) => p.kind === "text" && !!p.mirrored);
