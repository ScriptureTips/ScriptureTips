/**
 * Arranging the print after the build (book-designer.md §6.6): a saddle-stitched book's booklets,
 * the picture leaves inserted between text leaves on paper of their own, and the page numbers
 * stamped last. Pure: the plan is worked out from the text's page count and the user's choices.
 *
 * Words used here:
 * - A **leaf** is one piece of paper in the bound book: two pages, front and back. Text leaf `t`
 *   (from 1) holds text pages 2t−1 and 2t.
 * - A **boundary** is a place between text leaves: boundary `b` is after text leaf `b` (0 is
 *   before the first). Leaves are only ever inserted at a boundary, so every text page stays on
 *   its side (a right-hand page stays right).
 * - In a saddle-stitched booklet a folded **sheet** is two leaves, either side of its middle. A
 *   booklet is a stack of sheets, outside in, each all text or all pictures: text and pictures
 *   never share a sheet.
 */

import { checkDesign, type Design, designAssets, isDesign } from "@scripturetips/designer";
import type { Binding } from "./book.ts";
import { BOOKLET_SHEETS } from "./booklet.ts";
import { PAGE_LIMITS } from "./page.ts";

/** The paper picture leaves are printed on. */
export const PICTURE_PAPERS = ["gloss", "silk", "matt", "uncoated"] as const;
export type PicturePaperKind = (typeof PICTURE_PAPERS)[number];

/** A paper's weight in gsm. */
export const PAPER_GSM = { min: 60, max: 400 } as const;

export interface PicturePaper {
  readonly kind: PicturePaperKind;
  readonly gsm: number;
}

/** How a document fills a picture page: covering the area (cropped), or whole inside it. */
export const PAGE_FITS = ["fill", "fit"] as const;
export type PageFit = (typeof PAGE_FITS)[number];

/** Where it goes on the page: out to the bleed edge, or inside the page's margins. */
export const PAGE_AREAS = ["bleed", "margins"] as const;
export type PageArea = (typeof PAGE_AREAS)[number];

/** The longest caption, in characters. */
export const CAPTION_MAX = 300;

/** The most leaves one insert has: a long section, such as maps, in any binding. */
export const MAX_INSERT_LEAVES = 32;

/** The most pages an insert has: in a saddle stitch each leaf brings a partner leaf. */
export const MAX_INSERT_PAGES = 4 * MAX_INSERT_LEAVES;

/** The most picture leaves one arrangement has, which bounds the PDFs' size. */
export const MAX_PICTURE_LEAVES = 400;

/**
 * A page with one document, as picture pages were designed before layers (1.7): a PDF's page or
 * an image, how it fits, where on the page, and a caption. Arrangements may still hold these, and
 * they print as they did; the editor turns one into layers when it's changed.
 */
export interface SingleDesign {
  /** The document's ID; null where none is chosen (the page stays blank). */
  readonly document: string | null;
  /** The PDF's page used, from 1 (an image has one). */
  readonly documentPage: number;
  readonly fit: PageFit;
  readonly area: PageArea;
  /** Printed under the document, within the margins; empty for none. */
  readonly caption: string;
}

/** How one picture page is laid out (book-designer.md §6.6, page design; §3.3). */
export type PageDesign = SingleDesign | Design;

/** The documents a design places, each once. */
export const designDocuments = (d: PageDesign): string[] =>
  isDesign(d) ? designAssets(d) : d.document ? [d.document] : [];

/** The most characters a page design may take, as JSON. */
export const MAX_DESIGN_CHARS = 500_000;

