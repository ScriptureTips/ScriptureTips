import { describe, expect, it } from "vitest";
import { GRID_MAX_LINES, gridLines, gridZones, snapBy, snapResize } from "./geometry.ts";

const near = (lines: number[]) => lines.map((v) => Math.round(v * 1000) / 1000);

describe("designer §7: the grid", () => {
  it("counts in from both ends, an odd count leaving a cell and the rest in the middle", () => {
    // 154 mm (an A5 page and its 3 mm bleed) in 10 mm cells: 7 each side, 14 mm in the middle.
    expect(near(gridLines(154, 10))).toEqual([
      10, 20, 30, 40, 50, 60, 70, 84, 94, 104, 114, 124, 134, 144,
    ]);
  });

  it("leaves the remainder alone in the middle when the count is even", () => {
    // 206 mm in 10 mm cells: 20 whole and 6 over, so 10 a side, 6 in the middle.
    const lines = gridLines(206, 10);
    expect(lines).toHaveLength(20);
    expect(near(lines).slice(9, 11)).toEqual([100, 106]);
    expect(near(gridLines(46, 10))).toEqual([10, 20, 26, 36]);
    // 40 mm: they meet in the middle, one line there.
    expect(near(gridLines(40, 10))).toEqual([10, 20, 30]);
  });

  it("draws nothing for a cell wider than half the side, nothing or too fine", () => {
    expect(gridLines(15, 10)).toEqual([]);
    expect(gridLines(100, 0)).toEqual([]);
    expect(gridLines(1000, 1000 / (GRID_MAX_LINES + 2))).toEqual([]);
  });
});

describe("designer §7: snapping", () => {
  const lines = { x: [0, 0.25, 0.5, 1], y: [0, 0.3, 1] };
  const near = { x: 0.02, y: 0.02 };

  it("moves a box so its nearest edge or middle lies on a line, each way on its own", () => {
    // Its left (0.26) is 0.01 from 0.25; its top (0.33) 0.03 from 0.3, too far; its bottom 0.43.
    const left = snapBy({ x: 0.26, y: 0.33, w: 0.1, h: 0.1 }, lines, near);
    expect(left.x).toBeCloseTo(-0.01);
    expect(left.y).toBe(0);
    // Its middle (0.49) to 0.5.
    const by = snapBy({ x: 0.39, y: 0.5, w: 0.2, h: 0.1 }, lines, near);
    expect(by.x).toBeCloseTo(0.01);
  });

  it("puts the edges a corner moves on a line, the opposite corner staying", () => {
    // The south-east corner: its right (0.49) to 0.5, its bottom (0.29) to 0.3.
    expect(snapResize({ x: 0.1, y: 0.1, w: 0.39, h: 0.19 }, "se", lines, near, false)).toEqual({
      x: 0.1,
      y: 0.1,
      w: 0.4,
      h: 0.2,
    });
    // The north-west corner: its left (0.24) to 0.25, the right edge staying at 0.5.
    expect(snapResize({ x: 0.24, y: 0.5, w: 0.26, h: 0.1 }, "nw", lines, near, false)).toEqual({
      x: 0.25,
      y: 0.5,
      w: 0.25,
      h: 0.1,
    });
  });

  it("keeps proportions by the nearer edge, and leaves a box with no line near alone", () => {
    // Right 0.49 is 0.01 from 0.5; bottom 0.31 is 0.01 from 0.3 too: across goes first.
    const kept = snapResize({ x: 0.1, y: 0.11, w: 0.39, h: 0.2 }, "se", lines, near, true);
    expect(kept.w).toBeCloseTo(0.4);
    expect(kept.h / kept.w).toBeCloseTo(0.2 / 0.39);
    const box = { x: 0.6, y: 0.5, w: 0.1, h: 0.1 };
    expect(snapResize(box, "se", lines, near, false)).toBe(box);
  });
});

describe("designer.md §7: the grid is counted from the print area's edges (the owner's corrections, 2026-12-08)", () => {
  const near = (v: readonly number[]) => v.map((n) => Math.round(n * 1000) / 1000);
  // A 100 mm square page, a 2 mm bleed, 10 mm cells.
  const page = { width: 100, height: 100 };
  const bleed = { kind: "bleed", box: { x: -0.02, y: -0.02, w: 1.04, h: 1.04 } };

  it("counts in from the area's edges and on out through the margins to the bleed", () => {
    // Margins: 15 mm inside (left), 25 mm outside (right); 20 mm top and bottom.
    const area = { kind: "margin", box: { x: 0.15, y: 0.2, w: 0.6, h: 0.6 } };
    const [zone, ...rest] = gridZones([area, bleed], page, 10);
    expect(rest).toEqual([]);
    expect(zone?.box).toEqual(bleed.box);
    // 15 mm to the paper's left edge: one line out at 5 mm; 25 mm to the right: two out.
    expect(near(zone?.x ?? [])).toEqual([
      0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95,
    ]);
    expect(near(zone?.y ?? [])).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
  });

  it("gives a spread's pages each their own, meeting halfway between their areas", () => {
    const left = { kind: "margin", box: { x: 0.05, y: 0.1, w: 0.38, h: 0.8 } };
    const right = { kind: "margin", box: { x: 0.57, y: 0.1, w: 0.38, h: 0.8 } };
    const zones = gridZones([right, left, bleed], { width: 200, height: 100 }, 10);
    expect(zones.map((z) => near([z.box.x, z.box.w]))).toEqual([
      [-0.02, 0.52],
      [0.5, 0.52],
    ]);
    // Each zone's lines start from its own area's edges.
    expect(zones[0]?.x).toContain(0.05);
    expect(zones[1]?.x).toContain(0.57);
  });

  it("goes from the bleed's edges without margins, and draws none too fine", () => {
    const [zone] = gridZones([bleed], page, 10);
    expect(zone?.box).toEqual(bleed.box);
    expect(near(zone?.x ?? []).at(0)).toBe(-0.02);
    expect(gridZones([bleed], page, 0.01)).toEqual([]);
  });
});
