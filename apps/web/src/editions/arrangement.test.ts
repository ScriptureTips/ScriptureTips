import { describe, expect, it } from "vitest";
import {
  type Arrangement,
  type ArrangementState,
  bookletPages,
  bookletVerses,
  boundaryAfter,
  boundaryAfterBookPage,
  insertPageNumbers,
  isDesigned,
  newInsertId,
  type PageDesign,
  pageBefore,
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
  const turns = (state: ArrangementState) =>
    pictureStops(state).map((s) => [s.at, s.facing?.at ?? null]);

  it("turns a leaf's front, then its back, with no picture page opposite either", () => {
    // Text page 1, the leaf's front (2, a left-hand page) and back (3).
    expect(turns(stateOf([text, pic("p1", 0), pic("p1", 1), text]))).toEqual([
      [2, 3],
      [3, 2],
    ]);
    // After two text pages, the front is a right-hand page.
    expect(turns(stateOf([text, text, pic("p1", 0), pic("p1", 1), text]))).toEqual([
      [3, null],
      [4, null],
    ]);
  });

  it("shows one leaf's back beside the next leaf's front, also from another insert", () => {
    const state = stateOf([text, text, pic("p1", 0), pic("p1", 1), pic("p2", 0), pic("p2", 1)]);
    expect(turns(state)).toEqual([
      [3, null],
      [4, 5],
      [5, 4],
      [6, null],
    ]);
    expect(pictureStops(state)[1]?.facing).toEqual({ insert: "p2", page: 0, at: 5 });
  });

  it("stops once at a spread, with nothing beside it", () => {
    const state = stateOf([text, text, pic("p1", 0), pic("p1", 1), pic("p1", 2), pic("p1", 3)], {
      p1: [1],
    });
    expect(turns(state)).toEqual([
      [3, null],
      [4, null],
      [6, null],
    ]);
  });

  it("draws the half of a spread split from its other page", () => {
    const state = stateOf([text, text, pic("p1", 0), pic("p1", 1), pic("p1", 2), pic("p1", 3)], {
      p1: [0],
    });
    expect(pictureStops(state).map((s) => [s.at, s.facing])).toEqual([
      [3, null],
      // Page 4 is the spread's right half, split from page 3; it's page 3's stop.
      [5, { insert: "p1", page: 1, at: 4, half: "right" }],
      // Page 6 is a left-hand page: page 7 faces it, a text page.
      [6, null],
    ]);
  });
});
