import { describe, expect, it } from "vitest";
import { bookletOf, paddedPages, paperFits, sheetSides, smallestPaper } from "./booklet.ts";

const pairs = (pages: number, sheets: number) =>
  sheetSides(pages, sheets).map((s) => [s.left, s.right]);

describe("book-designer §4: a saddle-stitched book's booklets", () => {
  it("pads the book to a multiple of 4", () => {
    expect([1, 4, 5, 10, 12, 1241].map(paddedPages)).toEqual([4, 4, 8, 12, 12, 1244]);
  });

  it("lays one booklet's pages out from the outermost sheet in, front then back", () => {
    expect(pairs(8, 2)).toEqual([
      [8, 1],
      [2, 7],
      [6, 3],
      [4, 5],
    ]);
    expect(sheetSides(8, 2).map((s) => `${s.booklet}.${s.sheet}.${s.side}`)).toEqual([
      "1.1.front",
      "1.1.back",
      "1.2.front",
      "1.2.back",
    ]);
  });

  it("pads to the next multiple of 4, the blank pages last", () => {
    // 10 pages: 11 and 12 are blank.
    expect(pairs(10, 3)).toEqual([
      [12, 1],
      [2, 11],
      [10, 3],
      [4, 9],
      [8, 5],
      [6, 7],
    ]);
  });

  it("cuts the book into booklets of the chosen length, the last shorter", () => {
    const sides = sheetSides(20, 2);
    // Booklets of 8 pages, 8 pages and 4 pages.
    expect(sides.map((s) => s.booklet)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3]);
    expect(pairs(20, 2).slice(4)).toEqual([
      [16, 9],
      [10, 15],
      [14, 11],
      [12, 13],
      [20, 17],
      [18, 19],
    ]);
  });

  it("puts every page on exactly one side", () => {
    const seen = sheetSides(1241, 8).flatMap((s) => [s.left, s.right]);
    expect(seen.length).toBe(1244);
    expect(new Set(seen).size).toBe(1244);
    expect(Math.min(...seen)).toBe(1);
    expect(Math.max(...seen)).toBe(1244);
  });

  it("takes the smallest paper two pages fit on side by side", () => {
    expect(smallestPaper({ width: 148, height: 210 })).toBe("a4");
    // Two 152 mm pages are wider than A4 (297 mm).
    expect(paperFits({ width: 152, height: 229 }, { width: 210, height: 297 })).toBe(false);
    // Either way round.
    expect(paperFits({ width: 152, height: 229 }, { width: 320, height: 240 })).toBe(true);
    expect(smallestPaper({ width: 152, height: 229 })).toBe("tabloid");
    expect(smallestPaper({ width: 300, height: 400 })).toBeNull();
    expect(bookletOf({ width: 148, height: 210 })).toEqual({
      sheets: 8,
      paper: "a4",
      width: 210,
      height: 297,
    });
    const own = { sheets: 3, paper: "custom" as const, width: 320, height: 240 };
    expect(bookletOf({ width: 148, height: 210, booklet: own })).toEqual(own);
  });
});
