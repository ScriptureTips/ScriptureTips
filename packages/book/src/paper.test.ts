import { describe, expect, it } from "vitest";
import { gatherPageSizes, largestPaperWithin, mmFromPoints, paperOf } from "./paper.ts";

describe("domain-model §8.1: naming a document's page sizes", () => {
  it("names a size either way round, within a millimeter", () => {
    expect(paperOf(210, 297)).toEqual({ id: "a4", landscape: false });
    expect(paperOf(297, 210)).toEqual({ id: "a4", landscape: true });
    // A4 as a PDF gives it: 595.28 × 841.89 pt.
    expect(paperOf(mmFromPoints(595.28), mmFromPoints(841.89))).toEqual({
      id: "a4",
      landscape: false,
    });
    expect(paperOf(215.9, 279.4)).toMatchObject({ id: "letter" });
    expect(paperOf(152.4, 228.6)).toMatchObject({ id: "152x229" });
    // A4 with 3 mm bleed isn't A4.
    expect(paperOf(216, 303)).toBeNull();
  });

  it("finds the largest named size that fits", () => {
    // 2480 × 3508 px at 300 dpi.
    expect(largestPaperWithin(210, 297)).toBe("a4");
    // Either way round: 200 mm across is too narrow for A4 (210 mm).
    expect(largestPaperWithin(300, 200)).toBe("b5");
    expect(largestPaperWithin(300, 211)).toBe("a4");
    expect(largestPaperWithin(160, 240)).toBe("royal");
    expect(largestPaperWithin(50, 50)).toBeNull();
  });

  it("gathers pages of one size, in the order first seen", () => {
    expect(
      gatherPageSizes([
        { width: 210.02, height: 296.99 },
        { width: 297, height: 420 },
        { width: 210.2, height: 297.3 },
      ]),
    ).toEqual([
      { width: 210, height: 297, pages: 2 },
      { width: 297, height: 420, pages: 1 },
    ]);
    expect(gatherPageSizes([])).toEqual([]);
  });
});
