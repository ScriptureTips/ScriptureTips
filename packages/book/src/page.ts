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
  BOX_LIMITS,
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

/**
 * Spreads (docs/designer.md §5.1): one design across two facing pages, an even (left-hand) page
 * and the odd page after it. Its canvas is the two trimmed pages with both inner bleeds between
 * them, `2 × width + 2 × bleed` wide: the band of `2 × bleed` at the middle is the fold, which the
 * binding takes, and the two halves are continuous across it. It's placed on its first page in
 * the insert (`LeafInsert.pages`); the insert's next page is taken by it.
 */

/** A spread's canvas width, in mm, for pages `width` mm wide with `bleed` mm of bleed. */
export const spreadWidth = (width: number, bleed: number) => 2 * width + 2 * bleed;

/** The pages of the book a spread's planning needs: picture pages by insert and page. */
type PlanPage =
  | { readonly kind: "picture"; readonly insert: string; readonly page: number }
  | { readonly kind: "text" | "blank" };

/** Where an insert's page falls in the book: its index in the plan's pages (from 0), or -1. */
export function pageIndex(pages: readonly PlanPage[], insert: string, page: number): number {
  return pages.findIndex((p) => p.kind === "picture" && p.insert === insert && p.page === page);
}

/**
 * Whether a spread on an insert's page faces as designed: that page is a left-hand one (an even
 * page of the book; the first is a right-hand one) and the insert's next page comes right after it.
 */
export function spreadFaces(pages: readonly PlanPage[], insert: string, page: number): boolean {
  const k = pageIndex(pages, insert, page);
  if (k < 0 || k % 2 === 0) return false;
  const next = pages[k + 1];
  return next?.kind === "picture" && next.insert === insert && next.page === page + 1;
}

/** The pages spreads take, by insert: each the page after a spread's. */
export function takenPages(
  inserts: readonly { readonly id: string; readonly pages?: Readonly<Record<string, string>> }[],
  spreads: ReadonlySet<string>,
): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const i of inserts) {
    const taken = new Set(
      Object.entries(i.pages ?? {})
        .filter(([, v]) => spreads.has(v))
        .map(([p]) => Number(p) + 1),
    );
    if (taken.size > 0) out.set(i.id, taken);
  }
  return out;
}

/** Whether some page a spread takes has a design of its own placed on it. */
export function spreadClash(
  inserts: readonly { readonly id: string; readonly pages?: Readonly<Record<string, string>> }[],
  spreads: ReadonlySet<string>,
): boolean {
  const taken = takenPages(inserts, spreads);
  return inserts.some((i) =>
    Object.keys(i.pages ?? {}).some((p) => taken.get(i.id)?.has(Number(p))),
  );
}

/** A layer's box scaled across: `x` and `w` times `k`. */
const across = (box: Box, k: number): Box => ({ ...box, x: box.x * k, w: box.w * k });

/**
 * A page's design as the left-hand half of a spread: each box where it was on the page, as
 * fractions of the spread's canvas.
 */
export function toSpread(design: Design, width: number, bleed: number): Design {
  const k = width / spreadWidth(width, bleed);
  return {
    version: DESIGN_VERSION,
    layers: design.layers.map((l) => ({ ...l, box: across(l.box, k) })),
  };
}

/**
 * A spread's design as one page, its left-hand one: each box where it was on that page; what lay
 * only on the fold or the right-hand page is left out, and a box reaching too far past the page's
 * edges is cut to the most a box can reach.
 */
export function toPage(design: Design, width: number, bleed: number): Design {
  const k = spreadWidth(width, bleed) / width;
  const { position, size } = BOX_LIMITS;
  const layers = design.layers.flatMap((l) => {
    const b = across(l.box, k);
    const x = Math.max(b.x, position.min);
    const w = Math.min(b.x + b.w - x, size.max);
    // Starting at the page's edge or past it (to rounding): on the fold or the other page.
    if (x >= 1 - 1e-9 || w < size.min) return [];
    return [{ ...l, box: { ...b, x, w } }];
  });
  return { version: DESIGN_VERSION, layers };
}
