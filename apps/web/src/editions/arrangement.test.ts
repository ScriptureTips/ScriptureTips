import { describe, expect, it } from "vitest";
import {
  type Arrangement,
  type ArrangementState,
  BACK_PAGE,
  bookletPages,
  bookletVerses,
  bookStarts,
  boundaryAfterBookPage,
  designOn,
  inBooklet,
  insertPageNumbers,
  isDesigned,
  leafHolding,
  newInsertId,
  oppositeIndex,
  type PageDesign,
  type Plan,
  partVerses,
  pictureOnLeaf,
  pictureStops,
  shelfOf,
  shownOn,
  spreadOn,
  withBookletSize,
  withDesign,
  withInsert,
} from "./arrangement.ts";

const silk = { kind: "silk", gsm: 150 } as const;
const insert = (id: string, after: number) => ({
  id,
  after,
  leaves: 1 as const,
  paper: silk,
  anchor: null,
});
const empty: Arrangement = { fixed: {}, inserts: [] };

describe("book-designer §6.6: the arrange modal's rules", () => {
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

  it("keeps the order of leaves at one place, a new one going ahead of one chosen", () => {
    const a = withInsert(withInsert(empty, "p1", insert("p1", 0)), "p2", insert("p2", 0), "p1");
    expect(a.inserts.map((i) => i.id)).toEqual(["p2", "p1"]);
    expect(withInsert(a, "p3", insert("p3", 0)).inserts.map((i) => i.id)).toEqual([
      "p2",
      "p1",
      "p3",
    ]);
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
  // Text pages 1–8, a leaf of pictures (pages 9, 10), then text pages 9 onward.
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
  const inserts = [insert("p1", 8)];

  it("counts the picture leaves already in the book", () => {
    // Book page 12 is text page 10, the back of its leaf: the new leaf comes after 10 text pages.
    expect(boundaryAfterBookPage(plan, inserts, 12)).toBe(10);
    expect(boundaryAfterBookPage(plan, inserts, 11)).toBe(10);
    expect(boundaryAfterBookPage(plan, inserts, 0)).toBe(0);
    expect(boundaryAfterBookPage(plan, inserts, 8)).toBe(8);
  });

  it("puts one after a picture page where that insert is, and refuses a page past the end", () => {
    expect(boundaryAfterBookPage(plan, inserts, 10)).toBe(8);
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

describe("the workspace of a bound book (the owner's design, 2026-12-11)", () => {
  const at = (text: number) => ({ kind: "text", text, number: text }) as const;
  const pic = (insert: string, page: number) => ({ kind: "picture", insert, page }) as const;
  const page = (verse: string | null, more: { books?: string[] } = {}) => ({
    first: verse,
    last: verse,
    ...more,
  });
  // Title, credits; Ruth on pages 3 to 6; Jonah from page 7; Obadiah from page 10, sharing a sheet.
  const map = [
    page(null),
    page(null),
    page("Ruth 1:1", { books: ["Ruth"] }),
    page("Ruth 2:3"),
    page("Ruth 4:22"),
    page(null),
    page("Jonah 1:1", { books: ["Jonah"] }),
    page("Jonah 3:2"),
    page("Jonah 4:11"),
    page("Obadiah 1:1", { books: ["Obadiah"] }),
  ];
  const back = (insert: string) => ({ kind: "back", insert }) as const;
  const shelf = (pages: ReturnType<typeof at | typeof pic | typeof back>[]) =>
    shelfOf({ plan: { pages } as unknown as Plan, map }).map((i) =>
      i.kind === "book"
        ? [i.name, i.part ? partVerses(i.first, i.last) : "whole", i.index]
        : i.kind === "gap"
          ? ["+", i.after, ...(i.ahead ? [i.ahead] : [])]
          : i.kind === "front"
            ? [i.page, i.index]
            : [i.kind, i.insert],
    );

  it("lists the books with a place for leaves between every two", () => {
    expect(shelf([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(at))).toEqual([
      ["+", 0],
      ["title", 0],
      ["+", 1],
      ["credits", 1],
      ["+", 2],
      ["Ruth", "whole", 2],
      ["+", 6],
      ["Jonah", "whole", 6],
      // Obadiah starts on the back of Jonah's last page: leaves there bring an empty page.
      ["+", 9],
      ["Obadiah", "whole", 9],
      ["+", 10],
    ]);
  });

  it("has a place before each group of leaves, even the first thing in the book", () => {
    const pages = [pic("p1", 0), pic("p1", 1), pic("p2", 0), pic("p2", 1), at(1), at(2), at(3)];
    expect(shelf(pages).slice(0, 10)).toEqual([
      ["+", 0, "p1"],
      ["leaves", "p1"],
      ["+", 0, "p2"],
      ["leaves", "p2"],
      ["+", 0],
      ["title", 4],
      ["+", 1],
      ["credits", 5],
      ["+", 2],
      ["Ruth", "whole", 6],
    ]);
  });

  it("splits a book at its picture leaves, each part named by its verses", () => {
    const pages = [at(1), at(2), at(3), at(4), pic("p1", 0), pic("p1", 1), at(5), at(6)];
    expect(shelf([...pages, at(7), at(8), at(9), back("p2"), pic("p2", 0), at(10)])).toEqual([
      ["+", 0],
      ["title", 0],
      ["+", 1],
      ["credits", 1],
      ["+", 2],
      ["Ruth", "Ruth 1:1 – 2:3", 2],
      ["+", 4, "p1"],
      ["leaves", "p1"],
      ["+", 4],
      ["Ruth", "Ruth 4:22 – 4:22", 6],
      ["+", 6],
      ["Jonah", "whole", 8],
      ["+", 9, "p2"],
      ["back", "p2"],
      ["leaves", "p2"],
      ["+", 9],
      ["Obadiah", "whole", 13],
      ["+", 10],
    ]);
  });

  it("keeps the design of the empty page with its leaves", () => {
    const design = { version: 1, layers: [] } as unknown as PageDesign;
    const a = { fixed: {}, inserts: [insert("p2", 9)] };
    const designed = withDesign(a, "p2", BACK_PAGE, design);
    expect(designOn({ arrangement: designed }, "p2", BACK_PAGE)).toBe(design);
    expect(designed.inserts[0]?.designs).toBeUndefined();
    expect(withDesign(designed, "p2", BACK_PAGE, null).inserts[0]?.back).toBeUndefined();
    const plan = { pages: [back("p2"), pic("p2", 0)] } as unknown as Plan;
    expect(insertPageNumbers(plan, "p2")).toEqual([
      { page: BACK_PAGE, at: 1 },
      { page: 0, at: 2 },
    ]);
  });

  it("gives a boundary between booklets to the one before", () => {
    const second = { number: 2, firstLeaf: 4, textLeaves: 4 };
    expect([8, 10, 16, 18].map((n) => inBooklet(second, n))).toEqual([false, true, true, false]);
    expect(inBooklet({ number: 1, firstLeaf: 0, textLeaves: 4 }, 0)).toBe(true);
  });
});
