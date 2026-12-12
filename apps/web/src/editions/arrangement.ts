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
  /** The boundary: after this many text leaves. */
  at: number;
  leaves: 1 | 2;
  paper: { kind: PicturePaperKind; gsm: number };
  anchor: string | null;
  /** The design of each page, by its place in the insert (from 0); a page without one is blank. */
  designs?: Record<string, PageDesign>;
  /** The pages that open a spread across them and the next (designer.md §5.1). */
  spreads?: number[];
}

export interface Arrangement {
  /** Booklets made shorter, by number: their text sheets. */
  fixed: Record<string, number>;
  inserts: LeafInsert[];
}

export type PlannedPage =
  | { kind: "text"; text: number; number: number }
  | { kind: "blank" }
  | { kind: "picture"; insert: string; page: number };

export interface PlannedBooklet {
  number: number;
  textSheets: number;
  fixed: boolean;
  /** Its first page (an index into the plan's pages) and how many it has. */
  start: number;
  length: number;
  textLeaves: number;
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
}

/** A picture page's own design, if it has one. */
export const designOn = (
  state: Pick<ArrangementState, "arrangement">,
  insert: string,
  page: number,
): PageDesign | undefined =>
  state.arrangement.inserts.find((i) => i.id === insert)?.designs?.[String(page)];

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

/** The boundary after the leaf holding text page `page`; page 0 is the front of the book. */
export const boundaryAfter = (page: number): number => Math.ceil(page / 2);

/**
 * The boundary a new insert goes at when the user says "after page `page`" of the arranged book
 * (the pages as numbered there, picture leaves already added counted): after the leaf of a text
 * page, or at the place of the insert a picture page belongs to. Null where the page isn't one a
 * leaf can follow (past the end, or a blank page).
 */
export function boundaryAfterBookPage(
  plan: Plan,
  inserts: readonly LeafInsert[],
  page: number,
): number | null {
  if (page === 0) return 0;
  const p = plan.pages[page - 1];
  if (!p) return null;
  if (p.kind === "text") return boundaryAfter(p.text);
  if (p.kind === "picture") return inserts.find((i) => i.id === p.insert)?.at ?? null;
  return null;
}

/** The text page a boundary comes after: the last page of its leaf (0 at the front). */
export const pageBefore = (at: number): number => 2 * at;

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

/** The arrangement with an insert added, changed (`change`) or removed (`null`). */
export function withInsert(a: Arrangement, id: string, change: LeafInsert | null): Arrangement {
  const rest = a.inserts.filter((i) => i.id !== id);
  const inserts = change ? [...rest, change] : rest;
  return { ...a, inserts: inserts.sort((x, y) => x.at - y.at || x.id.localeCompare(y.id)) };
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
  const designs = { ...found.designs };
  if (design) designs[String(page)] = design;
  else delete designs[String(page)];
  const { designs: _old, ...rest } = found;
  return withInsert(a, insert, Object.keys(designs).length > 0 ? { ...rest, designs } : rest);
}

/** An insert's pages as the book counts them: each with its place in the book (from 1). */
export function insertPageNumbers(plan: Plan, insert: string): { page: number; at: number }[] {
  return plan.pages.flatMap((p, i) =>
    p.kind === "picture" && p.insert === insert ? [{ page: p.page, at: i + 1 }] : [],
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
