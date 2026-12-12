import { describe, expect, it } from "vitest";
import {
  boostCharacters,
  checkLayout,
  DEFAULT_LAYOUT,
  type LayoutSettings,
  layoutSettings,
  marginsWiden,
  printOf,
  settingsKey,
  withPrint,
} from "./layout.ts";
import { leafPaper, placeAt } from "./sheet.ts";

const format = (changes: Partial<LayoutSettings["format"]>): LayoutSettings => ({
  ...DEFAULT_LAYOUT,
  format: { ...DEFAULT_LAYOUT.format, ...changes },
});
const margins = (changes: Partial<LayoutSettings["format"]["margins"]>) =>
  format({ margins: { ...DEFAULT_LAYOUT.format.margins, ...changes } });

describe("book-designer.md §4: a release's base options", () => {
  it("checks a saddle-stitched book's booklets: their sheets and a paper two pages fit on", () => {
    const a5 = { width: 148, height: 210, binding: "saddle" as const };
    const a4 = { paper: "a4" as const, width: 210, height: 297 };
    const check = (booklet: Partial<NonNullable<LayoutSettings["format"]["booklet"]>>) =>
      checkLayout(format({ ...a5, booklet: { sheets: 8, ...a4, ...booklet } }));
    expect(check({})).toBeNull();
    // Left out, the defaults are used.
    expect(checkLayout(format(a5))).toBeNull();
    expect(check({ sheets: 0 })).toBe("booklet-sheets-out-of-range");
    expect(check({ sheets: 2.5 })).toBe("booklet-sheets-out-of-range");
    expect(check({ paper: "a9" as "a4" })).toBe("unknown-paper");
    // A named paper is its own size.
    expect(check({ width: 220 })).toBe("unknown-paper");
    expect(check({ paper: "custom", width: 320, height: 240 })).toBeNull();
    expect(check({ paper: "custom", width: 50, height: 240 })).toBe("sheet-paper-out-of-range");
    expect(check({ paper: "a5", width: 148, height: 210 })).toBe("booklet-paper-too-small");
    expect(check({ paper: "custom", width: 290, height: 240 })).toBe("booklet-paper-too-small");
    // Another binding has no booklets to check.
    expect(
      checkLayout(format({ ...a5, binding: "perfect", booklet: { sheets: 0, ...a4 } })),
    ).toBeNull();
  });

  it("accepts the defaults, and A4 and A5 pages", () => {
    expect(checkLayout(DEFAULT_LAYOUT)).toBeNull();
    expect(checkLayout(format({ width: 210, height: 297 }))).toBeNull();
    expect(checkLayout(format({ width: 148, height: 210 }))).toBeNull();
  });

  it.each([
    [format({ width: 79 }), "width-out-of-range"],
    [format({ height: 401 }), "height-out-of-range"],
    [format({ caliper: 0.5 }), "caliper-out-of-range"],
    [format({ bleed: 7 }), "bleed-out-of-range"],
    [margins({ outer: 4 }), "margin-out-of-range"],
    [format({ gutter: 21 }), "gutter-out-of-range"],
    [format({ fontSize: 5 }), "fontSize-out-of-range"],
    [format({ leading: Number.NaN }), "leading-out-of-range"],
    [format({ fontSize: 14, leading: 12 }), "leading-too-tight"],
    [{ ...DEFAULT_LAYOUT, fonts: { body: "Comic", hebrew: "Ezra SIL" } }, "unknown-font"],
    [margins({ inner: 60, outer: 60 }), "text-too-narrow"],
    [
      format({ height: 120, margins: { top: 30, bottom: 30, inner: 19, outer: 13 } }),
      "text-too-short",
    ],
  ])("refuses what a book can't be set with (%#)", (settings, code) => {
    expect(checkLayout(settings)).toBe(code);
  });

  it("leaves room for the inner margin of a thick bound book, which grows", () => {
    // 22 mm a column with 6 mm between: 50 mm of text. 82 − 19 − 13 = 50.
    const page = { width: 82, height: 229 };
    expect(checkLayout(format({ ...page, binding: "coil" }))).toBeNull();
    expect(checkLayout(format({ ...page, binding: "perfect" }))).toBe("text-too-narrow");
  });

  it("asks for wider columns as the text grows: 6 times its size", () => {
    // 24 pt text needs columns of 50.8 mm: the 152 mm page has 54 mm, a 140 mm one 48 mm.
    const large = { fontSize: 24, leading: 28 };
    expect(checkLayout(format(large))).toBeNull();
    expect(checkLayout(format({ ...large, width: 140 }))).toBe("text-too-narrow");
  });

  it("fills in what wasn't kept from the defaults", () => {
    const kept = layoutSettings({ format: { width: 127, margins: { top: 10 } as never } });
    expect(kept.format).toMatchObject({ width: 127, height: DEFAULT_LAYOUT.format.height });
    expect(kept.format.margins).toEqual({ ...DEFAULT_LAYOUT.format.margins, top: 10 });
    expect(kept.fonts).toEqual(DEFAULT_LAYOUT.fonts);
  });
});

