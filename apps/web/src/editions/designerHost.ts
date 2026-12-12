import { spreadWidth } from "@scripturetips/book/page";
import type { AssetChoice, Design, ImageLayer, Layer } from "@scripturetips/designer";
import type { AssetImage, DesignerHost, Guide, Strings } from "@scripturetips/designer/elements";
import type { Doc } from "../documents/documents.ts";
import { docName } from "../documents/documents.ts";
import { MIN_DPI } from "./arrangement.ts";
import { imageDpi, newText, type PageFormat, TEXT_KINDS, type TextKind } from "./pageDesign.ts";

/**
 * Bible printing as the designer widget's host (docs/designer.md §6): its pictures are the user's
 * documents and the library's, fetched from `/api/documents`; their names, a PDF's pages, the
 * 300 dpi warning, a library picture's credit at the page's foot, the margins and bleed as guides,
 * and the heading and caption buttons.
 */

/** The elements' own lookups (`@scripturetips/designer/elements`, loaded on demand). */
interface Elements {
  readonly assetInfo: (name: string, asset: string) => unknown;
}

/** An image's own pixels, once it has loaded. */
function sized(url: string): Promise<AssetImage | "missing"> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ url, width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve("missing");
    img.src = url;
  });
}

/** A document's page as an image: its thumbnail for the first, one the PDF worker makes for others. */
async function documentPage(id: string, page: number) {
  const thumbnail = `/api/documents/${id}/thumbnail`;
  if (page <= 1) return sized(thumbnail);
  const res = await fetch(`/api/documents/${id}/pages/${page}`, { method: "POST" }).catch(
    () => null,
  );
  const state = res?.ok ? ((await res.json()) as { state: string }).state : "failed";
  if (state === "waiting") return "waiting" as const;
  // The first page's thumbnail stands in for a page that can't be made.
  return sized(state === "done" ? `/api/documents/${id}/pages/${page}` : thumbnail);
}

/** The resolution a picture layer prints at; null for a PDF, which has no pixels of its own. */
export function dpiOf(
  page: PageFormat,
  layer: ImageLayer,
  doc: Doc | null | undefined,
  spread = false,
) {
  if (!doc || doc.file.type === "pdf" || !doc.file.width || !doc.file.height) return null;
  const canvas = { width: canvasWidth(page, spread), height: page.height };
  return imageDpi(canvas, page.bleed, { width: doc.file.width, height: doc.file.height }, layer);
}

/** The canvas's width in mm: the page's, or a spread's (designer.md §5.1). */
export const canvasWidth = (format: PageFormat, spread: boolean) =>
  spread ? spreadWidth(format.width, format.bleed) : format.width;

/**
 * A spread's guides: each page's margins (the inside ones at the fold), the fold, which the
 * binding takes (both pages' inner bleed), and the outer bleed.
 */
export function spreadGuides(format: PageFormat, inner: number): Guide[] {
  const { width, height, bleed, margins } = format;
  const c = spreadWidth(width, bleed);
  const top = margins.top / height;
  const h = (height - margins.top - margins.bottom) / height;
  const text = width - margins.outer - inner;
  return [
    { kind: "margin", box: { x: margins.outer / c, y: top, w: text / c, h } },
    { kind: "margin", box: { x: (width + 2 * bleed + inner) / c, y: top, w: text / c, h } },
    { kind: "fold", box: { x: width / c, y: 0, w: (2 * bleed) / c, h: 1 } },
    ...(bleed > 0
      ? [
          {
            kind: "bleed" as const,
            box: {
              x: -bleed / c,
              y: -bleed / height,
              w: (c + 2 * bleed) / c,
              h: (height + 2 * bleed) / height,
            },
          },
        ]
      : []),
  ];
}

/** The margins (the inside one on the left of a right-hand page) and the bleed, as guides. */
export function pageGuides(format: PageFormat, inner: number, right: boolean): Guide[] {
  const { width, height, bleed, margins } = format;
  const left = right ? inner : margins.outer;
  const rightSide = right ? margins.outer : inner;
  return [
    {
      kind: "margin",
      box: {
        x: left / width,
        y: margins.top / height,
        w: (width - left - rightSide) / width,
        h: (height - margins.top - margins.bottom) / height,
      },
    },
    ...(bleed > 0
      ? [
          {
            kind: "bleed" as const,
            box: {
              x: -bleed / width,
              y: -bleed / height,
              w: (width + 2 * bleed) / width,
              h: (height + 2 * bleed) / height,
            },
          },
        ]
      : []),
  ];
}

