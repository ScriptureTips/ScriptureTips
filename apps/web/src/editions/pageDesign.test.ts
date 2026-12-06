import { PAGE_LIMITS, PAGE_TEMPLATES, TEMPLATE_WIDTH } from "@scripturetips/book/page";
import { checkDesign, EMPTY_DESIGN, withLayer } from "@scripturetips/designer";
import { describe, expect, it } from "vitest";
import {
  asLayers,
  copyForPage,
  imageDpi,
  newPicture,
  newText,
  PT_MM,
  printedFrame,
} from "./pageDesign.ts";

const format = {
  width: 148,
  height: 210,
  bleed: 3,
  margins: { top: 15, bottom: 20, inner: 18, outer: 12 },
  fontSize: 10,
};
const single = {
  document: "00000000-0000-0000-0000-000000000001",
  documentPage: 2,
  fit: "fill",
  area: "margins",
  caption: "",
} as const;

describe("book-designer §6.6: a single-document page opens as layers", () => {
  it("fills the margins, the inside one on the left of a right-hand page", () => {
    const [right] = asLayers(single, format, 18, true).layers;
    const [left] = asLayers(single, format, 18, false).layers;
    expect(right?.box.x).toBeCloseTo(18 / 148, 4);
    expect(left?.box.x).toBeCloseTo(12 / 148, 4);
    expect(right?.box.w).toBeCloseTo(118 / 148, 4);
    expect(right).toMatchObject({ type: "image", assetPage: 2, fit: "fill", zoom: 1 });
  });

  it("covers the page at the bleed, and puts the caption at the foot of the margins", () => {
    const design = asLayers({ ...single, area: "bleed", caption: "Map" }, format, 18, true);
    expect(design.layers[0]?.box).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(design.layers[1]).toMatchObject({ type: "text", text: "Map", size: 10 });
    // Its baseline, 0.9 of its size below its top, at the margins' foot.
    const top = (design.layers[1]?.box.y ?? 0) * 210;
    expect(top + 0.9 * 10 * PT_MM).toBeCloseTo(210 - 20, 2);
    expect(checkDesign(design, PAGE_LIMITS)).toEqual(design);
  });

  it("leaves layers as they are, and has none for a page without a design", () => {
    const design = { version: 1, layers: [newPicture([], null)] } as const;
    expect(asLayers(design, format, 18, true)).toBe(design);
    expect(asLayers(undefined, format, 18, true)).toEqual(EMPTY_DESIGN);
    // No document: the page printed blank, its caption too.
    const none = { ...single, document: null, caption: "Map" };
    expect(asLayers(none, format, 18, true)).toEqual(EMPTY_DESIGN);
  });
});

describe("book-designer §3.3: layers are added", () => {
  it("gives each new layer an ID of its own, within what the API takes", () => {
    const one = withLayer(EMPTY_DESIGN, newPicture([], null));
    const two = withLayer(one, newText(one.layers, "heading", "Heading", TEMPLATE_WIDTH));
    expect(two.layers.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(checkDesign(two, PAGE_LIMITS)).toEqual(two);
  });

  it("scales a template's text to the page it's copied to", () => {
    const template = PAGE_TEMPLATES[0];
    if (!template) throw new Error("no templates");
    const copy = copyForPage(template.design, TEMPLATE_WIDTH, TEMPLATE_WIDTH * 2);
    expect(copy.layers[0]).toMatchObject({ size: 64 });
    expect(copy.layers[0]?.box).not.toBe(template.design.layers[0]?.box);
  });
});

describe("book-designer §6.2: resolution as printed", () => {
  const page = { width: 25.4, height: 25.4 };

  it("counts the bleed a picture at the edge is carried into", () => {
    expect(printedFrame({ x: 0, y: 0, w: 1, h: 1 }, page, 3)).toEqual({
      x: -3,
      y: -3,
      width: 31.4,
      height: 31.4,
    });
    const picture = { ...newPicture([], null), box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } };
    expect(imageDpi(page, 3, { width: 300, height: 300 }, picture)).toBe(600);
  });
});