describe("book-designer.md §8: a quick preview fills its two pages", () => {
  it("asks for more text than two pages hold: two A4 pages of Genesis are about 16,800 characters", () => {
    const a4 = format({
      width: 210,
      height: 297,
      margins: { top: 10, bottom: 18, inner: 15, outer: 7 },
    }).format;
    expect(boostCharacters(a4)).toBeGreaterThan(16_800);
  });
  it("asks for more as the page grows and the text shrinks", () => {
    const base = boostCharacters(DEFAULT_LAYOUT.format);
    expect(boostCharacters(format({ width: 210, height: 297 }).format)).toBeGreaterThan(base);
    expect(boostCharacters(format({ fontSize: 7, leading: 8 }).format)).toBeGreaterThan(base);
    expect(boostCharacters(format({ fontSize: 12, leading: 14 }).format)).toBeLessThan(base);
  });
});

describe("book-designer.md §8: a release's settings key", () => {
  it("gives the same key to the same settings, whatever order their keys came in", () => {
    const { format, fonts } = DEFAULT_LAYOUT;
    const reordered = { fonts: { hebrew: fonts.hebrew, body: fonts.body }, format: { ...format } };
    expect(settingsKey(reordered)).toBe(settingsKey(DEFAULT_LAYOUT));
  });

  it("tells apart settings that differ in any one of them", () => {
    const keys = new Set([
      settingsKey(DEFAULT_LAYOUT),
      settingsKey(margins({ top: 17 })),
      settingsKey(format({ fontSize: 10 })),
      settingsKey(format({ numbers: "bottom-center" })),
      settingsKey(format({ color: true })),
    ]);
    expect(keys.size).toBe(5);
  });

  it("keys what's left out of the content (the Content tool), in whatever order it was ticked", () => {
    const base = settingsKey(DEFAULT_LAYOUT);
    // Nothing left out is no choice: settings made before there was one keep their key.
    expect(settingsKey({ ...DEFAULT_LAYOUT, content: { books: [], notes: { kjv: [] } } })).toBe(
      base,
    );
    const one = settingsKey({
      ...DEFAULT_LAYOUT,
      content: { books: ["Jude", "Ruth"], notes: { net: ["John", "Gen"] } },
    });
    const other = settingsKey({
      ...DEFAULT_LAYOUT,
      content: { notes: { net: ["Gen", "John", "Gen"] }, books: ["Ruth", "Jude"] },
    });
    expect(one).toBe(other);
    expect(one).not.toBe(base);
  });
});

describe("book-designer.md §6.6: where the page number and running head go", () => {
  it("takes the four places for the number and two for the head, never the same", () => {
    expect(checkLayout(format({ numbers: "bottom-center" }))).toBeNull();
    expect(checkLayout(format({ numbers: "top-center", head: "top-outer" }))).toBeNull();
    expect(checkLayout(format({ numbers: "top-center" }))).toBe("number-over-head");
    expect(checkLayout(format({ head: "top-outer" }))).toBe("number-over-head");
    expect(checkLayout(format({ numbers: "middle" as "top-outer" }))).toBe("unknown-position");
  });

  it("keeps the key when they're at their defaults", () => {
    const key = settingsKey(DEFAULT_LAYOUT);
    expect(settingsKey(format({ numbers: "top-outer", head: "top-center" }))).toBe(key);
    expect(settingsKey(format({ numbers: "bottom-outer" }))).not.toBe(key);
  });
});

