import { pictureDpi, scaleText, TEMPLATE_WIDTH } from "@scripturetips/book/page";
import {
  type Box,
  DESIGN_VERSION,
  type Design,
  EMPTY_DESIGN,
  type ImageLayer,
  isDesign,
  type Layer,
  newLayerId,
  type Size,
  TEXT_SIZE,
  type TextLayer,
  tidyBox,
} from "@scripturetips/designer";
import type { PageDesign } from "./arrangement.ts";

/** The page editor's rules (book-designer.md §3.2, §3.3): Bible printing's, over the designer's core. */

/** A point in mm. */
export const PT_MM = 25.4 / 72;

/** The release's page: trim size, bleed, margins and body size (packages/book `LayoutSettings`). */
export interface PageFormat {
  width: number;
  height: number;
  bleed: number;
  margins: { top: number; bottom: number; inner: number; outer: number };
  fontSize: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

export function newPicture(layers: readonly Layer[], asset: string | null): ImageLayer {
  return {
    type: "image",
    id: newLayerId(layers),
    box: { x: 0.15, y: 0.25, w: 0.7, h: 0.5 },
    asset,
    assetPage: 1,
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
  layers: readonly Layer[],
  kind: TextKind,
  words: string,
  pageWidth: number,
): TextLayer {
  const d = TEXT_DEFAULTS[kind];
  const size = clamp(
    Math.round(((d.size * pageWidth) / TEMPLATE_WIDTH) * 2) / 2,
    TEXT_SIZE.min,
    TEXT_SIZE.max,
  );
  return {
    type: "text",
    id: newLayerId(layers),
    box: d.box,
    text: words,
    size,
    align: "center",
    bold: d.bold,
    italic: d.italic,
    color: "#000000",
  };
}

/** A saved page or a template, made for a page `from` mm wide, as a copy for one `to` mm wide. */
export const copyForPage = (design: Design, from: number, to: number): Design =>
  scaleText(structuredClone(design), from, to);

/**
 * A page's design as layers, laid out as stamp.typ prints a single document: at the bleed it
 * covers the page; in the margins it fills the room they leave (the inside margin on the left of a
 * right-hand page), less 3 lines for a caption, which is centered with its last baseline at their foot.
 */
export function asLayers(
  design: PageDesign | undefined,
  format: PageFormat,
  /** The inside margin as printed (a perfect binding's is widened). */
  inner: number,
  rightHand: boolean,
): Design {
  if (!design) return EMPTY_DESIGN;
  if (isDesign(design)) return design;
  // With no document the page prints blank, its caption too.
  if (design.document === null) return EMPTY_DESIGN;
  const { width, height, margins, fontSize } = format;
  const left = rightHand ? inner : margins.outer;
  const room = design.caption ? 3 * fontSize * PT_MM : 0;
  const x = left / width;
  const w = (width - inner - margins.outer) / width;
  const layers: Layer[] = [];
  layers.push({
    type: "image",
    id: "l1",
    box:
      design.area === "bleed"
        ? { x: 0, y: 0, w: 1, h: 1 }
        : tidyBox({
            x,
            y: margins.top / height,
            w,
            h: (height - margins.top - margins.bottom - room) / height,
          }),
    asset: design.document,
    assetPage: design.documentPage,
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
    layers.push({
      type: "text",
      id: "l2",
      box: tidyBox({ x, y: top / height, w, h: (1.2 * lines * em) / height }),
      text: design.caption,
      size,
      align: "center",
      bold: false,
      italic: false,
      color: "#000000",
    });
  }
  return { version: DESIGN_VERSION, layers };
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
export function imageDpi(page: Size, bleed: number, pixels: Size, e: ImageLayer): number {
  const frame = printedFrame(e.box, page, bleed);
  return Math.floor(pictureDpi(frame, pixels, { ...e, box: { x: 0, y: 0, w: 1, h: 1 } }) + 1e-6);
}
