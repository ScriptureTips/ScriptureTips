import { checkElementsDesign, PAGE_TEMPLATES, TEMPLATE_WIDTH } from "@scripturetips/book/page";
import { describe, expect, it } from "vitest";
import {
  asElements,
  copyForPage,
  elementDpi,
  moveBox,
  newPicture,
  newText,
  PT_MM,
  printedFrame,
  reordered,
  resizeBox,
  tidyBox,
  withElement,
  withoutElement,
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
const empty = { elements: [] };

describe("book-designer §6.6: a single-document page opens as elements", () => {
  it("fills the margins, the inside one on the left of a right-hand page", () => {
    const [right] = asElements(single, format, 18, true).elements;
    const [left] = asElements(single, format, 18, false).elements;
    expect(right?.box.x).toBeCloseTo(18 / 148, 4);
    expect(left?.box.x).toBeCloseTo(12 / 148, 4);
    expect(right?.box.w).toBeCloseTo(118 / 148, 4);
    expect(right).toMatchObject({ kind: "image", documentPage: 2, fit: "fill", zoom: 1 });
  });

  it("covers the page at the bleed, and puts the caption at the foot of the margins", () => {
    const design = asElements({ ...single, area: "bleed", caption: "Map" }, format, 18, true);
    expect(design.elements[0]?.box).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(design.elements[1]).toMatchObject({ kind: "text", text: "Map", size: 10 });
    // Its baseline, 0.9 of its size below its top, at the margins' foot.
    const top = (design.elements[1]?.box.y ?? 0) * 210;
    expect(top + 0.9 * 10 * PT_MM).toBeCloseTo(210 - 20, 2);
    expect(checkElementsDesign(design)).toEqual(design);
  });

  it("leaves elements as they are, and has none for a page without a design", () => {
    const design = { elements: [newPicture([], null)] };
    expect(asElements(design, format, 18, true)).toBe(design);
    expect(asElements(undefined, format, 18, true)).toEqual(empty);
    // No document: the page printed blank, its caption too.
    const none = { ...single, document: null, caption: "Map" };
    expect(asElements(none, format, 18, true)).toEqual(empty);
  });
});

describe("book-designer §3.3: elements are added, moved, resized, ordered and deleted", () => {
  it("gives each new element an ID of its own, within what the API takes", () => {
    const one = withElement(empty, newPicture([], null));
    const two = withElement(one, newText(one.elements, "heading", "Heading", TEMPLATE_WIDTH));
    expect(two.elements.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(checkElementsDesign(two)).toEqual(two);
    expect(reordered(two, "e1", 1).elements.map((e) => e.id)).toEqual(["e2", "e1"]);
    expect(reordered(two, "e1", -1)).toBe(two);
    expect(withoutElement(two, "e1").elements.map((e) => e.id)).toEqual(["e2"]);
  });

  it("snaps to the page's edges, and keeps a box within reach", () => {
    const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };
    expect(moveBox(box, -0.095, 0).x).toBe(0);
    const far = moveBox(box, 0.595, 0);
    expect(far.x + far.w).toBe(1);
    expect(moveBox(box, 5, 5)).toMatchObject({ x: 0.99, y: 0.99 });
    expect(resizeBox(box, "se", -1, -1)).toEqual({ x: 0.1, y: 0.1, w: 0.01, h: 0.01 });
    expect(resizeBox(box, "nw", -0.09, -0.09)).toEqual({ x: 0, y: 0, w: 0.4, h: 0.4 });
    expect(tidyBox({ x: -3, y: 0, w: 9, h: 1 })).toMatchObject({ x: -0.5, w: 2 });
  });

  it("scales a template's text to the page it's copied to", () => {
    const template = PAGE_TEMPLATES[0];
    if (!template) throw new Error("no templates");
    const copy = copyForPage(template.design, TEMPLATE_WIDTH, TEMPLATE_WIDTH * 2);
    expect(copy.elements[0]).toMatchObject({ size: 64 });
    expect(copy.elements[0]?.box).not.toBe(template.design.elements[0]?.box);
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
    expect(elementDpi(page, 3, { width: 300, height: 300 }, picture)).toBe(600);
  });
});
