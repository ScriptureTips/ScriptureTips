import { describe, expect, it } from "vitest";
import {
  checkElementsDesign,
  drawnPicture,
  elementDocuments,
  PAGE_TEMPLATES,
  pictureDpi,
  scaleText,
} from "./page.ts";

const image = {
  kind: "image",
  id: "a",
  box: { x: 0, y: 0, w: 1, h: 1 },
  document: "00000000-0000-0000-0000-000000000001",
  documentPage: 1,
  fit: "fill",
  zoom: 1,
  focus: { x: 0.5, y: 0.5 },
} as const;

describe("book-designer §3.2: crop, zoom and position", () => {
  const frame = { width: 100, height: 100 };
  const wide = { width: 200, height: 100 };

  it("covers the frame, cropping what falls outside, at the part in focus", () => {
    expect(drawnPicture(frame, wide, image)).toEqual({ width: 200, height: 100, x: -50, y: 0 });
    expect(drawnPicture(frame, wide, { ...image, focus: { x: 1, y: 0 } }).x).toBe(-100);
  });

  it("shows the whole picture when fitted, and zooms from there", () => {
    const fitted = { ...image, fit: "fit" as const };
    expect(drawnPicture(frame, wide, fitted)).toEqual({ width: 100, height: 50, x: 0, y: 25 });
    expect(drawnPicture(frame, wide, { ...fitted, zoom: 2 }).width).toBe(200);
  });

  it("works out the resolution from the part kept: zooming lowers it", () => {
    const page = { width: 25.4, height: 25.4 };
    const pixels = { width: 300, height: 300 };
    expect(pictureDpi(page, pixels, image)).toBeCloseTo(300);
    expect(pictureDpi(page, pixels, { ...image, zoom: 2 })).toBeCloseTo(150);
  });
});

describe("book-designer §3.3: designed pages", () => {
  it("takes the base templates, which hold no documents", () => {
    for (const t of PAGE_TEMPLATES) {
      expect(checkElementsDesign(t.design)).toEqual(t.design);
      expect(elementDocuments(t.design)).toEqual([]);
    }
  });

  it("refuses repeated IDs and values out of bounds, and drops what it doesn't know", () => {
    expect(checkElementsDesign({ elements: [image, image] })).toBeNull();
    expect(checkElementsDesign({ elements: [{ ...image, zoom: 0.5 }] })).toBeNull();
    const title = PAGE_TEMPLATES[0]?.design.elements[0];
    expect(checkElementsDesign({ elements: [{ ...title, text: "a\0b" }] })).toBeNull();
    expect(checkElementsDesign({ elements: [{ ...image, extra: 1 }] })).toEqual({
      elements: [image],
    });
  });

  it("scales text sizes with the page's width", () => {
    const title = PAGE_TEMPLATES[0]?.design;
    expect(title && scaleText(title, 148, 74).elements[0]).toMatchObject({ size: 16 });
  });
});
