import { describe, expect, it } from "vitest";
import {
  type Arrangement,
  anchorAt,
  bookletSizes,
  checkArrangement,
  checkPageDesign,
  EMPTY_ARRANGEMENT,
  keepDesigns,
  type LeafInsert,
  type Plan,
  picturePapers,
  planBook,
  reanchor,
  textNumbers,
} from "./arrangement.ts";
import { sheetSides } from "./booklet.ts";

const silk = { kind: "silk", gsm: 150 } as const;
/** An insert after `before` leaves of text; `after` puts it after pages. */
const insert = (id: string, before: number, leaves: 1 | 2 = 1): LeafInsert => ({
  id,
  after: 2 * before,
  leaves,
  paper: silk,
  anchor: null,
});
const arranged = (inserts: LeafInsert[], fixed: Arrangement["fixed"] = {}): Arrangement => ({
  fixed,
  inserts,
});

const after = (id: string, pages: number, more: Partial<LeafInsert> = {}): LeafInsert => ({
  ...insert(id, 0),
  after: pages,
  ...more,
});

/**
 * The pages in reading order, short: text page numbers ("m" after a mirrored one), "-" blank,
 * "[x]" the empty page before x's pictures, "x0" picture x's page 0.
 */
const read = (plan: Plan) =>
  plan.pages.map((p) =>
    p.kind === "text"
      ? `${p.text}${p.mirrored ? "m" : ""}`
      : p.kind === "blank"
        ? "-"
        : p.kind === "back"
          ? `[${p.insert}]`
          : `${p.insert}${p.page}`,
  );

describe("book-designer §6.6: booklet sizes", () => {
  it("splits the text into equal booklets of at most the chosen sheets, the larger first", () => {
    // 100 pages are 25 sheets: 3 booklets of at most 10, so 9, 8 and 8.
    expect(bookletSizes(100, 10).map((b) => b.sheets)).toEqual([9, 8, 8]);
    expect(bookletSizes(32, 8).map((b) => b.sheets)).toEqual([8]);
    expect(bookletSizes(0, 8)).toEqual([]);
  });

  it("pads only at the end: the sheets hold the text with the fewest blank pages", () => {
    const sheets = bookletSizes(1241, 8).reduce((s, b) => s + b.sheets, 0);
    expect(sheets * 4).toBe(1244);
  });

  it("keeps a booklet the user made shorter, and splits the rest again", () => {
    const sizes = bookletSizes(100, 10, { "2": 4 });
    expect(sizes).toEqual([
      { sheets: 7, fixed: false },
      { sheets: 4, fixed: true },
      { sheets: 7, fixed: false },
      { sheets: 7, fixed: false },
    ]);
    expect(sizes.reduce((s, b) => s + b.sheets, 0)).toBe(25);
  });

  it("drops a fixed booklet past the end of the text", () => {
    expect(bookletSizes(16, 8, { "5": 2 })).toEqual([{ sheets: 4, fixed: false }]);
  });
});

