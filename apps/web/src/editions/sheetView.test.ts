import { describe, expect, it } from "vitest";
import type { Plan } from "./arrangement.ts";
import { sheetSide } from "./sheetView.ts";

// The figures the PDF worker's tests prove on the printed sheets (apps/pdf-worker build.test.ts).
const a4 = { paper: "a4", width: 210, height: 297 };
const none = { booklets: [] };

// One booklet of two sheets: 8|1, 2|7, 6|3, 4|5 (packages/book `planBook`).
const booklet: Pick<Plan, "booklets"> = {
  booklets: [
    {
      number: 1,
      textSheets: 2,
      fixed: false,
      start: 0,
      length: 8,
      textLeaves: 4,
      firstLeaf: 0,
      sheets: [
        { front: { left: 7, right: 0 }, back: { left: 1, right: 6 } },
        { front: { left: 5, right: 2 }, back: { left: 3, right: 4 } },
      ],
    },
  ],
};

describe("the page editor's Full sheet view (the owner, 2026-12-10)", () => {
  it("puts a leaf where asked, mirrored on its back", () => {
    const print = { binding: "coil" as const, sheet: { ...a4, at: "top-left" as const } };
    const page = { width: 148, height: 210 };
    expect(sheetSide(print, page, none, 0)).toEqual({
      width: 210,
      height: 297,
      back: false,
      pages: [{ index: 0, x: 0, y: 0 }],
    });
    expect(sheetSide(print, page, none, 1)).toMatchObject({
      back: true,
      pages: [{ index: 1, x: 62, y: 0 }],
    });
  });

  it("turns a leaf's sheet only when the page fits no other way, and leaves compensation out", () => {
    const side = sheetSide(
      {
        binding: "perfect",
        sheet: {
          paper: "custom",
          width: 250,
          height: 180,
          at: "bottom-right",
          offsetX: 2,
          offsetY: -1,
        },
      },
      { width: 148, height: 210 },
      none,
      0,
    );
    expect(side).toMatchObject({ width: 180, height: 250, pages: [{ x: 32, y: 40 }] });
  });

  it("shows a saddle stitch's two pages as they share the sheet, not as they face in the book", () => {
    const print = {
      binding: "saddle" as const,
      booklet: { sheets: 2, ...a4, at: "bottom-left" as const },
    };
    const a6 = { width: 105, height: 148 };
    // Page 1 is beside page 8 on the first sheet's front.
    expect(sheetSide(print, a6, booklet, 0)).toEqual({
      width: 297,
      height: 210,
      back: false,
      pages: [
        { index: 7, x: 0, y: 62 },
        { index: 0, x: 105, y: 62 },
      ],
    });
    expect(sheetSide(print, a6, booklet, 6)).toMatchObject({
      back: true,
      pages: [
        { index: 1, x: 87, y: 62 },
        { index: 6, x: 192, y: 62 },
      ],
    });
  });

  it("is nothing without a sheet paper", () => {
    expect(sheetSide({ binding: "coil" }, { width: 148, height: 210 }, none, 0)).toBeNull();
  });
});
