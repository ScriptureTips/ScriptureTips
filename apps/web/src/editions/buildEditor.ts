import type { Binding, Checkpoint, LayoutSettings } from "./api.ts";

/**
 * The build editor's rules (book-designer.md §8), apart from the page so they can be tested: the
 * settings as the form holds them, which pages face each other, and what the editor allows in
 * each state.
 */

/** The bleed the form's box adds, in mm. */
export const BLEED_MM = 3;

/** The settings as the form holds them: numbers as typed. */
export interface SettingsForm {
  width: string;
  height: string;
  top: string;
  bottom: string;
  inner: string;
  outer: string;
  gutter: string;
  font: string;
  fontSize: string;
  leading: string;
  binding: Binding;
  caliper: string;
  color: boolean;
  bleed: boolean;
  /** Not on the form: kept as it was. */
  hebrew: string;
}

export const formOf = (s: LayoutSettings): SettingsForm => ({
  width: String(s.format.width),
  height: String(s.format.height),
  top: String(s.format.margins.top),
  bottom: String(s.format.margins.bottom),
  inner: String(s.format.margins.inner),
  outer: String(s.format.margins.outer),
  gutter: String(s.format.gutter),
  font: s.fonts.body,
  fontSize: String(s.format.fontSize),
  leading: String(s.format.leading),
  binding: s.format.binding,
  caliper: String(s.format.caliper),
  color: s.format.color,
  bleed: s.format.bleed > 0,
  hebrew: s.fonts.hebrew,
});

const NUMBERS = [
  "width",
  "height",
  "top",
  "bottom",
  "inner",
  "outer",
  "gutter",
  "fontSize",
  "leading",
  "caliper",
] as const;

/** The form's settings, or null while a number in it isn't one. Limits are the API's to check. */
export function settingsOf(f: SettingsForm): LayoutSettings | null {
  const n = Object.fromEntries(NUMBERS.map((k) => [k, Number(f[k].trim())])) as Record<
    (typeof NUMBERS)[number],
    number
  >;
  if (NUMBERS.some((k) => f[k].trim() === "" || !Number.isFinite(n[k]))) return null;
  return {
    format: {
      width: n.width,
      height: n.height,
      bleed: f.bleed ? BLEED_MM : 0,
      margins: { top: n.top, bottom: n.bottom, inner: n.inner, outer: n.outer },
      gutter: n.gutter,
      fontSize: n.fontSize,
      leading: n.leading,
      caliper: n.caliper,
      binding: f.binding,
      color: f.color,
    },
    fonts: { body: f.font, hebrew: f.hebrew },
  };
}

/** Settings as canonical JSON (keys sorted), to tell them apart as checkpoints are. */
export function keyOf(s: LayoutSettings): string {
  const sorted = (v: unknown): unknown =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sorted((v as Record<string, unknown>)[k])]),
        )
      : v;
  return JSON.stringify(sorted(s));
}

/** The form's settings are these. */
export const formIs = (f: SettingsForm, s: LayoutSettings): boolean => {
  const mine = settingsOf(f);
  return mine !== null && keyOf(mine) === keyOf(s);
};

/** The checkpoint that has these settings. */
export const checkpointFor = (
  checkpoints: readonly Checkpoint[],
  s: LayoutSettings,
): Checkpoint | undefined => checkpoints.find((c) => keyOf(c.settings) === keyOf(s));

/** The common size with this width and height, or `custom`. */
export function presetOf(
  form: Pick<SettingsForm, "width" | "height">,
  presets: readonly { id: string; width: number; height: number }[],
): string {
  return (
    presets.find((p) => String(p.width) === form.width && String(p.height) === form.height)?.id ??
    "custom"
  );
}

export type FirstPage = "left" | "right";

/**
 * The page images facing each other at `spread` (from 0), numbered from 1; null where there's
 * none. A book's first page on the right has a blank page before it.
 */
export function spreadOf(
  spread: number,
  first: FirstPage,
  images: number,
): { left: number | null; right: number | null } {
  const left = first === "left" ? 2 * spread + 1 : 2 * spread;
  const page = (n: number) => (n >= 1 && n <= images ? n : null);
  return { left: page(left), right: page(left + 1) };
}

/** The last spread a preview with this many page images has. */
export function lastSpread(first: FirstPage, images: number): number {
  if (images <= 0) return 0;
  return first === "left" ? Math.floor((images - 1) / 2) : Math.floor(images / 2);
}

/** What the preview shows: the settings, the book, the mode and the first page's side. */
export interface Shown {
  settings: LayoutSettings;
  book: string;
  boost: boolean;
  first: FirstPage;
}

/** Where the editor stands (book-designer.md §8, build editor). */
export type Phase =
  /** The preview shows the form's settings. */
  | "current"
  /** The form has changed since: *Regenerate preview*. */
  | "stale"
  /** A preview is being made. */
  | "generating"
  /** The last one couldn't be made: *Try again*. */
  | "previewFailed"
  /** A full build is under way: the editor is unavailable. */
  | "building";

export function phaseOf({
  form,
  shown,
  preview,
  building,
}: {
  form: SettingsForm;
  shown: Shown | null;
  preview: "waiting" | "done" | "failed" | null;
  building: boolean;
}): Phase {
  if (building) return "building";
  if (preview === "waiting") return "generating";
  if (preview === "failed") return "previewFailed";
  if (!shown || !formIs(form, shown.settings)) return "stale";
  return "current";
}

