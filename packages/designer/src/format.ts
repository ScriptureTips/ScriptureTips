/**
 * A design (docs/designer.md §3): layers placed freely on a canvas, back to front. Pure and
 * without imports, so the browser, the API and the PDF worker all take it.
 *
 * **Geometry** is in fractions of the canvas: `x` and `w` of its width, `y` and `h` of its
 * height, from the top left. So one design fits any canvas of its shape. A layer may reach a
 * little past the edges.
 *
 * **Images:** the box is the frame, and moving it positions the picture. `fit` "fill" covers the
 * frame and "fit" shows the whole picture inside it; `zoom` enlarges it from there; `focus` says
 * which part shows (0 the left or top, 1 the right or bottom). What falls outside the frame is
 * cropped off. `asset` is the host's reference to the picture, opaque here.
 *
 * **Text** wraps within its box's width; its height is the editor's, and nothing is clipped.
 * Text is data, never markup.
 *
 * **Borders** draw a frame of lines or ornaments just inside their box, in one of `BORDER_STYLES`,
 * `weight` points thick, over a background color that may be see-through (`opacity`) or none.
 * Screen and print draw the same SVG (`borderSvg`).
 *
 * **Rotation** turns a layer about its box's center, in degrees clockwise; the box is its frame
 * before it's turned. Absent is 0. A host allows it only once it can draw it (`DesignLimits`).
 */

export const DESIGN_VERSION = 1;

export const ZOOM_LIMITS = { min: 1, max: 10 } as const;
/** How much wider than its own shape a picture may be drawn (below 1, narrower). */
export const STRETCH_LIMITS = { min: 0.05, max: 20 } as const;
/** Text sizes, in points. */
export const TEXT_SIZE = { min: 4, max: 200 } as const;
/** A box's place and size, as fractions of the canvas: a little past the edges is allowed. */
export const BOX_LIMITS = {
  position: { min: -0.5, max: 1.5 },
  size: { min: 0.01, max: 2 },
} as const;
export const TEXT_ALIGNS = ["left", "center", "right", "justify"] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];
export const IMAGE_FITS = ["fill", "fit"] as const;
export type ImageFit = (typeof IMAGE_FITS)[number];
export const LAYER_TYPES = ["image", "text", "border"] as const;
export type LayerType = (typeof LAYER_TYPES)[number];
/** A border's styles: none (a background only), plain lines, and ornamental frames. */
export const BORDER_STYLES = [
  "none",
  "line",
  "double",
  "dashed",
  "dotted",
  "rounded",
  "certificate",
  "corners",
  "beaded",
  "greek",
] as const;
export type BorderStyle = (typeof BORDER_STYLES)[number];
/** A border's thickness, in points: its line, and the scale of its ornaments. */
export const BORDER_WEIGHT = { min: 0.25, max: 12 } as const;
/** Properties a host turns on only when it can draw them. */
export const OPTIONAL_PROPERTIES = ["rotation", "stretch"] as const;
export type OptionalProperty = (typeof OPTIONAL_PROPERTIES)[number];

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Focus {
  readonly x: number;
  readonly y: number;
}

interface LayerBase {
  /** Unique in its design. */
  readonly id: string;
  readonly box: Box;
  /** Degrees clockwise about the box's center, from 0 up to 360; absent is 0. */
  readonly rotation?: number;
}

export interface ImageLayer extends LayerBase {
  readonly type: "image";
  /** The host's reference to the picture; null for an empty frame, which draws nothing. */
  readonly asset: string | null;
  /** A PDF's page, from 1 (an image has one). */
  readonly assetPage: number;
  readonly fit: ImageFit;
  readonly zoom: number;
  readonly focus: Focus;
  /**
   * The picture drawn this many times wider than its own shape (an optional property: absent, or
   * 1, it keeps its shape). Fit, zoom and focus work on the picture as stretched.
   */
  readonly stretch?: number;
}

export interface TextLayer extends LayerBase {
  readonly type: "text";
  /** Line breaks are kept. */
  readonly text: string;
  /** In points, against the canvas's width in mm (designer.md §5). */
  readonly size: number;
  readonly align: TextAlign;
  readonly bold: boolean;
  readonly italic: boolean;
  /** A hex color: "#" and six digits. */
  readonly color: string;
}

export interface BorderLayer extends LayerBase {
  readonly type: "border";
  readonly style: BorderStyle;
  /** The border's color: "#" and six digits. */
  readonly color: string;
  /** In points (`BORDER_WEIGHT`). */
  readonly weight: number;
  /** The color inside it, or none (see-through). */
  readonly background: string | null;
  /** How solid the background is, from 0 (not at all) to 1. */
  readonly opacity: number;
}

export type Layer = ImageLayer | TextLayer | BorderLayer;

export interface Design {
  readonly version: typeof DESIGN_VERSION;
  /** Back to front. */
  readonly layers: readonly Layer[];
}

export const EMPTY_DESIGN: Design = { version: DESIGN_VERSION, layers: [] };

/** What a host takes: the checker refuses anything past it (designer.md §3, §6). */
export interface DesignLimits {
  readonly maxLayers: number;
  /** The longest text, in characters. */
  readonly maxText: number;
  readonly types: readonly LayerType[];
  readonly properties: readonly OptionalProperty[];
  /** What an asset reference looks like. */
  readonly asset: RegExp;
}

