/**
 * A designed page (book-designer.md §3.2, §3.3): pictures and text elements placed freely on the
 * trimmed page. Pure and without imports, so the browser takes it too
 * (`@scripturetips/book/page`).
 *
 * **Geometry** is in fractions of the trimmed page: `x` and `w` of its width, `y` and `h` of its
 * height, from the top left. So one design fits any paper size, and the print PDF (with bleed) and
 * the reading PDF (without) agree. A picture whose box reaches an edge of the page (`x` ≤ 0,
 * `x + w` ≥ 1, and so on) is carried out to the bleed edge on that side when printed.
 *
 * **Pictures:** the box is the frame, and moving it positions the picture. `fit` "fill" covers the
 * frame and "fit" shows the whole picture inside it; `zoom` enlarges it from there; `focus` says
 * which part shows (0 the left or top, 1 the right or bottom). What falls outside the frame is
 * cropped off. The document's file is never changed.
 *
 * **Text** wraps within its box's width; its height is the editor's, and nothing is clipped.
 * The order of `elements` is back to front. Text is data, never Typst source.
 */

export const MAX_ELEMENTS = 30;
export const ELEMENT_TEXT_MAX = 2000;
export const ZOOM_LIMITS = { min: 1, max: 10 } as const;
/** Text sizes, in points. */
export const TEXT_SIZE = { min: 4, max: 200 } as const;
/** A box's place and size, as fractions of the page: a little past the edges is allowed. */
export const BOX_LIMITS = {
  position: { min: -0.5, max: 1.5 },
  size: { min: 0.01, max: 2 },
} as const;
export const TEXT_ALIGNS = ["left", "center", "right", "justify"] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];
export const IMAGE_FITS = ["fill", "fit"] as const;
export type ImageFit = (typeof IMAGE_FITS)[number];

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface ImageElement {
  readonly kind: "image";
  /** Unique on its page. */
  readonly id: string;
  readonly box: Box;
  /** The document's ID; null for an empty frame (a template's), which prints nothing. */
  readonly document: string | null;
  /** The PDF's page used, from 1 (an image has one). */
  readonly documentPage: number;
  readonly fit: ImageFit;
  readonly zoom: number;
  readonly focus: { readonly x: number; readonly y: number };
}

export interface TextElement {
  readonly kind: "text";
  readonly id: string;
  readonly box: Box;
  /** Line breaks are kept. */
  readonly text: string;
  /** In points. */
  readonly size: number;
  readonly align: TextAlign;
  readonly bold: boolean;
  readonly italic: boolean;
  /** A hex color: "#" and six digits. */
  readonly color: string;
}

export type PageElement = ImageElement | TextElement;

export interface ElementsDesign {
  readonly elements: readonly PageElement[];
}

/** The documents a page's elements place, each once. */
export function elementDocuments(design: ElementsDesign): string[] {
  const ids = new Set<string>();
  for (const e of design.elements) if (e.kind === "image" && e.document) ids.add(e.document);
  return [...ids];
}

const obj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const within = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const oneOf = <T>(v: unknown, all: readonly T[]): v is T => (all as readonly unknown[]).includes(v);

function checkBox(v: unknown): Box | null {
  if (!obj(v)) return null;
  const { x, y, w, h } = v;
  const { position, size } = BOX_LIMITS;
  if (!within(x, position.min, position.max) || !within(y, position.min, position.max)) return null;
  if (!within(w, size.min, size.max) || !within(h, size.min, size.max)) return null;
  return { x, y, w, h };
}

function checkElement(v: unknown): PageElement | null {
  if (!obj(v)) return null;
  const id = v["id"];
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) return null;
  const box = checkBox(v["box"]);
  if (!box) return null;
  if (v["kind"] === "image") {
    const { document, documentPage, fit, zoom, focus } = v;
    if (document !== null && !(typeof document === "string" && /^[0-9a-f-]{36}$/.test(document)))
      return null;
    if (!Number.isInteger(documentPage) || !within(documentPage, 1, 10000)) return null;
    if (!oneOf(fit, IMAGE_FITS) || !within(zoom, ZOOM_LIMITS.min, ZOOM_LIMITS.max)) return null;
    if (!obj(focus) || !within(focus["x"], 0, 1) || !within(focus["y"], 0, 1)) return null;
    return {
      kind: "image",
      id,
      box,
      document,
      documentPage,
      fit,
      zoom,
      focus: { x: focus["x"], y: focus["y"] },
    };
  }
  if (v["kind"] === "text") {
    const { text, size, align, bold, italic, color } = v;
    // PostgreSQL can't store a NUL character.
    if (typeof text !== "string" || text.length > ELEMENT_TEXT_MAX || text.includes("\0"))
      return null;
    if (!within(size, TEXT_SIZE.min, TEXT_SIZE.max) || !oneOf(align, TEXT_ALIGNS)) return null;
    if (typeof bold !== "boolean" || typeof italic !== "boolean") return null;
    if (typeof color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(color)) return null;
    return { kind: "text", id, box, text, size, align, bold, italic, color };
  }
  return null;
}