/** What can be used in a phase, for the checkpoint shown. */
export function controlsOf({
  phase,
  checkpoint,
  boost,
  spread,
  first,
  images,
}: {
  phase: Phase;
  /** The checkpoint of the settings shown. */
  checkpoint: Checkpoint | undefined;
  boost: boolean;
  spread: number;
  first: FirstPage;
  images: number;
}) {
  const locked = phase === "generating" || phase === "building";
  // Settings that haven't been previewed can't be built, published or switched to quick mode.
  const unseen = phase === "stale" || phase === "previewFailed";
  const hasPdf = checkpoint?.status === "done";
  return {
    /** The settings and the book can't be changed. */
    locked,
    /** The tools can't be opened: the editor is covered. */
    covered: phase === "building",
    boostOff: locked || unseen,
    buildOff: locked || unseen,
    hasPdf,
    buildFailed: checkpoint?.status === "failed",
    publishOff: locked || unseen || !hasPdf || !checkpoint?.downloaded,
    prevOff: locked || boost || spread <= 0,
    nextOff: locked || boost || spread >= lastSpread(first, images),
  };
}

/** The spread to stay on with a new preview: the same pages, up to its last. */
export const keepSpread = (spread: number, first: FirstPage, images: number): number =>
  Math.max(0, Math.min(spread, lastSpread(first, images)));

/** Quick mode, remembered on this device for each user (book-designer.md §8). */
export const boostKey = (handle: string) => `scripturetips.boost.${handle}`;

/** The preview's zoom modes (its footer): both pages across the pane, one page, as printed. */
export const ZOOMS = ["spread", "page", "actual"] as const;
export type Zoom = (typeof ZOOMS)[number];

/** The guides' and the movable ruler's units. */
export const UNITS = ["mm", "in", "pt"] as const;
export type Unit = (typeof UNITS)[number];

/**
 * The movable ruler: shown or not, its unit, its middle as fractions of the sheet (the pages and
 * the guides around them), its turn clockwise in degrees, and its length in millimeters (`null`:
 * the page's width).
 */
export interface MovableState {
  on: boolean;
  unit: Unit;
  x: number;
  y: number;
  angle: number;
  length: number | null;
}

/**
 * How the preview is viewed, remembered on this device for each user (book-designer.md §8): the
 * zoom, the first page's side, the guides, and the movable ruler. Quick mode has its own key.
 */
export interface PreviewView {
  zoom: Zoom;
  first: FirstPage;
  guides: { on: boolean; unit: Unit };
  ruler: MovableState;
}

export const DEFAULT_VIEW: PreviewView = {
  zoom: "spread",
  first: "right",
  guides: { on: false, unit: "mm" },
  ruler: { on: false, unit: "mm", x: 0.5, y: 0.3, angle: 0, length: null },
};

export const viewKey = (handle: string) => `scripturetips.preview.${handle}`;

/** A stored view, each part checked: what's missing or wrong takes the default. */
export function readView(raw: string | null): PreviewView {
  let v: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object") v = parsed as Record<string, unknown>;
  } catch {}
  const obj = (x: unknown): Record<string, unknown> =>
    x && typeof x === "object" ? (x as Record<string, unknown>) : {};
  const one = <T extends string>(x: unknown, all: readonly T[], or: T): T =>
    all.includes(x as T) ? (x as T) : or;
  const num = (x: unknown, or: number, min: number, max: number) =>
    typeof x === "number" && Number.isFinite(x) ? Math.min(Math.max(x, min), max) : or;
  const g = obj(v["guides"]);
  const r = obj(v["ruler"]);
  const d = DEFAULT_VIEW.ruler;
  return {
    zoom: one(v["zoom"], ZOOMS, DEFAULT_VIEW.zoom),
    first: one(v["first"], ["left", "right"] as const, DEFAULT_VIEW.first),
    guides: {
      on: g["on"] === true,
      unit: one(g["unit"], UNITS, DEFAULT_VIEW.guides.unit),
    },
    ruler: {
      on: r["on"] === true,
      unit: one(r["unit"], UNITS, d.unit),
      x: num(r["x"], d.x, 0, 1),
      y: num(r["y"], d.y, 0, 1),
      angle: Math.round(num(r["angle"], d.angle, 0, 359)),
      length: r["length"] === null ? null : num(r["length"], 0, 1, 10_000) || null,
    },
  };
}

/**
 * The screen's calibration, remembered on this device for each user (book-designer.md §8): how
 * much larger a CSS millimeter must be drawn to measure a real one. It scales *Actual size*, so the
 * pages, the guides and the movable ruler are true to size there.
 */
export const calibrationKey = (handle: string) => `scripturetips.calibration.${handle}`;
export const CALIBRATION_RANGE = { min: 0.5, max: 1.5 } as const;

/** A stored calibration, or 1 when there's none or it can't be read. */
export function readCalibration(raw: string | null): number {
  const v = Number(raw);
  return raw !== null &&
    raw.trim() !== "" &&
    Number.isFinite(v) &&
    v >= CALIBRATION_RANGE.min &&
    v <= CALIBRATION_RANGE.max
    ? v
    : 1;
}

/** A file's size for people: "840 KB", "12.3 MB" (1,000-byte units, as file managers show). */
export function sizeText(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  const mb = bytes / 1_000_000;
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}
