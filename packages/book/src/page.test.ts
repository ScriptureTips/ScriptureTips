import { checkDesign, designAssets } from "@scripturetips/designer";
import { describe, expect, it } from "vitest";
import {
  PAGE_LIMITS,
  PAGE_TEMPLATES,
  pictureDpi,
  scaleText,
  spreadClash,
  spreadFaces,
  spreadWidth,
  takenPages,
  toPage,
  toSpread,
} from "./page.ts";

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

  it("scales border thicknesses with the page's width, in quarter points, within their range", () => {
    const border = {
      type: "border",
      id: "f",
      box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
      style: "line",
      color: "#000000",
      weight: 1.5,
      background: null,
      opacity: 1,
    } as const;
    const scaled = (weight: number, to: number) =>
      scaleText({ version: 1, layers: [{ ...border, weight }] }, 148, to).layers[0];
    expect(scaled(1.5, 210)).toMatchObject({ weight: 2.25 });
    expect(scaled(0.25, 74)).toMatchObject({ weight: 0.25 });
    expect(scaled(10, 297)).toMatchObject({ weight: 12 });
  });
});

describe("designer §5.1: spreads", () => {
  // The book's pages from the first (a right-hand one): a text leaf, then an insert's four pages.
  const text = { kind: "text" } as const;
  const pic = (page: number, insert = "p") => ({ kind: "picture", insert, page }) as const;
  const pages = [text, text, pic(0), pic(1), pic(2), pic(3), text];

  it("faces from a left-hand page to the insert's next page, never the other way", () => {
    expect(spreadFaces(pages, "p", 1)).toBe(true);
    expect(spreadFaces(pages, "p", 0)).toBe(false);
    expect(spreadFaces(pages, "p", 2)).toBe(false);
    // The insert's last page has no page of its own after it.
    expect(spreadFaces([text, text, pic(0), pic(1), text, text], "p", 1)).toBe(false);
    // A saddle stitch's partner leaf, away from its insert's own pages: not facing.
    expect(spreadFaces([text, text, pic(0), pic(1), text, text, pic(2), pic(3)], "p", 1)).toBe(
      false,
    );
  });

  it("takes the page after a spread, which can hold no design of its own", () => {
    const d = { version: 1, layers: [] };
    const inserts = [{ id: "p", designs: { "1": d }, spreads: [1] }];
    expect(takenPages(inserts).get("p")).toEqual(new Set([2]));
    expect(spreadClash(inserts)).toBe(false);
    expect(spreadClash([{ id: "p", designs: { "1": d, "2": d }, spreads: [1] }])).toBe(true);
    expect(spreadClash([{ id: "p", designs: { "1": d, "2": d } }])).toBe(false);
  });

  it("puts a page's design on a spread's left-hand page, and back, leaving out the right-hand page", () => {
    const width = 148;
    const bleed = 3;
    expect(spreadWidth(width, bleed)).toBe(302);
    const page = { version: 1, layers: [{ ...image, box: { x: 0.1, y: 0.2, w: 0.5, h: 0.3 } }] };
    const spread = toSpread(page as never, width, bleed);
    expect(spread.layers[0]?.box.x).toBeCloseTo((0.1 * 148) / 302);
    expect(spread.layers[0]?.box.w).toBeCloseTo((0.5 * 148) / 302);
    const back = toPage(spread, width, bleed);
    expect(back.layers[0]?.box.x).toBeCloseTo(0.1);
    expect(back.layers[0]?.box.w).toBeCloseTo(0.5);
    // On the right-hand page, or only on the fold: left out.
    const right = { ...image, id: "r", box: { x: 0.6, y: 0, w: 0.3, h: 1 } };
    const fold = { ...image, id: "f", box: { x: 148 / 302, y: 0, w: 6 / 302, h: 1 } };
    expect(toPage({ version: 1, layers: [right, fold] } as never, width, bleed).layers).toEqual([]);
  });
});