describe("book-designer §6.6: print settings are not part of the settings key", () => {
  it("keys the binding, paper thickness and booklets as the defaults", () => {
    const base = settingsKey(DEFAULT_LAYOUT);
    const saddle = {
      ...DEFAULT_LAYOUT,
      format: {
        ...DEFAULT_LAYOUT.format,
        binding: "saddle" as const,
        caliper: 0.2,
        booklet: { sheets: 3, paper: "a4" as const, width: 210, height: 297 },
      },
    };
    expect(settingsKey(saddle)).toBe(base);
    // A default layout's key is what it was before: the binding and thickness are in it.
    expect(base).toContain(`"binding":"${DEFAULT_LAYOUT.format.binding}"`);
    expect(base).not.toContain("booklet");
  });

  it("widens the inside margin only for a perfect or case binding", () => {
    expect(["perfect", "case", "coil", "saddle"].map((b) => marginsWiden(b as never))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("checks the sheet a book of single leaves is printed on (the owner, 2026-12-10)", () => {
    const a5 = { width: 148, height: 210, binding: "coil" as const };
    const a4 = { paper: "a4" as const, width: 210, height: 297 };
    const check = (sheet: object) =>
      checkLayout({
        ...DEFAULT_LAYOUT,
        format: { ...DEFAULT_LAYOUT.format, ...a5, sheet: { ...a4, ...sheet } },
      });
    expect(check({})).toBeNull();
    expect(check({ at: "top-right" })).toBeNull();
    // The page's own size, and a paper it only fits on turned.
    expect(check({ paper: "a5", width: 148, height: 210 })).toBeNull();
    expect(check({ paper: "custom", width: 220, height: 150 })).toBeNull();
    expect(check({ paper: "custom", width: 147, height: 300 })).toBe("sheet-paper-too-small");
    expect(check({ paper: "a4", width: 200, height: 297 })).toBe("unknown-paper");
    expect(check({ at: "somewhere" })).toBe("unknown-sheet-place");
    // The printer compensation: either way, a fraction of a mm or a point.
    expect(check({ offsetX: -0.3528, offsetY: 1.25 })).toBeNull();
    expect(check({ offsetX: 51 })).toBe("sheet-offset-out-of-range");
    expect(placeAt("top-right")).toEqual({ x: 1, y: 0 });
    expect(placeAt("bottom-center")).toEqual({ x: 0.5, y: 1 });
    expect(placeAt()).toEqual({ x: 0.5, y: 0.5 });
    expect(leafPaper(a5, { width: 300, height: 200 })).toEqual({ width: 200, height: 300 });
    // The sheet is a print setting: it doesn't change the key, and a saddle stitch has none.
    const plain = { ...DEFAULT_LAYOUT.format, ...a5 };
    expect(settingsKey({ ...DEFAULT_LAYOUT, format: { ...plain, sheet: a4 } })).toBe(
      settingsKey({ ...DEFAULT_LAYOUT, format: plain }),
    );
    const print = { binding: "coil" as const, caliper: 0.1, sheet: a4 };
    expect(withPrint(plain, print).sheet).toEqual(a4);
    expect(withPrint(plain, { ...print, binding: "saddle" }).sheet).toBeUndefined();
  });

  it("puts print settings on a format, the booklets only for a saddle stitch", () => {
    const booklet = { sheets: 3, paper: "a4" as const, width: 210, height: 297 };
    const saddle = withPrint(DEFAULT_LAYOUT.format, { binding: "saddle", caliper: 0.2, booklet });
    expect(saddle).toMatchObject({ binding: "saddle", caliper: 0.2, booklet });
    const coil = withPrint(saddle, { binding: "coil", caliper: 0.2, booklet });
    expect(coil.booklet).toBeUndefined();
    expect(printOf(saddle)).toEqual({ binding: "saddle", caliper: 0.2, booklet });
  });
});