export interface BibleHostOptions {
  readonly format: PageFormat;
  /** The inside margin as printed. */
  readonly inner: number;
  /** A right-hand (odd) page: its inside margin is on the left. */
  readonly right: boolean;
  /** A spread across this left-hand page and the next (designer.md §5.1). */
  readonly spread?: boolean;
  readonly strings: Partial<Strings>;
  readonly unit: "mm" | "in";
  /** The heading and caption buttons' labels and starting words. */
  readonly textKinds: Readonly<Record<TextKind, { label: string; words: string }>>;
  readonly lowDpi: (dpi: number) => string;
  readonly dpi: (dpi: number) => string;
  /** Without them, the view's host: no guides, notes or buttons. */
  readonly editing: boolean;
}

/** The host for one instance, its documents read once each. */
export function bibleHost(elements: Elements, name: string, o: BibleHostOptions): DesignerHost {
  const docs = new Map<string, Doc | null>();
  const docOf = (id: string): Doc | null | undefined => {
    // Asking the elements fetches it (describeAsset), and draws again once it's here.
    elements.assetInfo(name, id);
    return docs.get(id);
  };
  const credits = (design: Design) => [
    ...new Set(
      design.layers.flatMap((l) => {
        const doc = l.type === "image" && l.asset ? docOf(l.asset) : null;
        return doc?.library && doc.rights === "licensed" && doc.credit ? [doc.credit] : [];
      }),
    ),
  ];
  return {
    resolveAsset: documentPage,
    describeAsset: async (id) => {
      const res = await fetch(`/api/documents/${id}`).catch(() => null);
      const doc = res?.ok ? ((await res.json()) as Doc) : null;
      docs.set(id, doc);
      if (!doc) return null;
      return {
        name: docName(doc),
        pages: doc.file.type === "pdf" ? (doc.file.pages ?? 1) : 1,
        thumbnail: `/api/documents/${id}/thumbnail`,
      };
    },
    overlays: (design) => {
      const lines = credits(design);
      // A spread's credit is printed once, at the foot of its right-hand page.
      const { width, bleed } = o.format;
      const x = o.spread ? (1.5 * width + 2 * bleed) / spreadWidth(width, bleed) : 0.5;
      return lines.length === 0
        ? []
        : [{ text: lines.join(" · "), x, bottom: 4 / o.format.height, size: 6 }];
    },
    strings: o.strings,
    ...(o.editing
      ? {
          notes: (layer: Layer) => {
            if (layer.type !== "image" || !layer.asset) return [];
            const dpi = dpiOf(o.format, layer, docOf(layer.asset), o.spread);
            if (dpi === null) return [];
            return dpi < MIN_DPI
              ? [{ text: o.lowDpi(dpi), warning: true }]
              : [{ text: o.dpi(dpi) }];
          },
          guides: () =>
            o.spread ? spreadGuides(o.format, o.inner) : pageGuides(o.format, o.inner, o.right),
          displayUnit: o.unit,
          // Undo and redo, buttons and keys, are the build editor's (HistoryButtons).
          history: "host",
          textPresets: TEXT_KINDS.map((kind) => {
            const {
              id: _id,
              type: _type,
              ...init
            } = newText([], kind, o.textKinds[kind].words, o.format.width);
            // On a spread, where it would be on its left-hand page, clear of the fold.
            const k = o.format.width / canvasWidth(o.format, !!o.spread);
            const box = { ...init.box, x: init.box.x * k, w: init.box.w * k };
            return { label: o.textKinds[kind].label, icon: kind, init: { ...init, box } };
          }),
        }
      : {}),
  };
}

/** What the document picker gives the engine: the document, at its first page. */
export const chosen = (doc: Doc): AssetChoice => ({ asset: doc.id, assetPage: 1 });