/** Picture leaves inserted at a boundary between text leaves. */
export interface LeafInsert {
  /** Unique in the arrangement: picture pages are designed by it. */
  readonly id: string;
  /**
   * The pages of text before its leaves (`after: 0` is the book's front). A saddle stitch's is an
   * even number, between two leaves of the text.
   */
  readonly after: number;
  /** 1 to `MAX_INSERT_LEAVES`. */
  readonly leaves: number;
  readonly paper: PicturePaper;
  /**
   * The last verse before it ("Exodus 13:22"), so it can follow its place when the text is set
   * again (`reanchor`). Null where none is (the front of the book). The last verse on a page is
   * read at its foot, which is reliable; the first, from the running head, isn't always.)
   */
  readonly anchor: string | null;
  /**
   * The design of each of its pages, by the page's place in the insert (from 0, as a planned
   * picture page's `page`), its text sized for the arrangement's page width. A page without one
   * is blank.
   */
  readonly designs?: Readonly<Record<string, PageDesign>>;
  /**
   * The pages among them whose design is a spread (docs/designer.md §5.1), across that page and
   * the insert's next one, which has no design of its own.
   */
  readonly spreads?: readonly number[];
  /**
   * The user's design for the empty page before its pictures, where it goes between two pages of
   * one leaf (`PlannedPage` `back`): on the text's paper, printed with the text; never a spread.
   * Kept while the insert has no such page, and then not printed.
   */
  readonly back?: PageDesign;
}

/** The user's arrangement of a release's build. */
export interface Arrangement {
  /**
   * Booklets the user made shorter, by number (from 1): text sheets in each. The others share the
   * rest equally, at most the booklet's sheets (`Booklet.sheets`) each.
   */
  readonly fixed: Readonly<Record<string, number>>;
  readonly inserts: readonly LeafInsert[];
}

export const EMPTY_ARRANGEMENT: Arrangement = { fixed: {}, inserts: [] };

/** A page of the book in reading order. */
export type PlannedPage =
  | {
      readonly kind: "text";
      /** The page in the text as set (print.pdf), from 1. */
      readonly text: number;
      /** The number printed on it: its place in the book, picture pages counted. */
      readonly number: number;
      /**
       * It falls on the other side from the one it was set on (a bound book, after picture
       * leaves between the two pages of a leaf): printed from the mirrored text.
       */
      readonly mirrored?: true;
    }
  /**
   * A bound book's empty left-hand page before picture leaves that come between the two pages of
   * a leaf, so they fill whole leaves: counted, not numbered; `insert`'s `back` is its design.
   */
  | { readonly kind: "back"; readonly insert: string }
  /** A blank page that makes the book's last leaf (or booklet) up: counted, not numbered. */
  | { readonly kind: "blank" }
  /** A picture page: counted, not numbered. `page` is its place in its insert's pages, from 0. */
  | { readonly kind: "picture"; readonly insert: string; readonly page: number };

/** A sheet in a booklet's stack, outside in. */
export type StackSheet =
  | { readonly kind: "text" }
  | { readonly kind: "picture"; readonly insert: string; readonly paper: PicturePaper };

export interface PlannedSheetSide {
  /** The book's pages (index into `Plan.pages`, from 0) on the left and right halves. */
  readonly left: number;
  readonly right: number;
}

export interface PlannedSheet {
  readonly sheet: StackSheet;
  readonly front: PlannedSheetSide;
  readonly back: PlannedSheetSide;
}

export interface PlannedBooklet {
  /** From 1. */
  readonly number: number;
  /** Its text sheets. */
  readonly textSheets: number;
  /** Whether the user fixed its size. */
  readonly fixed: boolean;
  /** Its sheets, outside in. */
  readonly sheets: readonly PlannedSheet[];
  /** Its first page in the book (index into `Plan.pages`) and how many it has. */
  readonly start: number;
  readonly length: number;
  /** The text leaves before it (its first boundary) and its own. */
  readonly firstLeaf: number;
  readonly textLeaves: number;
}

/** A loose-leaf book's (coil, perfect, case) leaf, in order. */
export type PlannedLeaf =
  | { readonly kind: "text"; readonly leaf: number }
  | { readonly kind: "picture"; readonly insert: string; readonly paper: PicturePaper };

