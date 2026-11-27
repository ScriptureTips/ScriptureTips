import { describe, expect, it } from "vitest";
import { DEFAULT_FORMAT } from "./describe.ts";
import { BINDINGS, INNER_EXTRA_MAX, innerExtra, LIMITS, TRIM_PRESETS } from "./edition.ts";

describe("a book's page and paper (book-designer.md §4)", () => {
  it("has presets within the limits, and the bindings a book can have", () => {
    for (const p of TRIM_PRESETS) {
      expect(p.width).toBeGreaterThanOrEqual(LIMITS.width.min);
      expect(p.width).toBeLessThanOrEqual(LIMITS.width.max);
      expect(p.height).toBeGreaterThanOrEqual(LIMITS.height.min);
      expect(p.height).toBeLessThanOrEqual(LIMITS.height.max);
    }
    expect(BINDINGS).toEqual(["perfect", "case", "coil", "saddle"]);
  });

  it("prints no bleed unless the settings ask for it", () => {
    expect(DEFAULT_FORMAT.bleed).toBe(0);
  });
});

describe("the inner margin widens with the page count (book-designer.md §4)", () => {
  const perfect = { binding: "perfect" } as const;

  it("grows with the pages, in half-millimeter steps", () => {
    expect(innerExtra(perfect, 4)).toBe(0);
    expect(innerExtra(perfect, 100)).toBe(0.5);
    expect(innerExtra(perfect, 400)).toBe(2.5);
    expect(innerExtra({ binding: "case" }, 400)).toBe(2.5);
  });

  it("stops at a limit, so a Bible's text isn't squeezed", () => {
    expect(innerExtra(perfect, 1200)).toBeLessThanOrEqual(INNER_EXTRA_MAX);
    expect(innerExtra(perfect, 5000)).toBe(INNER_EXTRA_MAX);
  });

  it("leaves a book that opens flat alone", () => {
    expect(innerExtra({ binding: "coil" }, 1200)).toBe(0);
    expect(innerExtra({ binding: "saddle" }, 1200)).toBe(0);
  });
});