export const DEFAULT_LIMITS: DesignLimits = {
  maxLayers: 30,
  maxText: 2000,
  types: LAYER_TYPES,
  properties: OPTIONAL_PROPERTIES,
  asset: /^[\w:./-]{1,200}$/,
};

/** The assets a design's images place, each once. */
export function designAssets(design: Design): string[] {
  const ids = new Set<string>();
  for (const l of design.layers) if (l.type === "image" && l.asset) ids.add(l.asset);
  return [...ids];
}

const obj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const within = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const isColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
const oneOf = <T>(v: unknown, all: readonly T[]): v is T => (all as readonly unknown[]).includes(v);

function checkBox(v: unknown): Box | null {
  if (!obj(v)) return null;
  const { x, y, w, h } = v;
  const { position, size } = BOX_LIMITS;
  if (!within(x, position.min, position.max) || !within(y, position.min, position.max)) return null;
  if (!within(w, size.min, size.max) || !within(h, size.min, size.max)) return null;
  return { x, y, w, h };
}

/** A rotation as stored: undefined for none, null when it's wrong or the host doesn't allow it. */
function checkRotation(v: unknown, limits: DesignLimits): number | undefined | null {
  if (v === undefined || v === 0) return undefined;
  if (!limits.properties.includes("rotation")) return null;
  return typeof v === "number" && Number.isFinite(v) && v > 0 && v < 360 ? v : null;
}

function checkLayer(v: unknown, limits: DesignLimits): Layer | null {
  if (!obj(v)) return null;
  const id = v["id"];
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) return null;
  const box = checkBox(v["box"]);
  if (!box) return null;
  const rotation = checkRotation(v["rotation"], limits);
  if (rotation === null) return null;
  const turned = rotation === undefined ? {} : { rotation };
  const type = v["type"];
  if (!oneOf(type, limits.types)) return null;
  if (type === "image") {
    const { asset, assetPage, fit, zoom, focus } = v;
    if (asset !== null && !(typeof asset === "string" && limits.asset.test(asset))) return null;
    if (!Number.isInteger(assetPage) || !within(assetPage, 1, 10000)) return null;
    if (!oneOf(fit, IMAGE_FITS) || !within(zoom, ZOOM_LIMITS.min, ZOOM_LIMITS.max)) return null;
    if (!obj(focus) || !within(focus["x"], 0, 1) || !within(focus["y"], 0, 1)) return null;
    const stretch = v["stretch"];
    const stretched = stretch === undefined || stretch === 1 ? {} : { stretch };
    if (
      "stretch" in stretched &&
      (!limits.properties.includes("stretch") ||
        !within(stretch, STRETCH_LIMITS.min, STRETCH_LIMITS.max))
    )
      return null;
    return {
      type,
      id,
      box,
      ...turned,
      asset,
      assetPage,
      fit,
      zoom,
      focus: { x: focus["x"], y: focus["y"] },
      ...stretched,
    } as ImageLayer;
  }
  if (type === "border") {
    const { style, color, weight, background, opacity } = v;
    if (!oneOf(style, BORDER_STYLES) || !isColor(color)) return null;
    if (!within(weight, BORDER_WEIGHT.min, BORDER_WEIGHT.max) || !within(opacity, 0, 1))
      return null;
    if (background !== null && !isColor(background)) return null;
    return { type, id, box, ...turned, style, color, weight, background, opacity };
  }
  const { text, size, align, bold, italic, color } = v;
  // PostgreSQL can't store a NUL character.
  if (typeof text !== "string" || text.length > limits.maxText || text.includes("\0")) return null;
  if (!within(size, TEXT_SIZE.min, TEXT_SIZE.max) || !oneOf(align, TEXT_ALIGNS)) return null;
  if (typeof bold !== "boolean" || typeof italic !== "boolean") return null;
  if (!isColor(color)) return null;
  return { type, id, box, ...turned, text, size, align, bold, italic, color };
}

/**
 * A design as a host takes it: this version, at most `maxLayers` layers, their IDs unique, each
 * of a type and with properties the host allows, within the limits. Anything else it carries is
 * left behind, and a rotation of 0 is dropped. Null when something is wrong.
 */
export function checkDesign(value: unknown, limits: DesignLimits = DEFAULT_LIMITS): Design | null {
  if (!obj(value) || value["version"] !== DESIGN_VERSION) return null;
  const raw = value["layers"];
  if (!Array.isArray(raw) || raw.length > limits.maxLayers) return null;
  const ids = new Set<string>();
  const layers: Layer[] = [];
  for (const r of raw) {
    const l = checkLayer(r, limits);
    if (!l || ids.has(l.id)) return null;
    ids.add(l.id);
    layers.push(l);
  }
  return { version: DESIGN_VERSION, layers };
}

/** Whether a value is a design of this format (checked or not): it has `layers`. */
export const isDesign = (value: object): value is Design => "layers" in value;

/** A value as JSON with its objects' keys sorted, so the order they came in doesn't count. */
const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(",")}]`
    : typeof v === "object" && v !== null
      ? `{${Object.keys(v)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
          .join(",")}}`
      : JSON.stringify(v);

/** Whether two designs are the same, whatever order their keys are in (one read back from JSONB). */
export const sameDesign = (a: Design, b: Design): boolean => canonical(a) === canonical(b);
