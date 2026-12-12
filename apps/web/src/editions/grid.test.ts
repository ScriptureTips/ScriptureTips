import { describe, expect, it } from "vitest";
import { DEFAULT_GRID, gridMm, readGrid } from "./grid.ts";

describe("the page designer's grid, as this device remembers it", () => {
  it("reads what was kept, and the default for anything missing or wrong", () => {
    expect(readGrid(null)).toEqual(DEFAULT_GRID);
    expect(readGrid("{not json")).toEqual(DEFAULT_GRID);
    expect(
      readGrid(JSON.stringify({ on: true, unit: "in", sizes: { in: 0.5, mm: 0.2 }, snap: true })),
    ).toEqual({ on: true, unit: "in", sizes: { mm: 10, in: 0.5, pt: 36 }, snap: true });
    expect(readGrid(JSON.stringify({ on: "yes", unit: "cm" }))).toEqual(DEFAULT_GRID);
  });

  it("gives its cell in mm from the size in its unit", () => {
    expect(
      gridMm({ ...DEFAULT_GRID, unit: "in", sizes: { ...DEFAULT_GRID.sizes, in: 0.25 } }),
    ).toBe(6.35);
    expect(gridMm({ ...DEFAULT_GRID, unit: "pt", sizes: { ...DEFAULT_GRID.sizes, pt: 72 } })).toBe(
      25.4,
    );
    expect(gridMm(DEFAULT_GRID)).toBe(10);
  });
});