export interface Plan {
  readonly binding: Binding;
  /** Every page in reading order. */
  readonly pages: readonly PlannedPage[];
  /** A saddle-stitched book's booklets; empty for the others. */
  readonly booklets: readonly PlannedBooklet[];
  /** A loose-leaf book's leaves; empty for a saddle-stitched one. */
  readonly leaves: readonly PlannedLeaf[];
  /** Each insert's pages (its leaves, partners included, two pages each). */
  readonly insertPages: Readonly<Record<string, number>>;
  /** Inserts left out: their place is past the end of the text. */
  readonly dropped: readonly string[];
  /** The text's leaves (with a saddle stitch's blank pages). */
  readonly textLeaves: number;
}

const clampSheets = (n: number, max: number) => Math.min(Math.max(Math.round(n), 1), max);

/**
 * The text sheets of each booklet: those the user fixed keep their size; the rest share the
 * other sheets equally (the larger first), at most `max` each, with the fewest booklets. The
 * text is padded only at the end, in the last booklet.
 */
export function bookletSizes(
  textPages: number,
  max: number,
  fixed: Readonly<Record<string, number>> = {},
): { sheets: number; fixed: boolean }[] {
  const top = clampSheets(max, BOOKLET_SHEETS.max);
  const total = Math.ceil(Math.max(textPages, 0) / 4);
  if (total === 0) return [];
  const own = new Map<number, number>();
  for (const [k, v] of Object.entries(fixed)) {
    const i = Number(k);
    if (Number.isInteger(i) && i >= 1 && Number.isFinite(v)) own.set(i, clampSheets(v, top));
  }
  // The fewest booklets whose fixed ones and automatic ones hold every sheet, each automatic one
  // with at least a sheet.
  let count = 0;
  for (let n = 1; n <= total + own.size; n++) {
    const fixedIn = [...own].filter(([i]) => i <= n);
    const rest = total - fixedIn.reduce((s, [, v]) => s + v, 0);
    const slots = n - fixedIn.length;
    if (rest <= 0 ? slots === 0 : slots > 0 && slots * top >= rest && rest >= slots) {
      count = n;
      break;
    }
  }
  if (count === 0) count = Math.ceil(total / top);
  const fixedIn = [...own].filter(([i]) => i <= count);
  const rest = Math.max(total - fixedIn.reduce((s, [, v]) => s + v, 0), 0);
  const slots = count - fixedIn.length;
  const base = slots > 0 ? Math.floor(rest / slots) : 0;
  let extra = slots > 0 ? rest - base * slots : 0;
  const sizes: { sheets: number; fixed: boolean }[] = [];
  let left = total;
  for (let i = 1; i <= count && left > 0; i++) {
    const f = own.get(i);
    let sheets: number;
    if (f !== undefined) sheets = f;
    else {
      sheets = base + (extra > 0 ? 1 : 0);
      if (extra > 0) extra--;
    }
    sheets = Math.min(sheets, left);
    if (sheets <= 0) continue;
    sizes.push({ sheets, fixed: f !== undefined });
    left -= sheets;
  }
  return sizes;
}

/**
 * How many sheets an insert takes in a booklet: at its middle a sheet holds two of its leaves,
 * elsewhere one, with its partner.
 */
const sheetsAt = (leaves: number, middle: boolean) => (middle ? Math.ceil(leaves / 2) : leaves);

/**
 * The whole book's plan: its pages in reading order with their printed numbers, and either a
 * saddle stitch's booklets (each a stack of sheets, with what goes on each side) or a loose-leaf
 * book's leaves. `sheets` is the most text sheets a booklet has.
 */
