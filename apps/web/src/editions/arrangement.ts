import type { Checkpoint } from "./api.ts";

/**
 * The arrangement of a built print as the API gives it (book-designer.md §6.6): copied from
 * packages/book `arrangement.ts`, whose templates read files with Node, so the browser takes only
 * the shapes it shows.
 */
export const PICTURE_PAPERS = ["gloss", "silk", "matt", "uncoated"] as const;
export type PicturePaperKind = (typeof PICTURE_PAPERS)[number];
export const PAPER_GSM = { min: 60, max: 400 } as const;
export const DEFAULT_PICTURE_PAPER = { kind: "gloss", gsm: 170 } as const;

export interface LeafInsert {
  id: string;
  /** The boundary: after this many text leaves. */
  at: number;
  leaves: 1 | 2;
  paper: { kind: PicturePaperKind; gsm: number };
  anchor: string | null;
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
  checkpoint: Checkpoint;
  arrangement: Arrangement;
  plan: Plan;
  /** The text's pages: the first and last verse on each, null where none. */
  map: { first: string | null; last: string | null }[];
}

/** The boundary after the leaf holding text page `page`; page 0 is the front of the book. */
export const boundaryAfter = (page: number): number => Math.ceil(page / 2);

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

/** A booklet's pages as the book numbers them: "1–32", or "—" when it has no numbered page. */
export function bookletPages(plan: Plan, b: PlannedBooklet): string {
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
  b: PlannedBooklet,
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
