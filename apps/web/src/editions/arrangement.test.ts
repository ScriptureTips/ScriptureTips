import { describe, expect, it } from "vitest";
import {
  type Arrangement,
  type ArrangementState,
  bookletPages,
  bookletVerses,
  bookStarts,
  boundaryAfter,
  boundaryAfterBookPage,
  insertPageNumbers,
  isDesigned,
  leafHolding,
  newInsertId,
  oppositeIndex,
  type PageDesign,
  type Plan,
  pageBefore,
  pictureOnLeaf,
  pictureStops,
  shownOn,
  spreadOn,
  withBookletSize,
  withDesign,
  withInsert,
} from "./arrangement.ts";

const silk = { kind: "silk", gsm: 150 } as const;
const insert = (id: string, at: number) => ({
  id,
  at,
  leaves: 1 as const,
  paper: silk,
  anchor: null,
});
const empty: Arrangement = { fixed: {}, inserts: [] };

describe("book-designer §6.6: the arrange modal's rules", () => {
  it("puts a leaf after the leaf holding a page, so the page keeps its side", () => {
    expect([0, 1, 2, 3, 4].map(boundaryAfter)).toEqual([0, 1, 1, 2, 2]);
    expect([0, 1, 2].map(pageBefore)).toEqual([0, 2, 4]);
  });

  it("fixes a booklet's size, and leaves it to the automatic split again", () => {
    const fixed = withBookletSize(empty, 2, 4);
    expect(fixed.fixed).toEqual({ "2": 4 });
    expect(withBookletSize(fixed, 2, null).fixed).toEqual({});
    expect(fixed.inserts).toBe(empty.inserts);
  });

  it("adds, changes and removes an insert, keeping them in book order", () => {
    const a = withInsert(withInsert(empty, "b", insert("b", 3)), "a", insert("a", 1));
    expect(a.inserts.map((i) => i.id)).toEqual(["a", "b"]);
    expect(withInsert(a, "a", insert("a", 5)).inserts.map((i) => i.id)).toEqual(["b", "a"]);
    expect(withInsert(a, "a", null).inserts.map((i) => i.id)).toEqual(["b"]);
  });

  it("names a new insert after the ones there are", () => {
    expect(newInsertId([])).toBe("p1");
    expect(newInsertId([insert("p1", 0), insert("p3", 0)])).toBe("p2");
  });

  it("describes a booklet by its numbered pages and the verses on them", () => {
    const state = {
      plan: {
        binding: "saddle",
        pages: [
          { kind: "text", text: 1, number: 1 },
          { kind: "picture", insert: "a", page: 0 },
          { kind: "text", text: 2, number: 3 },
          { kind: "blank" },
        ],
        booklets: [],
        insertPages: {},
        dropped: [],
        textLeaves: 1,
      },
      map: [
        { first: "Ruth 1:1", last: "Ruth 1:9" },
        { first: "Ruth 1:10", last: "Ruth 1:20" },
      ],
    } as unknown as ArrangementState;
    const booklet = { number: 1, textSheets: 1, fixed: false, start: 0, length: 4, textLeaves: 1 };
    expect(bookletPages(state.plan, booklet)).toBe("1–3");
    expect(bookletVerses(state, booklet)).toEqual({ first: "Ruth 1:1", last: "Ruth 1:20" });
    expect(bookletPages(state.plan, { ...booklet, start: 3, length: 1 })).toBe("—");
    expect(bookletVerses(state, { ...booklet, start: 3, length: 1 })).toBeNull();
  });
});

describe("book-designer §6.6, page design: the picture pages' designs", () => {
  const single = (caption: string): PageDesign => ({
    document: null,
    documentPage: 1,
    fit: "fit",
    area: "bleed",
    caption,
  });

  it("sets and clears one page's design, leaving the insert's other pages", () => {
    const a = withDesign({ fixed: {}, inserts: [insert("p1", 1)] }, "p1", 1, single("one"));
    expect(a.inserts[0]?.designs).toEqual({ "1": single("one") });
    const two = withDesign(a, "p1", 0, single("two"));
    expect(Object.keys(two.inserts[0]?.designs ?? {})).toEqual(["0", "1"]);
    const cleared = withDesign(withDesign(two, "p1", 1, null), "p1", 0, null);
    expect(cleared.inserts[0]).not.toHaveProperty("designs");
    // An insert that isn't there is left alone.
    expect(withDesign(two, "nope", 0, single("x"))).toBe(two);
  });

  it("draws both pages of a spread from its first page's design (designer §5.1)", () => {
    const state = {
      arrangement: {
        fixed: {},
        inserts: [{ ...insert("p1", 1), designs: { "1": single("wide") }, spreads: [1] }],
      },
    };
    expect(spreadOn(state, "p1", 1)).toEqual({ design: single("wide"), first: 1, half: "left" });
    expect(spreadOn(state, "p1", 2)).toEqual({ design: single("wide"), first: 1, half: "right" });
    expect(spreadOn(state, "p1", 0)).toBeUndefined();
    expect(shownOn(state, "p1", 2)).toEqual(single("wide"));
    expect(shownOn(state, "p1", 0)).toBeUndefined();
  });

  it("lists an insert's pages with their places in the book", () => {
    const plan = {
      binding: "perfect",
      pages: [
        { kind: "text", text: 1, number: 1 },
        { kind: "picture", insert: "p1", page: 0 },
        { kind: "picture", insert: "p1", page: 1 },
        { kind: "text", text: 2, number: 4 },
      ],
      booklets: [],
      insertPages: { p1: 2 },
      dropped: [],
      textLeaves: 2,
    } as const;
    expect(insertPageNumbers(plan as never, "p1")).toEqual([
      { page: 0, at: 2 },
      { page: 1, at: 3 },
    ]);
  });

  it("marks a page that has something on it, a single document or layers", () => {
    const design = {
      document: "d",
      documentPage: 1,
      fit: "fit" as const,
      area: "margins" as const,
      caption: "",
    };
    expect(isDesigned(undefined)).toBe(false);
    expect(isDesigned({ ...design, document: null })).toBe(false);
    expect(isDesigned(design)).toBe(true);
    expect(isDesigned({ version: 1, layers: [] })).toBe(false);
  });
});

