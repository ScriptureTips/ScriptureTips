import {
  BOX_LIMITS,
  type Box,
  type ElementsDesign,
  type ImageElement,
  type PageElement,
  pictureDpi,
  type Size,
  scaleText,
  TEMPLATE_WIDTH,
  TEXT_SIZE,
  type TextElement,
} from "@scripturetips/book/page";
import { isElementsDesign, type PageDesign } from "./arrangement.ts";

/** The page editor's rules (book-designer.md §3.2, §3.3): pure, over `@scripturetips/book/page`. */

/** A point in mm. */
export const PT_MM = 25.4 / 72;

/** A box this near a page edge (a fraction of the page) is put on it when dragged. */
const SNAP = 0.015;

/** The release's page: trim size, bleed, margins and body size (packages/book `LayoutSettings`). */
export interface PageFormat {
  width: number;
  height: number;
  bleed: number;
  margins: { top: number; bottom: number; inner: number; outer: number };
  fontSize: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
const round = (v: number) => Math.round(v * 100_000) / 100_000;

/**
 * A box within the limits, rounded, with at least the smallest size of it left on the page. One
 * ending within a hair of the far edge ends on it exactly, so it's carried to the bleed.
 */
export function tidyBox(box: Box): Box {
  const { position, size } = BOX_LIMITS;
  const w = clamp(round(box.w), size.min, size.max);
  const h = clamp(round(box.h), size.min, size.max);
  const x = clamp(round(box.x), Math.max(position.min, size.min - w), 1 - size.min);
  const y = clamp(round(box.y), Math.max(position.min, size.min - h), 1 - size.min);
  return {
    x,
    y,
    w: Math.abs(x + w - 1) < 0.0005 ? 1 - x : w,
    h: Math.abs(y + h - 1) < 0.0005 ? 1 - y : h,
  };
}

const near = (v: number, to: number) => Math.abs(v - to) <= SNAP;

/** A box dragged by a share of the page, snapping to the page's edges. */
export function moveBox(box: Box, dx: number, dy: number): Box {
  const slide = (at: number, length: number) =>
    near(at, 0) ? 0 : near(at + length, 1) ? 1 - length : at;
  return tidyBox({ ...box, x: slide(box.x + dx, box.w), y: slide(box.y + dy, box.h) });
}

export const CORNERS = ["nw", "ne", "sw", "se"] as const;
export type Corner = (typeof CORNERS)[number];

/** A box resized by one corner, the opposite one staying, snapping to the page's edges. */
export function resizeBox(box: Box, corner: Corner, dx: number, dy: number): Box {
  const { min, max } = BOX_LIMITS.size;
  const edge = (at: number) => (near(at, 0) ? 0 : near(at, 1) ? 1 : at);
  let left = box.x;
  let top = box.y;
  let right = box.x + box.w;
  let bottom = box.y + box.h;
  if (corner.endsWith("w")) left = clamp(edge(left + dx), right - max, right - min);
  else right = clamp(edge(right + dx), left + min, left + max);
  if (corner.startsWith("n")) top = clamp(edge(top + dy), bottom - max, bottom - min);
  else bottom = clamp(edge(bottom + dy), top + min, top + max);
  return tidyBox({ x: left, y: top, w: right - left, h: bottom - top });
}

/** An element ID no other on the page has. */
export function newElementId(elements: readonly PageElement[]): string {
  const taken = new Set(elements.map((e) => e.id));
  for (let n = 1; ; n++) if (!taken.has(`e${n}`)) return `e${n}`;
}

export function newPicture(
  elements: readonly PageElement[],
  document: string | null,
): ImageElement {
  return {
    kind: "image",
    id: newElementId(elements),
    box: { x: 0.15, y: 0.25, w: 0.7, h: 0.5 },
    document,
    documentPage: 1,
    fit: "fit",
    zoom: 1,
    focus: { x: 0.5, y: 0.5 },
  };
}

export const TEXT_KINDS = ["heading", "subheading", "caption"] as const;
export type TextKind = (typeof TEXT_KINDS)[number];

/** Where each kind of text starts, and its size on a page `TEMPLATE_WIDTH` wide. */
const TEXT_DEFAULTS: Record<TextKind, { box: Box; size: number; bold: boolean; italic: boolean }> =
  {
    heading: { box: { x: 0.1, y: 0.08, w: 0.8, h: 0.1 }, size: 28, bold: true, italic: false },
    subheading: { box: { x: 0.1, y: 0.2, w: 0.8, h: 0.08 }, size: 16, bold: false, italic: true },
    caption: { box: { x: 0.1, y: 0.88, w: 0.8, h: 0.06 }, size: 10, bold: false, italic: false },
  };

export function newText(
  elements: readonly PageElement[],
  kind: TextKind,
  words: string,
  pageWidth: number,
): TextElement {
  const d = TEXT_DEFAULTS[kind];
  const size = clamp(
    Math.round(((d.size * pageWidth) / TEMPLATE_WIDTH) * 2) / 2,
    TEXT_SIZE.min,
    TEXT_SIZE.max,
  );
  return {
    kind: "text",
    id: newElementId(elements),
    box: d.box,
    text: words,
    size,
    align: "center",
    bold: d.bold,
    italic: d.italic,
    color: "#000000",
  };
}

export const withElement = (design: ElementsDesign, element: PageElement): ElementsDesign => ({
  elements: design.elements.some((e) => e.id === element.id)
    ? design.elements.map((e) => (e.id === element.id ? element : e))
    : [...design.elements, element],
});

export const withoutElement = (design: ElementsDesign, id: string): ElementsDesign => ({
  elements: design.elements.filter((e) => e.id !== id),
});

/** An element moved one step forward (`1`, drawn later) or backward (`-1`). */
export function reordered(design: ElementsDesign, id: string, by: 1 | -1): ElementsDesign {
  const from = design.elements.findIndex((e) => e.id === id);
  const to = from + by;
  const moved = design.elements[from];
  const other = design.elements[to];
  if (!moved || !other) return design;
  const elements = [...design.elements];
  elements[from] = other;
  elements[to] = moved;
  return { elements };
}

export const sameDesign = (a: ElementsDesign, b: ElementsDesign): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** A saved page or a template, made for a page `from` mm wide, as a copy for one `to` mm wide. */
export const copyForPage = (design: ElementsDesign, from: number, to: number): ElementsDesign =>
  scaleText(structuredClone(design), from, to);

/**
 * A page's design as elements, laid out as stamp.typ prints a single document: at the bleed it
 * covers the page; in the margins it fills the room they leave (the inside margin on the left of a
 * right-hand page), less 3 lines for a caption, which is centered with its last baseline at their foot.
 */
export function asElements(
  design: PageDesign | undefined,
  format: PageFormat,
  /** The inside margin as printed (a perfect binding's is widened). */
  inner: number,
  rightHand: boolean,
): ElementsDesign {
  if (!design) return { elements: [] };
  if (isElementsDesign(design)) return design;
  // With no document the page prints blank, its caption too.
  if (design.document === null) return { elements: [] };
  const { width, height, margins, fontSize } = format;
  const left = rightHand ? inner : margins.outer;
  const room = design.caption ? 3 * fontSize * PT_MM : 0;
  const x = left / width;
  const w = (width - inner - margins.outer) / width;
  const elements: PageElement[] = [];
  elements.push({
    kind: "image",
    id: "e1",
    box:
      design.area === "bleed"
        ? { x: 0, y: 0, w: 1, h: 1 }
        : tidyBox({
            x,
            y: margins.top / height,
            w,
            h: (height - margins.top - margins.bottom - room) / height,
          }),
    document: design.document,
    documentPage: design.documentPage,
    fit: design.fit,
    zoom: 1,
    focus: { x: 0.5, y: 0.5 },
  });
  if (design.caption) {
    const size = clamp(fontSize, TEXT_SIZE.min, TEXT_SIZE.max);
    const em = size * PT_MM;
    // The last baseline stays at the margins' foot. A text box starts at its top, so the lines are
    // guessed, at half an em a character.
    const across = Math.max(1, Math.floor((width - inner - margins.outer) / (em / 2)));
    const lines = design.caption
      .split("\n")
      .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / across)), 0);
    const top = height - margins.bottom - (0.9 + 1.2 * (lines - 1)) * em;
    elements.push({
      kind: "text",
      id: "e2",
      box: tidyBox({ x, y: top / height, w, h: (1.2 * lines * em) / height }),
      text: design.caption,
      size,
      align: "center",
      bold: false,
      italic: false,
      color: "#000000",
    });
  }
  return { elements };
}

/**
 * The frame a picture is printed in, in mm from the trimmed page's top left: its box, carried out
 * to the bleed edge on each side the box reaches the page's edge (as stamp.typ does).
 */
export function printedFrame(
  box: Box,
  page: Size,
  bleed: number,
): { x: number; y: number; width: number; height: number } {
  const hair = 1e-9;
  let x0 = box.x * page.width;
  let y0 = box.y * page.height;
  let x1 = x0 + box.w * page.width;
  let y1 = y0 + box.h * page.height;
  if (box.x <= hair) x0 = Math.min(x0, -bleed);
  if (box.y <= hair) y0 = Math.min(y0, -bleed);
  if (box.x + box.w >= 1 - hair) x1 = Math.max(x1, page.width + bleed);
  if (box.y + box.h >= 1 - hair) y1 = Math.max(y1, page.height + bleed);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The resolution a picture prints at, its frame's bleed counted, rounded down to a whole dpi. */
export function elementDpi(page: Size, bleed: number, pixels: Size, e: ImageElement): number {
  const frame = printedFrame(e.box, page, bleed);
  return Math.floor(pictureDpi(frame, pixels, { ...e, box: { x: 0, y: 0, w: 1, h: 1 } }) + 1e-6);
}