/**
 * A design of elements as the API takes it: at most `MAX_ELEMENTS`, their IDs unique, each
 * within the limits; anything else it carries is left behind. Null when something is wrong.
 */
export function checkElementsDesign(value: unknown): ElementsDesign | null {
  if (!obj(value) || !Array.isArray(value["elements"])) return null;
  if (value["elements"].length > MAX_ELEMENTS) return null;
  const ids = new Set<string>();
  const elements: PageElement[] = [];
  for (const raw of value["elements"]) {
    const e = checkElement(raw);
    if (!e || ids.has(e.id)) return null;
    ids.add(e.id);
    elements.push(e);
  }
  return { elements };
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/**
 * Where a picture is drawn within its frame, in the frame's units: its size, and its top left
 * from the frame's (negative where it's cropped). `source` is any size with the picture's shape.
 * stamp.typ works the same way.
 */
export function drawnPicture(
  frame: Size,
  source: Size,
  e: Pick<ImageElement, "fit" | "zoom" | "focus">,
): Size & { x: number; y: number } {
  const across = frame.width / source.width;
  const down = frame.height / source.height;
  const scale = (e.fit === "fill" ? Math.max(across, down) : Math.min(across, down)) * e.zoom;
  const width = source.width * scale;
  const height = source.height * scale;
  return {
    width,
    height,
    x: (frame.width - width) * e.focus.x,
    y: (frame.height - height) * e.focus.y,
  };
}

/** An image's resolution as printed (§6.2): its pixels over the inches it's drawn across. */
export function pictureDpi(
  page: Size,
  pixels: Size,
  e: Pick<ImageElement, "box" | "fit" | "zoom" | "focus">,
): number {
  const frame = { width: e.box.w * page.width, height: e.box.h * page.height };
  return pixels.width / (drawnPicture(frame, pixels, e).width / 25.4);
}

/** The design moved to a page `to` mm wide from one `from` mm wide: text sizes follow. */
export function scaleText(design: ElementsDesign, from: number, to: number): ElementsDesign {
  const by = to / from;
  return {
    elements: design.elements.map((e) =>
      e.kind === "text"
        ? {
            ...e,
            size: Math.min(Math.max(Math.round(e.size * by * 2) / 2, TEXT_SIZE.min), TEXT_SIZE.max),
          }
        : e,
    ),
  };
}

/** The page width, in mm, the base templates' text sizes are for (A5). */
export const TEMPLATE_WIDTH = 148;

const text = (
  id: string,
  box: Box,
  words: string,
  size: number,
  more: Partial<TextElement> = {},
): TextElement => ({
  kind: "text",
  id,
  box,
  text: words,
  size,
  align: "center",
  bold: false,
  italic: false,
  color: "#000000",
  ...more,
});

const frame = (id: string, box: Box): ImageElement => ({
  kind: "image",
  id,
  box,
  document: null,
  documentPage: 1,
  fit: "fill",
  zoom: 1,
  focus: { x: 0.5, y: 0.5 },
});

/**
 * ScriptureTips' base templates (§3.3): starting pages with empty picture frames and sample text,
 * for a page `TEMPLATE_WIDTH` wide (`scaleText` fits them to another). The app names them.
 */
export const PAGE_TEMPLATES: readonly { readonly id: string; readonly design: ElementsDesign }[] = [
  {
    id: "title",
    design: {
      elements: [
        text("heading", { x: 0.1, y: 0.35, w: 0.8, h: 0.12 }, "Heading", 32, { bold: true }),
        text("subheading", { x: 0.1, y: 0.5, w: 0.8, h: 0.08 }, "Subheading", 16, { italic: true }),
      ],
    },
  },
  {
    id: "picture-caption",
    design: {
      elements: [
        text("heading", { x: 0.1, y: 0.07, w: 0.8, h: 0.08 }, "Heading", 22, { bold: true }),
        frame("picture", { x: 0.1, y: 0.18, w: 0.8, h: 0.66 }),
        text("caption", { x: 0.1, y: 0.86, w: 0.8, h: 0.06 }, "Caption", 10),
      ],
    },
  },
  {
    id: "full-picture",
    design: {
      elements: [
        frame("picture", { x: 0, y: 0, w: 1, h: 1 }),
        text("caption", { x: 0.1, y: 0.92, w: 0.8, h: 0.05 }, "Caption", 10, { color: "#ffffff" }),
      ],
    },
  },
  {
    id: "two-pictures",
    design: {
      elements: [
        frame("first", { x: 0.1, y: 0.07, w: 0.8, h: 0.38 }),
        text("first-caption", { x: 0.1, y: 0.46, w: 0.8, h: 0.04 }, "Caption", 10),
        frame("second", { x: 0.1, y: 0.52, w: 0.8, h: 0.38 }),
        text("second-caption", { x: 0.1, y: 0.91, w: 0.8, h: 0.04 }, "Caption", 10),
      ],
    },
  },
];
