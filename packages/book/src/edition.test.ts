import { describe, expect, it } from "vitest";
import { DEFAULT_FORMAT } from "./describe.ts";
import { BINDINGS, DEFAULT_EDITION, formatOf, LIMITS, TRIM_PRESETS } from "./edition.ts";

describe("an edition's format (book-designer.md §4)", () => {
  it("starts as the trial's 152 × 229 mm perfect-bound paperback", () => {
    expect(DEFAULT_EDITION).toMatchObject({ width: 152, height: 229, binding: "perfect" });
    expect(formatOf(DEFAULT_EDITION)).toEqual(DEFAULT_FORMAT);
  });

  it("puts its settings over the layout defaults, leaving margins and type alone", () => {
    const format = formatOf({
      width: 127,
      height: 203,
      binding: "coil",
      caliper: 0.05,
      color: true,
    });
    expect(format).toMatchObject({
      width: 127,
      height: 203,
      binding: "coil",
      caliper: 0.05,
      color: true,
    });
    expect(format.margins).toEqual(DEFAULT_FORMAT.margins);
    expect(format.fontSize).toBe(DEFAULT_FORMAT.fontSize);
  });

  it("has presets within the limits, and the bindings a book can have", () => {
    for (const p of TRIM_PRESETS) {
      expect(p.width).toBeGreaterThanOrEqual(LIMITS.width.min);
      expect(p.width).toBeLessThanOrEqual(LIMITS.width.max);
      expect(p.height).toBeGreaterThanOrEqual(LIMITS.height.min);
      expect(p.height).toBeLessThanOrEqual(LIMITS.height.max);
    }
    expect(BINDINGS).toEqual(["perfect", "case", "coil", "saddle"]);
  });
});
