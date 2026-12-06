/**
 * Bible printing's picture pages (book-designer.md §3.2, §3.3): what they take of the designer's
 * format (`@scripturetips/designer`, docs/designer.md), their resolution as printed, and the base
 * templates. The designer's core has no imports, so the browser takes this too
 * (`@scripturetips/book/page`).
 *
 * A picture page's canvas is the trimmed page; an image whose box reaches an edge of the page
 * (`x` ≤ 0, `x + w` ≥ 1, and so on) is carried out to the bleed edge on that side when printed.
 * Its assets are documents, by ID.
 */
import {
  type Box,
  DEFAULT_LIMITS,
  DESIGN_VERSION,
  type Design,
  type DesignLimits,
  drawnPicture,
  type ImageLayer,
  type Size,
  TEXT_SIZE,
  type TextLayer,
} from "@scripturetips/designer";

/**
 * What a picture page takes: 30 layers, 2,000 characters of text, documents by ID, and a turn
 * (stamp.typ draws it, designer.md §10).
 */
export const PAGE_LIMITS: DesignLimits = {
  ...DEFAULT_LIMITS,
  maxLayers: 30,
  maxText: 2000,
  properties: ["rotation"],
  asset: /^[0-9a-f-]{36}$/,
};

/** An image's resolution as printed (§6.2): its pixels over the inches it's drawn across. */
export function pictureDpi(
  page: Size,
  pixels: Size,
  image: Pick<ImageLayer, "box" | "fit" | "zoom" | "focus">,
): number {
  const frame = { width: image.box.w * page.width, height: image.box.h * page.height };
  return pixels.width / (drawnPicture(frame, pixels, image).width / 25.4);
}

/** The design moved to a page `to` mm wide from one `from` mm wide: text sizes follow. */
export function scaleText(design: Design, from: number, to: number): Design {
  const by = to / from;
  return {
    version: DESIGN_VERSION,
    layers: design.layers.map((e) =>
      e.type === "text"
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
  more: Partial<TextLayer> = {},
): TextLayer => ({
  type: "text",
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

const frame = (id: string, box: Box): ImageLayer => ({
  type: "image",
  id,
  box,
  asset: null,
  assetPage: 1,
  fit: "fill",
  zoom: 1,
  focus: { x: 0.5, y: 0.5 },
});

/**
 * ScriptureTips' base templates (§3.3): starting pages with empty picture frames and sample text,
 * for a page `TEMPLATE_WIDTH` wide (`scaleText` fits them to another). The app names them.
 */
export const PAGE_TEMPLATES: readonly { readonly id: string; readonly design: Design }[] = [
  {
    id: "title",
    design: {
      version: DESIGN_VERSION,
      layers: [
        text("heading", { x: 0.1, y: 0.35, w: 0.8, h: 0.12 }, "Heading", 32, { bold: true }),
        text("subheading", { x: 0.1, y: 0.5, w: 0.8, h: 0.08 }, "Subheading", 16, { italic: true }),
      ],
    },
  },
  {
    id: "picture-caption",
    design: {
      version: DESIGN_VERSION,
      layers: [
        text("heading", { x: 0.1, y: 0.07, w: 0.8, h: 0.08 }, "Heading", 22, { bold: true }),
        frame("picture", { x: 0.1, y: 0.18, w: 0.8, h: 0.66 }),
        text("caption", { x: 0.1, y: 0.86, w: 0.8, h: 0.06 }, "Caption", 10),
      ],
    },
  },
  {
    id: "full-picture",
    design: {
      version: DESIGN_VERSION,
      layers: [
        frame("picture", { x: 0, y: 0, w: 1, h: 1 }),
        text("caption", { x: 0.1, y: 0.92, w: 0.8, h: 0.05 }, "Caption", 10, { color: "#ffffff" }),
      ],
    },
  },
  {
    id: "two-pictures",
    design: {
      version: DESIGN_VERSION,
      layers: [
        frame("first", { x: 0.1, y: 0.07, w: 0.8, h: 0.38 }),
        text("first-caption", { x: 0.1, y: 0.46, w: 0.8, h: 0.04 }, "Caption", 10),
        frame("second", { x: 0.1, y: 0.52, w: 0.8, h: 0.38 }),
        text("second-caption", { x: 0.1, y: 0.91, w: 0.8, h: 0.04 }, "Caption", 10),
      ],
    },
  },
];
