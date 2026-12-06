import { checkDesign, designAssets } from "@scripturetips/designer";
import { describe, expect, it } from "vitest";
import { PAGE_LIMITS, PAGE_TEMPLATES, pictureDpi, scaleText } from "./page.ts";

const image = {
  type: "image",
  id: "a",
  box: { x: 0, y: 0, w: 1, h: 1 },
  asset: "00000000-0000-0000-0000-000000000001",
  assetPage: 1,
  fit: "fill",
  zoom: 1,
  focus: { x: 0.5, y: 0.5 },
} as const;

describe("book-designer §6.2: resolution as printed", () => {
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
      expect(checkDesign(t.design, PAGE_LIMITS)).toEqual(t.design);
      expect(designAssets(t.design)).toEqual([]);
    }
  });

  it("places documents by ID only, turned as stamp.typ prints it (designer.md §10)", () => {
    const design = (layer: object) => ({ version: 1, layers: [layer] });
    expect(checkDesign(design(image), PAGE_LIMITS)).toEqual(design(image));
    expect(checkDesign(design({ ...image, asset: "map.png" }), PAGE_LIMITS)).toBeNull();
    expect(checkDesign(design({ ...image, rotation: 90 }), PAGE_LIMITS)).toEqual(
      design({ ...image, rotation: 90 }),
    );
  });

  it("scales text sizes with the page's width", () => {
    const title = PAGE_TEMPLATES[0]?.design;
    expect(title && scaleText(title, 148, 74).layers[0]).toMatchObject({ size: 16 });
  });
});