export function planBook(input: {
  readonly binding: Binding;
  readonly textPages: number;
  readonly sheets: number;
  readonly arrangement: Arrangement;
}): Plan {
  const { binding, arrangement } = input;
  const textPages = Math.max(input.textPages, 0);
  const saddle = binding === "saddle";
  const textLeaves = saddle ? Math.ceil(textPages / 4) * 2 : Math.ceil(textPages / 2);
  const dropped: string[] = [];
  const end = saddle ? 2 * textLeaves : textPages;
  const valid = arrangement.inserts.filter((x) => {
    const ok =
      Number.isInteger(x.after) && x.after >= 0 && x.after <= end && (!saddle || x.after % 2 === 0);
    if (!ok) dropped.push(x.id);
    return ok;
  });
  const pages: PlannedPage[] = [];
  const insertPages: Record<string, number> = {};
  const textPage = (leaf: number, side: 0 | 1): PlannedPage => {
    const text = 2 * leaf - 1 + side;
    return text <= textPages ? { kind: "text", text, number: 0 } : { kind: "blank" };
  };
  if (!saddle) {
    const placed = new Map<number, LeafInsert[]>();
    for (const x of valid) placed.set(x.after, [...(placed.get(x.after) ?? []), x]);
    const pictures = (after: number) => {
      const here = placed.get(after);
      if (!here) return;
      // After a right-hand page: its back is left empty, so the pictures fill whole leaves.
      if (pages.length % 2 === 1) {
        const owner = here.find((x) => x.back) ?? (here[0] as LeafInsert);
        pages.push({ kind: "back", insert: owner.id });
      }
      for (const x of here) {
        insertPages[x.id] = x.leaves * 2;
        for (let page = 0; page < x.leaves * 2; page++)
          pages.push({ kind: "picture", insert: x.id, page });
      }
    };
    pictures(0);
    for (let text = 1; text <= textPages; text++) {
      // Odd pages are right-hand, in the book as in the text.
      const mirrored = (pages.length + 1) % 2 !== text % 2;
      pages.push({ kind: "text", text, number: 0, ...(mirrored ? { mirrored } : {}) });
      pictures(text);
    }
    if (pages.length % 2 === 1) pages.push({ kind: "blank" });
    // Its leaves, each a front and a back: a picture leaf, or the text's paper.
    const leaves: PlannedLeaf[] = [];
    let texts = 0;
    for (let i = 0; i < pages.length; i += 2) {
      const front = pages[i] as PlannedPage;
      if (front.kind === "picture") {
        const insert = valid.find((x) => x.id === front.insert) as LeafInsert;
        leaves.push({ kind: "picture", insert: insert.id, paper: insert.paper });
      } else leaves.push({ kind: "text", leaf: ++texts });
    }
    return {
      binding,
      pages: numbered(pages),
      booklets: [],
      leaves,
      insertPages,
      dropped,
      textLeaves,
    };
  }

  const sizes = bookletSizes(textPages, input.sheets, arrangement.fixed);
  const booklets: PlannedBooklet[] = [];
  let firstLeaf = 0;
  for (const [i, size] of sizes.entries()) {
    const k = size.sheets;
    const own = 2 * k;
    // A boundary between two booklets belongs to the one before it (its end), except the very
    // first, which is the first booklet's front.
    const mine = valid.filter((x) =>
      i === 0 ? x.after <= 2 * own : x.after > 2 * firstLeaf && x.after <= 2 * (firstLeaf + own),
    );
    // Each insert at a depth: the text sheets outside it.
    const atDepth = new Map<number, { x: LeafInsert; back: boolean }[]>();
    for (const x of mine) {
      const g = x.after / 2 - firstLeaf;
      const depth = Math.min(g, own - g);
      // In the booklet's back half the user's leaves are the sheets' back halves.
      atDepth.set(depth, [...(atDepth.get(depth) ?? []), { x, back: g > k }]);
    }
    // The stack, outside in, and each sheet's two leaves: A (front half) and B (back half).
    type Leaf = { readonly page: (side: 0 | 1) => PlannedPage };
    const stack: { sheet: StackSheet; a: Leaf; b: Leaf }[] = [];
    let front = firstLeaf + 1;
    let back = firstLeaf + own;
    const pictureSheets = (depth: number) => {
      for (const { x, back } of atDepth.get(depth) ?? []) {
        const middle = depth === k;
        const n = sheetsAt(x.leaves, middle);
        insertPages[x.id] = n * 4;
        // The user's leaves are the insert's first pages, read in order; their partners (at the
        // mirror place) follow. A sheet's front halves are read outside in, its back halves
        // inside out. At the middle a sheet's two leaves are consecutive.
        for (let s = 0; s < n; s++) {
          const outward = 2 * s;
          const inward = 2 * (n - 1 - s);
          // At the middle `back` is never set, so the pages run straight through.
          const aPage = back ? 2 * n + outward : outward;
          const bPage = back ? inward : 2 * n + inward;
          stack.push({
            sheet: { kind: "picture", insert: x.id, paper: x.paper },
            a: { page: (side) => ({ kind: "picture", insert: x.id, page: aPage + side }) },
            b: { page: (side) => ({ kind: "picture", insert: x.id, page: bPage + side }) },
          });
        }
      }
    };
    for (let d = 0; d < k; d++) {
      pictureSheets(d);
      const f = front++;
      const b = back--;
      stack.push({
        sheet: { kind: "text" },
        a: { page: (side) => textPage(f, side) },
        b: { page: (side) => textPage(b, side) },
      });
    }
    pictureSheets(k);
    // Reading order: every sheet's A leaf outside in, then every B leaf inside out.
    const start = pages.length;
    const order = [...stack.map((s) => s.a), ...stack.map((s) => s.b).reverse()];
    for (const leaf of order) pages.push(leaf.page(0), leaf.page(1));
    const n = stack.length * 4;
    const at = (j: number) => start + j;
    booklets.push({
      number: i + 1,
      textSheets: k,
      fixed: size.fixed,
      sheets: stack.map((s, j) => ({
        sheet: s.sheet,
        front: { left: at(n - 1 - 2 * j), right: at(2 * j) },
        back: { left: at(2 * j + 1), right: at(n - 2 - 2 * j) },
      })),
      start,
      length: n,
      firstLeaf,
      textLeaves: own,
    });
    firstLeaf += own;
  }
  return {
    binding,
    pages: numbered(pages),
    booklets,
    leaves: [],
    insertPages,
    dropped,
    textLeaves,
  };
}

