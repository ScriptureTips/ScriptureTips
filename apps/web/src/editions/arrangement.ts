import { type Design, isDesign } from "@scripturetips/designer";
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
  /**
   * The page design version each page places, by its place in the insert (from 0): one of the
   * release's (docs/designer.md §9).
   */
  pages?: Record<string, string>;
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

/** A page design version an arrangement places, its content sized for the checkpoint's page. */
export interface VersionView {
  id: string;
  /** Its design. */
  design: string;
  content: PageDesign;
  updatedAt: string;
  /** It's its design's latest version (the one changed last). */
  latest: boolean;
  /** Its design spans two facing pages (designer.md §5.1). */
  spread: boolean;
}

/** A picture page placing a version of a design: a checkpoint's insert and its page (from 0). */
export interface Placement {
  checkpoint: string;
  insert: string;
  page: number;
  version: string;
  /** When its checkpoint was made. */
  created?: string;
}

/** One of the release's page designs (`/api/releases/{id}/page-designs`). */
export interface PageDesignInfo {
  id: string;
  spread: boolean;
  createdAt: string;
  latest: { id: string; content: PageDesign; width: number; updatedAt: string };
  placements: Placement[];
}

export interface ArrangementState {
  checkpoint: Checkpoint;
  arrangement: Arrangement;
  plan: Plan;
  /** The text's pages: the first and last verse on each, null where none. */
  map: { first: string | null; last: string | null }[];
  /** The versions its picture pages place, by ID. */
  versions: Record<string, VersionView>;
}

/** The version a picture page places, if any. */
export function versionOn(
  state: ArrangementState,
  insert: string,
  page: number,
): VersionView | undefined {
  const id = state.arrangement.inserts.find((i) => i.id === insert)?.pages?.[String(page)];
  return id ? state.versions[id] : undefined;
}

/**
 * The spread a picture page shows part of (designer.md §5.1): placed on the insert's page
 * `first`, it takes the page after, whose half is the right one.
 */
export interface SpreadPart {
  readonly version: VersionView;
  readonly first: number;
  readonly half: "left" | "right";
}

export function spreadOn(
  state: ArrangementState,
  insert: string,
  page: number,
): SpreadPart | undefined {
  const own = versionOn(state, insert, page);
  if (own?.spread) return { version: own, first: page, half: "left" };
  const before = page > 0 ? versionOn(state, insert, page - 1) : undefined;
  return before?.spread ? { version: before, first: page - 1, half: "right" } : undefined;
}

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

/** The arrangement with one picture page placing another version, or (`null`) none. */
export function withVersion(
  a: Arrangement,
  insert: string,
  page: number,
  version: string | null,
): Arrangement {
  const found = a.inserts.find((i) => i.id === insert);
  if (!found) return a;
  const pages = { ...found.pages };
  if (version) pages[String(page)] = version;
  else delete pages[String(page)];
  const { pages: _old, ...rest } = found;
  return withInsert(a, insert, Object.keys(pages).length > 0 ? { ...rest, pages } : rest);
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