describe('book-designer §6.6: where "after page" puts a new leaf', () => {
  // Text pages 1–8, a leaf of pictures (pages 9, 10) at boundary 4, then text pages 9 onward.
  const plan = {
    binding: "perfect",
    pages: [
      ...Array.from({ length: 8 }, (_, i) => ({ kind: "text", text: i + 1, number: i + 1 })),
      { kind: "picture", insert: "p1", page: 0 },
      { kind: "picture", insert: "p1", page: 1 },
      ...Array.from({ length: 6 }, (_, i) => ({ kind: "text", text: i + 9, number: i + 11 })),
    ],
    booklets: [],
    insertPages: { p1: 2 },
    dropped: [],
    textLeaves: 7,
  } as never;
  const inserts = [insert("p1", 4)];

  it("counts the picture leaves already in the book", () => {
    // Book page 12 is text page 10, in leaf 5: the new leaf is pages 13 and 14, not 15 and 16.
    expect(boundaryAfterBookPage(plan, inserts, 12)).toBe(5);
    expect(boundaryAfterBookPage(plan, inserts, 0)).toBe(0);
    expect(boundaryAfterBookPage(plan, inserts, 8)).toBe(4);
  });

  it("puts one after a picture page where that insert is, and refuses a page past the end", () => {
    expect(boundaryAfterBookPage(plan, inserts, 10)).toBe(4);
    expect(boundaryAfterBookPage(plan, inserts, 99)).toBeNull();
  });
});

describe("designer.md §9: the page editor's Previous and Next", () => {
  const text = { kind: "text", text: 1, number: 1 } as const;
  const pic = (insert: string, page: number) => ({ kind: "picture", insert, page }) as const;
  /** The pages, and the first page of each insert's spreads. */
  const stateOf = (pages: { kind: string }[], spreads: Record<string, number[]> = {}) =>
    ({
      plan: { pages },
      arrangement: {
        fixed: {},
        inserts: Object.entries(spreads).map(([id, s]) => ({ id, spreads: s })),
      },
    }) as unknown as ArrangementState;

  it("turns the picture pages in the book's order", () => {
    const state = stateOf([text, text, pic("p1", 0), pic("p1", 1), pic("p2", 0), pic("p2", 1)]);
    expect(pictureStops(state).map((s) => s.at)).toEqual([3, 4, 5, 6]);
  });

  it("stops once at a spread", () => {
    const state = stateOf([text, text, pic("p1", 0), pic("p1", 1), pic("p1", 2), pic("p1", 3)], {
      p1: [1],
    });
    expect(pictureStops(state).map((s) => s.at)).toEqual([3, 4, 6]);
  });
});

describe("a page being designed beside the one facing it (the owner, 2026-12-11)", () => {
  const text = { kind: "text", text: 1, number: 1 } as const;
  const pic = (page: number) => ({ kind: "picture", insert: "a", page }) as const;
  const plan = { pages: [text, text, pic(0), pic(1), text], booklets: [] };

  it("faces any page, left with right, the book's first page alone", () => {
    expect([0, 1, 2, 3, 4].map((i) => oppositeIndex(plan, i))).toEqual([null, 2, 1, 4, 3]);
    // A saddle stitch's booklets don't face each other.
    const booklets = [
      { number: 1, start: 0, length: 4 },
      { number: 2, start: 4, length: 1 },
    ] as unknown as Plan["booklets"];
    expect(oppositeIndex({ ...plan, booklets }, 3)).toBeNull();
    expect(oppositeIndex({ ...plan, booklets }, 4)).toBeNull();
  });

  it("designs the picture page of a pair turned to, the same side first, or none", () => {
    const whole = { start: 0, length: 5 };
    expect(pictureOnLeaf(plan, whole, 1, true)).toEqual({ insert: "a", page: 0 });
    expect(pictureOnLeaf(plan, whole, 2, false)).toEqual({ insert: "a", page: 1 });
    expect(pictureOnLeaf(plan, whole, 0, true)).toBeNull();
  });
});

describe("flipping through: jumping to a book (the owner, 2026-12-11)", () => {
  it("finds where each book opens, past the picture pages, and the pair of pages holding it", () => {
    const state = {
      plan: {
        pages: [
          { kind: "text", text: 1 },
          { kind: "picture", insert: "a", page: 0 },
          { kind: "text", text: 2 },
        ],
      },
      map: [
        { first: null, last: null },
        { first: null, last: null, books: ["Ruth", "Jonah"] },
      ],
    } as unknown as Pick<ArrangementState, "plan" | "map">;
    expect(bookStarts(state)).toEqual([
      { name: "Ruth", index: 2 },
      { name: "Jonah", index: 2 },
    ]);
    expect([0, 1, 2, 3].map(leafHolding)).toEqual([0, 1, 1, 2]);
  });
});