/** Numbers the text pages by their place in the book: picture and blank pages count, unnumbered. */
function numbered(pages: PlannedPage[]): PlannedPage[] {
  return pages.map((p, i) => (p.kind === "text" ? { ...p, number: i + 1 } : p));
}

/**
 * One text page of the build (`pages.json`, attached to the text PDF by book.typ): the first and
 * last verse on it ("Exodus 14:1"), null if none; whether it's numbered (a scripture page, with a
 * running head); and the books it opens.
 */
export interface PageVerses {
  readonly first: string | null;
  readonly last: string | null;
  readonly numbered?: boolean;
  readonly books?: readonly string[];
}

/** The last verse before a place: the last on the nearest of the `after` text pages with one. */
export function anchorAt(after: number, map: readonly PageVerses[]): string | null {
  for (let p = Math.min(after, map.length); p >= 1; p--) {
    const v = map[p - 1];
    if (v?.last) return v.last;
  }
  return null;
}

export interface Moved {
  readonly insert: string;
  readonly anchor: string | null;
  /** The text page after it, before and after. */
  readonly from: number;
  readonly to: number;
}

/**
 * The arrangement carried over to the text set again (book-designer §6.6): each insert goes
 * after the page where its verse now ends (the last page ending with it), in a saddle stitch the
 * leaf holding that page, its anchor kept; one whose verse is gone keeps its place, as near as
 * the new text allows. Booklets the user fixed keep their sizes. Returns the moved inserts, so
 * the user can be told.
 */
