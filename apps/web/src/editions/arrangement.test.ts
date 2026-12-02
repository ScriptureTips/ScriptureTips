import { describe, expect, it } from "vitest";
import {
  type Arrangement,
  type ArrangementState,
  bookletPages,
  bookletVerses,
  boundaryAfter,
  boundaryAfterBookPage,
  insertPageNumbers,
  newInsertId,
  pageBefore,
  printedDpi,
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
  const design = {
    document: "d",
    documentPage: 1,
    fit: "fit" as const,
    area: "margins" as const,
    caption: "",
  };

  it("sets and takes off one page's design, leaving the insert's other pages", () => {
    const a = withDesign({ fixed: {}, inserts: [insert("p1", 1)] }, "p1", 1, design);
    expect(a.inserts[0]?.designs).toEqual({ "1": design });
    const two = withDesign(a, "p1", 0, { ...design, caption: "Map" });
    expect(Object.keys(two.inserts[0]?.designs ?? {})).toEqual(["0", "1"]);
    const cleared = withDesign(withDesign(two, "p1", 1, null), "p1", 0, null);
    expect(cleared.inserts[0]).not.toHaveProperty("designs");
    // An insert that isn't there is left alone.
    expect(withDesign(two, "nope", 0, design)).toBe(two);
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

  it("works out the resolution a picture prints at, whole or covering the area", () => {
    // 1800 × 1200 px in a 100 × 100 mm box: whole, its long side across the box prints at 457 dpi; covering, the box is filled by
    // its short side and the picture cropped, so 305.
    const image = { width: 1800, height: 1200 };
    expect(printedDpi(image, { width: 100, height: 100 }, "fit")).toBe(457);
    expect(printedDpi(image, { width: 100, height: 100 }, "fill")).toBe(305);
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