describe("book-designer §6.6: a saddle-stitched book's plan", () => {
  it("without inserts lays the sheets out as booklets.pdf always has", () => {
    const plan = planBook({
      binding: "saddle",
      textPages: 20,
      sheets: 2,
      arrangement: EMPTY_ARRANGEMENT,
    });
    // Booklets of 2, 2 and 1 sheets (bookletSizes: 5 sheets, at most 2 each).
    expect(plan.booklets.map((b) => b.textSheets)).toEqual([2, 2, 1]);
    const sides = plan.booklets.flatMap((b) =>
      b.sheets.flatMap((s) => [
        [s.front.left + 1, s.front.right + 1],
        [s.back.left + 1, s.back.right + 1],
      ]),
    );
    expect(sides).toEqual(sheetSides(20, 2).map((s) => [s.left, s.right]));
  });

  it("numbers every page by its place; blank pages are counted, not numbered", () => {
    const plan = planBook({
      binding: "saddle",
      textPages: 10,
      sheets: 8,
      arrangement: EMPTY_ARRANGEMENT,
    });
    expect(read(plan)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "-", "-"]);
    expect(textNumbers(plan)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("puts two leaves at a booklet's middle on one sheet: four pages in a row", () => {
    // One booklet of 2 text sheets (8 pages); its middle is after text leaf 2.
    const plan = planBook({
      binding: "saddle",
      textPages: 8,
      sheets: 8,
      arrangement: arranged([insert("m", 2, 2)]),
    });
    expect(read(plan)).toEqual(["1", "2", "3", "4", "m0", "m1", "m2", "m3", "5", "6", "7", "8"]);
    expect(plan.booklets[0]?.sheets.map((s) => s.sheet.kind)).toEqual(["text", "text", "picture"]);
    expect(plan.insertPages).toEqual({ m: 4 });
  });

  it("brings a single leaf's partner at the mirror place, away from the middle", () => {
    // 3 text sheets (12 pages); a leaf after text leaf 1 has its partner before text leaf 6.
    const plan = planBook({
      binding: "saddle",
      textPages: 12,
      sheets: 8,
      arrangement: arranged([insert("p", 1)]),
    });
    expect(read(plan)).toEqual([
      "1",
      "2",
      "p0",
      "p1",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "p2",
      "p3",
      "11",
      "12",
    ]);
    expect(plan.booklets[0]?.sheets.map((s) => s.sheet.kind)).toEqual([
      "text",
      "picture",
      "text",
      "text",
    ]);
  });

  it("nests two leaves away from the middle as two sheets, their partners mirrored", () => {
    const plan = planBook({
      binding: "saddle",
      textPages: 12,
      sheets: 8,
      arrangement: arranged([insert("p", 1, 2)]),
    });
    expect(read(plan)).toEqual([
      "1",
      "2",
      "p0",
      "p1",
      "p2",
      "p3",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "p4",
      "p5",
      "p6",
      "p7",
      "11",
      "12",
    ]);
    // Text pages keep their sides: odd pages on the right (even places in the book from 0).
    plan.pages.forEach((p, i) => {
      if (p.kind === "text") expect(i % 2 === 0).toBe(p.text % 2 === 1);
    });
  });

  it("puts a boundary between booklets at the end of the one before", () => {
    const plan = planBook({
      binding: "saddle",
      textPages: 16,
      sheets: 2,
      arrangement: arranged([insert("e", 4)]),
    });
    // Booklet 1 (text leaves 1–4) ends with the leaf; its partner wraps the booklet's front.
    expect(read(plan).slice(0, 12)).toEqual([
      "e2",
      "e3",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "e0",
      "e1",
    ]);
    expect(plan.booklets[1]?.sheets.every((s) => s.sheet.kind === "text")).toBe(true);
  });

  it("counts picture pages in the numbering, and leaves out an insert past the end", () => {
    const plan = planBook({
      binding: "saddle",
      textPages: 8,
      sheets: 8,
      arrangement: arranged([insert("m", 2, 2), insert("gone", 9)]),
    });
    expect(textNumbers(plan)).toEqual([1, 2, 3, 4, 9, 10, 11, 12]);
    expect(plan.dropped).toEqual(["gone"]);
    expect(picturePapers(plan)).toEqual([silk]);
  });
});

describe("book-designer §6.6: a loose-leaf book's plan (coil, perfect, case)", () => {
  it("inserts leaves anywhere, with no partner, an odd book's last back blank", () => {
    const plan = planBook({
      binding: "perfect",
      textPages: 7,
      sheets: 8,
      arrangement: arranged([insert("a", 0), insert("b", 2, 2)]),
    });
    expect(read(plan)).toEqual([
      "a0",
      "a1",
      "1",
      "2",
      "3",
      "4",
      "b0",
      "b1",
      "b2",
      "b3",
      "5",
      "6",
      "7",
      "-",
    ]);
    expect(plan.booklets).toEqual([]);
    expect(plan.leaves.map((l) => l.kind)).toEqual([
      "picture",
      "text",
      "text",
      "picture",
      "picture",
      "text",
      "text",
    ]);
    expect(textNumbers(plan)).toEqual([3, 4, 5, 6, 11, 12, 13]);
  });

  const bound = (textPages: number, inserts: LeafInsert[]) =>
    planBook({ binding: "case", textPages, sheets: 8, arrangement: arranged(inserts) });

  it("leaves a sheet's back empty before leaves that go between its pages, the text after them on the right and the pages that change sides mirrored", () => {
    const plan = bound(6, [after("a", 3)]);
    expect(read(plan)).toEqual(["1", "2", "3", "[a]", "a0", "a1", "4m", "5m", "6m", "-"]);
    expect(plan.insertPages).toEqual({ a: 2 });
    expect(plan.leaves.map((l) => l.kind)).toEqual(["text", "text", "picture", "text", "text"]);
    // The empty page counts, unnumbered.
    expect(textNumbers(plan)).toEqual([1, 2, 3, 7, 8, 9]);
  });

  it("turns the pages back with a second place between a sheet's pages", () => {
    expect(read(bound(6, [after("a", 1), after("b", 4)]))).toEqual([
      "1",
      "[a]",
      "a0",
      "a1",
      "2m",
      "3m",
      "4m",
      "[b]",
      "b0",
      "b1",
      "5",
      "6",
    ]);
  });

  it("shares one empty page between leaves at the same place: the one with a design has it", () => {
    const design = { version: 1, layers: [] } as const;
    expect(read(bound(2, [after("a", 1), after("b", 1)]))).toContain("[a]");
    const plan = bound(2, [after("a", 1), after("b", 1, { back: design })]);
    expect(read(plan)).toEqual(["1", "[b]", "a0", "a1", "b0", "b1", "2m", "-"]);
  });

  it("puts the empty page after an odd text's last page too", () => {
    expect(read(bound(3, [after("a", 3)]))).toEqual(["1", "2", "3", "[a]", "a0", "a1"]);
  });
});

describe("book-designer §6.6: anchored to the text, not the page", () => {
  const map = [
    { first: "Exodus 1:1", last: "Exodus 1:9" },
    { first: "Exodus 1:10", last: "Exodus 2:3" },
    { first: "Exodus 2:4", last: "Exodus 3:1" },
    // A page with no verse (a blank page before a book).
    { first: null, last: null },
    { first: "Exodus 4:1", last: "Exodus 4:9" },
    { first: "Exodus 4:10", last: "Exodus 4:20" },
  ];

  it("anchors to the last verse before its place", () => {
    expect(anchorAt(2, map)).toBe("Exodus 2:3");
    // Page 4 has no verse: page 3's last.
    expect(anchorAt(4, map)).toBe("Exodus 3:1");
    expect(anchorAt(0, map)).toBeNull();
  });

  it("moves an insert to its verse's new place, and says so", () => {
    const before: Arrangement = {
      fixed: { "1": 2 },
      inserts: [{ ...insert("x", 1), anchor: "Exodus 2:3" }],
    };
    const { arrangement, moved } = reanchor(before, map, "perfect");
    expect(arrangement.inserts[0]?.after).toBe(2);
    expect(moved).toEqual([]);
    // A page more before it: Exodus 2:3 now ends page 3, and the leaf follows it.
    const longer = [{ first: "Exodus 1:1", last: "Exodus 1:5" }, ...map];
    const later = reanchor(before, longer, "perfect");
    expect(later.arrangement.inserts[0]?.after).toBe(3);
    expect(later.moved).toEqual([{ insert: "x", anchor: "Exodus 2:3", from: 3, to: 4 }]);
    expect(later.arrangement.fixed).toEqual({ "1": 2 });
    // A saddle stitch's goes between leaves: after the leaf holding that page.
    expect(reanchor(before, longer, "saddle").arrangement.inserts[0]?.after).toBe(4);
  });

  it("follows a verse split over two pages to the page it ends on", () => {
    const split = [
      { first: "Ruth 1:1", last: "Ruth 1:22" },
      { first: "Ruth 1:22", last: "Ruth 1:22" },
      { first: "Jonah 1:1", last: "Jonah 1:9" },
    ];
    const before = arranged([after("x", 1, { anchor: "Ruth 1:22" })]);
    expect(reanchor(before, split, "case").arrangement.inserts[0]?.after).toBe(2);
  });
});

describe("book-designer §6.6: leaves in a booklet's back half", () => {
  it("reads the user's two leaves in order, their partners mirrored before them", () => {
    // 3 text sheets; after text leaf 5 is the back half's depth 1.
    const plan = planBook({
      binding: "saddle",
      textPages: 12,
      sheets: 8,
      arrangement: arranged([insert("q", 5, 2)]),
    });
    expect(read(plan)).toEqual([
      "1",
      "2",
      "q4",
      "q5",
      "q6",
      "q7",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "q0",
      "q1",
      "q2",
      "q3",
      "11",
      "12",
    ]);
  });
});

describe("book-designer §6.6: an arrangement sent to the API", () => {
  const map = [
    { first: "Ruth 1:1", last: "Ruth 1:9" },
    { first: "Ruth 1:10", last: "Ruth 1:20" },
    { first: "Ruth 1:21", last: "Ruth 2:4" },
  ];
  const book = { binding: "perfect", textPages: 3, sheets: 8, map } as const;
  const sent = (inserts: unknown[], fixed: unknown = {}) =>
    checkArrangement({ fixed, inserts }, book);
  const leaf = { id: "a", after: 2, leaves: 1, paper: { kind: "gloss", gsm: 170 } };

  it("takes a sound one, its anchors the server's own", () => {
    expect(sent([{ ...leaf, anchor: "Genesis 1:1" }], { "1": 2 })).toEqual({
      arrangement: {
        fixed: { "1": 2 },
        inserts: [{ ...leaf, paper: { kind: "gloss", gsm: 170 }, anchor: "Ruth 1:20" }],
      },
    });
  });

  it("refuses what isn't one, with the reason", () => {
    expect(checkArrangement(null, book)).toEqual({ problem: "arrangement-invalid" });
    expect(sent([leaf, leaf])).toEqual({ problem: "insert-duplicate" });
    expect(sent([{ ...leaf, after: 4 }])).toEqual({ problem: "insert-out-of-range" });
    // A saddle stitch's leaves go between leaves of the text, up to its blank pages.
    const stitched = { ...book, binding: "saddle" } as const;
    const put = (n: number) =>
      checkArrangement({ fixed: {}, inserts: [{ ...leaf, after: n }] }, stitched);
    expect(put(1)).toEqual({ problem: "insert-out-of-range" });
    expect(put(4)).toHaveProperty("arrangement");
    // Any binding takes a long section, such as maps.
    expect(sent([{ ...leaf, leaves: 32 }])).toHaveProperty("arrangement");
    expect(sent([{ ...leaf, leaves: 33 }])).toEqual({ problem: "insert-out-of-range" });
    expect(
      checkArrangement({ fixed: {}, inserts: [{ ...leaf, after: 4, leaves: 20 }] }, stitched),
    ).toHaveProperty("arrangement");
    const many = Array.from({ length: 13 }, (_, i) => ({ ...leaf, id: `m${i}`, leaves: 32 }));
    expect(sent(many)).toEqual({ problem: "too-many-inserts" });
    expect(sent([{ ...leaf, paper: { kind: "foil", gsm: 170 } }])).toEqual({
      problem: "paper-invalid",
    });
    expect(sent([{ ...leaf, paper: { kind: "silk", gsm: 500 } }])).toEqual({
      problem: "paper-invalid",
    });
    expect(sent([], { "0": 2 })).toEqual({ problem: "booklet-size-invalid" });
    expect(sent([], { "1": 9 })).toEqual({ problem: "booklet-size-invalid" });
    expect(sent(Array.from({ length: 201 }, (_, i) => ({ ...leaf, id: `x${i}` })))).toEqual({
      problem: "too-many-inserts",
    });
  });
  it("takes no page designs from the sender: they're set a page at a time (designer.md §9)", () => {
    const placed = sent([{ ...leaf, designs: { "0": { version: 1, layers: [] } }, spreads: [0] }]);
    expect("arrangement" in placed && placed.arrangement.inserts[0]).not.toHaveProperty("designs");
    expect("arrangement" in placed && placed.arrangement.inserts[0]).not.toHaveProperty("spreads");
  });
});

describe("designer.md §9: page designs kept by insert", () => {
  const paper = { kind: "silk", gsm: 150 } as const;
  const d = { version: 1, layers: [] } as const;
  const insert = { id: "a", after: 2, leaves: 1, paper, anchor: null } as const;

  it("keeps each insert's designs and spreads from the saved arrangement, on the pages it still has", () => {
    const saved = {
      fixed: {},
      inserts: [{ ...insert, leaves: 2, designs: { "0": d, "1": d, "3": d }, spreads: [1, 3] }],
    } as const;
    const kept = keepDesigns({ fixed: {}, inserts: [{ ...insert, after: 4 }] }, saved, { a: 2 });
    // Page 3 is gone with the second leaf, and page 1's spread lost its second page.
    expect(kept.inserts[0]).toEqual({ ...insert, after: 4, designs: { "0": d, "1": d } });
  });

  it("keeps an insert's empty page's design, whether or not it has that page now", () => {
    const saved = { fixed: {}, inserts: [{ ...insert, back: d }] };
    const kept = keepDesigns({ fixed: {}, inserts: [insert] }, saved, { a: 2 });
    expect(kept.inserts[0]).toEqual({ ...insert, back: d });
  });

  it("gives a new insert none", () => {
    const kept = keepDesigns({ fixed: {}, inserts: [{ ...insert, id: "b" }] }, null, { b: 2 });
    expect(kept.inserts[0]).toEqual({ ...insert, id: "b" });
  });
});

describe("designer.md §9: a page design's content", () => {
  const single = {
    document: "01a22aed-79ab-75bc-9a2e-238ffcc54978",
    documentPage: 1,
    fit: "fit",
    area: "margins",
    caption: "",
  };

  it("takes layers within a picture page's limits, or a single document (1.7)", () => {
    expect(checkPageDesign({ version: 1, layers: [] })).toEqual({ version: 1, layers: [] });
    expect(checkPageDesign(single)).toEqual(single);
    expect(checkPageDesign({ ...single, document: null })).toMatchObject({ document: null });
  });

  it("refuses anything else", () => {
    expect(checkPageDesign({ ...single, area: "spine" })).toBeNull();
    expect(checkPageDesign({ ...single, caption: "x".repeat(301) })).toBeNull();
    expect(checkPageDesign({ elements: [] })).toBeNull();
    expect(checkPageDesign(null)).toBeNull();
  });
});

describe("a long run of picture leaves in a bound book (the owner, 2026-12-11)", () => {
  it("places every page, with the back left empty after a right-hand page", () => {
    const maps = {
      id: "maps",
      after: 1,
      leaves: 20,
      paper: { kind: "gloss" as const, gsm: 170 },
      anchor: null,
    };
    const plan = planBook({
      binding: "perfect",
      textPages: 4,
      sheets: 8,
      arrangement: { fixed: {}, inserts: [maps] },
    });
    expect(plan.insertPages["maps"]).toBe(40);
    expect(plan.pages.slice(0, 3).map((x) => x.kind)).toEqual(["text", "back", "picture"]);
    expect(plan.pages.filter((x) => x.kind === "picture")).toHaveLength(40);
    expect(plan.leaves.filter((x) => x.kind === "picture")).toHaveLength(20);
  });
});

describe("a long run in a saddle stitch's booklet (the owner, 2026-12-11)", () => {
  const at = (after: number, leaves: number) =>
    planBook({
      binding: "saddle",
      textPages: 16,
      sheets: 8,
      arrangement: {
        fixed: {},
        inserts: [{ id: "maps", after, leaves, paper: { kind: "gloss", gsm: 170 }, anchor: null }],
      },
    });
  const read = (plan: ReturnType<typeof at>) =>
    plan.pages.flatMap((p) => (p.kind === "picture" ? [p.page] : []));
  const run = (from: number, length: number) => Array.from({ length }, (_, i) => from + i);

  it("reads straight through at the middle, in as many sheets as its leaves need", () => {
    for (const [leaves, sheets] of [
      [2, 1],
      [6, 3],
      [5, 3],
    ] as const) {
      const plan = at(8, leaves);
      expect(plan.insertPages["maps"]).toBe(4 * sheets);
      expect(read(plan)).toEqual(run(0, 4 * sheets));
    }
  });

  it("brings a partner for every leaf away from the middle", () => {
    const plan = at(4, 6);
    expect(plan.insertPages["maps"]).toBe(24);
    expect(read(plan)).toEqual(run(0, 24));
  });
});