export function reanchor(
  arrangement: Arrangement,
  map: readonly PageVerses[],
  binding: Binding,
): { arrangement: Arrangement; moved: Moved[] } {
  const saddle = binding === "saddle";
  const pageOf = new Map<string, number>();
  map.forEach((v, i) => {
    if (v.last) pageOf.set(v.last, i + 1);
  });
  const end = saddle ? 4 * Math.ceil(map.length / 4) : map.length;
  const moved: Moved[] = [];
  const inserts = arrangement.inserts.map((x) => {
    const page = x.anchor ? pageOf.get(x.anchor) : undefined;
    const to = page ?? Math.min(x.after, end);
    const after = saddle ? to + (to % 2) : to;
    if (after !== x.after)
      moved.push({ insert: x.id, anchor: x.anchor, from: x.after + 1, to: after + 1 });
    return after === x.after ? x : { ...x, after };
  });
  return { arrangement: { ...arrangement, inserts }, moved };
}

/** A paper's key, for one picture PDF per paper ("silk-150"). */
export const paperKey = (p: PicturePaper) => `${p.kind}-${p.gsm}`;

/** The papers the picture leaves use, each once, in the order they first appear. */
export function picturePapers(plan: Plan): PicturePaper[] {
  const seen = new Map<string, PicturePaper>();
  const add = (p: PicturePaper) => {
    if (!seen.has(paperKey(p))) seen.set(paperKey(p), p);
  };
  for (const b of plan.booklets)
    for (const s of b.sheets) if (s.sheet.kind === "picture") add(s.sheet.paper);
  for (const l of plan.leaves) if (l.kind === "picture") add(l.paper);
  return [...seen.values()];
}

/** The text's page numbers: for each text page (from 1), the number printed on it. */
export function textNumbers(plan: Plan): number[] {
  const numbers: number[] = [];
  for (const p of plan.pages) if (p.kind === "text") numbers[p.text - 1] = p.number;
  return numbers;
}

/** The most inserts an arrangement may hold. */
export const MAX_INSERTS = 200;

/** Why an arrangement sent to the API was refused. */
export type ArrangementProblem =
  | "arrangement-invalid"
  | "too-many-inserts"
  | "insert-duplicate"
  | "insert-out-of-range"
  | "paper-invalid"
  | "design-invalid"
  | "booklet-size-invalid";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A picture page's design as the API takes it: layers within a picture page's limits
 * (`PAGE_LIMITS`), or a single document (a document ID or none, a page from 1, a fit, an area and
 * a caption), at most `MAX_DESIGN_CHARS` as JSON. Null when it's wrong.
 */
export function checkPageDesign(value: unknown): PageDesign | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  if (JSON.stringify(value).length > MAX_DESIGN_CHARS) return null;
  const x = value as Record<string, unknown>;
  if (isDesign(x)) return checkDesign(x, PAGE_LIMITS);
  const id = x["document"];
  if (id !== null && !(typeof id === "string" && UUID.test(id))) return null;
  const documentPage = x["documentPage"];
  if (
    !Number.isInteger(documentPage) ||
    (documentPage as number) < 1 ||
    (documentPage as number) > 10000
  )
    return null;
  if (!(PAGE_FITS as readonly unknown[]).includes(x["fit"])) return null;
  if (!(PAGE_AREAS as readonly unknown[]).includes(x["area"])) return null;
  const caption = x["caption"];
  if (typeof caption !== "string" || caption.length > CAPTION_MAX || caption.includes("\0"))
    return null;
  return {
    document: id as string | null,
    documentPage: documentPage as number,
    fit: x["fit"] as PageFit,
    area: x["area"] as PageArea,
    caption,
  };
}

/**
 * An arrangement as the API takes it (book-designer.md §6.6), for a book of `textPages` text
 * pages (a saddle stitch's in booklets of at most `sheets` sheets): each insert's ID unique, its
 * place within the text (in a saddle stitch, between two leaves), its paper one of `PICTURE_PAPERS` at a weight in `PAPER_GSM`; each fixed booklet a
 * number from 1 with 1 to `sheets` sheets. Anchors are the server's, from the page map, never
 * the sender's (`anchorAt`). Its pages' designs aren't taken from it: they're set a page at a
 * time, and kept by the insert's ID (`keepDesigns`).
 */
export function checkArrangement(
  value: unknown,
  book: {
    readonly binding: Binding;
    readonly textPages: number;
    readonly sheets: number;
    readonly map: readonly PageVerses[];
  },
): { arrangement: Arrangement } | { problem: ArrangementProblem } {
  const obj = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const whole = (v: unknown, min: number, max: number): v is number =>
    Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  if (!obj(value) || !obj(value["fixed"]) || !Array.isArray(value["inserts"]))
    return { problem: "arrangement-invalid" };
  const fixed: Record<string, number> = {};
  for (const [k, v] of Object.entries(value["fixed"])) {
    if (!/^[1-9]\d{0,3}$/.test(k) || !whole(v, 1, book.sheets))
      return { problem: "booklet-size-invalid" };
    fixed[k] = v;
  }
  const saddle = book.binding === "saddle";
  const end = saddle ? 4 * Math.ceil(book.textPages / 4) : book.textPages;
  const raw = value["inserts"];
  if (raw.length > MAX_INSERTS) return { problem: "too-many-inserts" };
  const ids = new Set<string>();
  const inserts: LeafInsert[] = [];
  for (const x of raw) {
    if (!obj(x) || typeof x["id"] !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(x["id"]))
      return { problem: "arrangement-invalid" };
    if (ids.has(x["id"])) return { problem: "insert-duplicate" };
    ids.add(x["id"]);
    const after = x["after"];
    if (
      !whole(after, 0, end) ||
      (saddle && after % 2 === 1) ||
      !whole(x["leaves"], 1, MAX_INSERT_LEAVES)
    )
      return { problem: "insert-out-of-range" };
    const paper = x["paper"];
    if (
      !obj(paper) ||
      !(PICTURE_PAPERS as readonly unknown[]).includes(paper["kind"]) ||
      !whole(paper["gsm"], PAPER_GSM.min, PAPER_GSM.max)
    )
      return { problem: "paper-invalid" };
    inserts.push({
      id: x["id"],
      after,
      leaves: x["leaves"],
      paper: { kind: paper["kind"] as PicturePaperKind, gsm: paper["gsm"] },
      anchor: anchorAt(after, book.map),
    });
  }
  if (inserts.reduce((n, x) => n + x.leaves, 0) > MAX_PICTURE_LEAVES)
    return { problem: "too-many-inserts" };
  return { arrangement: { fixed, inserts } };
}

/**
 * The arrangement with each insert's page designs, spreads and `back` taken from `saved`'s insert
 * of the same ID: designs on the pages it still has (`pages`, by insert: its picture pages in the
 * plan), its `back` always.
 */
export function keepDesigns(
  arrangement: Arrangement,
  saved: Arrangement | null,
  pages: Readonly<Record<string, number>>,
): Arrangement {
  const before = new Map((saved?.inserts ?? []).map((i) => [i.id, i]));
  const inserts = arrangement.inserts.map((x) => {
    const { designs: _d, spreads: _s, back: _b, ...bare } = x;
    const old = before.get(x.id);
    const count = pages[x.id] ?? 0;
    const designs = Object.fromEntries(
      Object.entries(old?.designs ?? {}).filter(([p]) => Number(p) < count),
    );
    // A spread needs its second page.
    const spreads = (old?.spreads ?? []).filter((p) => p + 1 < count && designs[String(p)]);
    return {
      ...bare,
      ...(Object.keys(designs).length > 0 ? { designs } : {}),
      ...(spreads.length > 0 ? { spreads } : {}),
      ...(old?.back ? { back: old.back } : {}),
    };
  });
  return { ...arrangement, inserts };
}
