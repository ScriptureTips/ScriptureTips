import type {
  Binding,
  Checkpoint,
  ContentChoice,
  HeadPosition,
  LayoutSettings,
  NumberPosition,
  Paper,
} from "./api.ts";

/**
 * The build editor's rules (book-designer.md §8), apart from the page so they can be tested: the
 * settings as the form holds them, which pages face each other, and what the editor allows in
 * each state.
 */

/** A section of the release's books, for the book menu. */
export interface BookChoice {
  id: string;
  label: string;
  books: { osis: string; name: string }[];
}

/** The bleed the form's box adds, in mm. */
export const BLEED_MM = 3;

/** A booklet's sheets unless chosen (packages/book `DEFAULT_BOOKLET_SHEETS`). */
export const DEFAULT_SHEETS = 8;

/**
 * Whether two pages of this size fit side by side on paper this size, either way round (it's
 * turned landscape; packages/book `paperFits`).
 */
export const paperFits = (
  paper: { width: number; height: number },
  width: number,
  height: number,
): boolean =>
  Math.max(paper.width, paper.height) >= 2 * width && Math.min(paper.width, paper.height) >= height;

/** The smallest paper two pages fit on side by side (packages/book `smallestPaper`); or null. */
export function smallestPaper(papers: readonly Paper[], width: number, height: number) {
  const fits = papers.filter((p) => paperFits(p, width, height));
  fits.sort((a, b) => a.width * a.height - b.width * b.height);
  return fits[0] ?? null;
}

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
  /**
   * A saddle-stitched book's sheets in each booklet, and their paper ("": the default; `custom`:
   * its size typed in) and its size in mm.
   */
  sheets: string;
  paper: string;
  sheetWidth: string;
  sheetHeight: string;
  caliper: string;
  color: boolean;
  bleed: boolean;
  /** Where the page number and the running head go (book-designer.md §6.6). */
  numbers: NumberPosition;
  head: HeadPosition;
  /** Not on the form: kept as it was. */
  hebrew: string;
  /** What's left out of the print (the *Content* tool). */
  content: ContentChoice;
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
  sheets: String(s.format.booklet?.sheets ?? DEFAULT_SHEETS),
  paper: s.format.booklet?.paper ?? "",
  sheetWidth: s.format.booklet ? String(s.format.booklet.width) : "",
  sheetHeight: s.format.booklet ? String(s.format.booklet.height) : "",
  caliper: String(s.format.caliper),
  color: s.format.color,
  bleed: s.format.bleed > 0,
  numbers: s.format.numbers ?? "top-outer",
  head: s.format.head ?? "top-center",
  hebrew: s.fonts.hebrew,
  content: s.content ?? {},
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
  const saddle = f.binding === "saddle";
  const [sheets, sheetWidth, sheetHeight] = [f.sheets, f.sheetWidth, f.sheetHeight].map((v) =>
    v.trim() === "" ? Number.NaN : Number(v),
  ) as [number, number, number];
  if (saddle && !Number.isFinite(sheets)) return null;
  if (saddle && f.paper && !(Number.isFinite(sheetWidth) && Number.isFinite(sheetHeight)))
    return null;
  const content = contentChoice(f.content);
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
      // Left out until a paper is chosen: the build takes the defaults (`bookletOf`).
      ...(saddle && f.paper
        ? { booklet: { sheets, paper: f.paper, width: sheetWidth, height: sheetHeight } }
        : {}),
      color: f.color,
      // Left out at their defaults, as settings made before they existed were kept.
      ...(f.numbers !== "top-outer" ? { numbers: f.numbers } : {}),
      ...(f.head !== "top-center" ? { head: f.head } : {}),
    },
    fonts: { body: f.font, hebrew: f.hebrew },
    ...(content ? { content } : {}),
  };
}

const sortedIds = (ids: readonly string[] | undefined): string[] => [...new Set(ids ?? [])].sort();

function byKey(map: Readonly<Record<string, readonly string[]>> | undefined) {
  const entries = Object.keys(map ?? {})
    .sort()
    .map((k) => [k, sortedIds(map?.[k])] as const)
    .filter(([, ids]) => ids.length > 0);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/**
 * The choice in one form whatever order it was ticked in, as the API keeps it (packages/book
 * `contentChoice`): lists sorted (the books' order kept as it is), without what leaves nothing
 * out; undefined when nothing is.
 */
export function contentChoice(c: ContentChoice | undefined): ContentChoice | undefined {
  const books = sortedIds(c?.books);
  const order = [...new Set(c?.order ?? [])];
  const notes = byKey(c?.notes);
  const annotations = byKey(c?.annotations);
  const entries = byKey(c?.entries);
  const out: ContentChoice = {
    ...(books.length > 0 ? { books } : {}),
    ...(order.length > 0 ? { order } : {}),
    ...(notes ? { notes } : {}),
    ...(annotations ? { annotations } : {}),
    ...(entries ? { entries } : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * The release's books (`books`, in its order) in the order they're printed (packages/book
 * `bookOrder`): those the choice's order names first, then the rest in the release's order.
 */
export function bookOrder(c: ContentChoice | undefined, books: readonly string[]): string[] {
  const named = (c?.order ?? []).filter((osis) => books.includes(osis));
  return [...new Set([...named, ...books])];
}

/**
 * The choice with a section's books (`section`) sorted into `sorted`: they take the section's
 * places in the whole order. No order is kept when it's the release's own (`books`), as the API
 * keeps it (`withinRelease`), so the settings match their checkpoint's.
 */
export function sortedInto(
  c: ContentChoice,
  books: readonly string[],
  section: readonly string[],
  sorted: readonly string[],
): ContentChoice {
  const queue = [...sorted];
  const order = bookOrder(c, books).map((osis) =>
    section.includes(osis) ? (queue.shift() ?? osis) : osis,
  );
  const { order: _old, ...rest } = c;
  return order.every((osis, i) => osis === books[i]) ? rest : { ...rest, order };
}

/** `ids` left out of a list, or put back in. */
export const leftOut = (
  list: readonly string[] | undefined,
  ids: readonly string[],
  out: boolean,
): string[] =>
  out ? [...new Set([...(list ?? []), ...ids])] : (list ?? []).filter((id) => !ids.includes(id));

/** How many of `ids` are ticked: all, some or none. */
export function tickOf(ids: readonly string[], out: readonly string[] | undefined) {
  const left = ids.filter((id) => out?.includes(id)).length;
  return left === 0 ? "all" : left === ids.length ? "none" : "some";
}

/**
 * Settings with more left out: what an import leaves out of the checkpoints made before it, added
 * to what they left out already (as the API does).
 */
export function withLeftOut(s: LayoutSettings, out: ContentChoice): LayoutSettings {
  const joined = (
    had: Readonly<Record<string, readonly string[]>> | undefined,
    more: Readonly<Record<string, readonly string[]>> | undefined,
  ) => {
    const all: Record<string, string[]> = Object.fromEntries(
      Object.entries(had ?? {}).map(([k, ids]) => [k, [...ids]]),
    );
    for (const [k, ids] of Object.entries(more ?? {})) all[k] = leftOut(all[k], ids, true);
    return all;
  };
  const content = contentChoice({
    ...s.content,
    notes: joined(s.content?.notes, out.notes),
    annotations: joined(s.content?.annotations, out.annotations),
  });
  const { content: _old, ...rest } = s;
  return content ? { ...rest, content } : rest;
}

/**
 * The form's booklet fields as shown: its own once one is chosen, else the smallest paper two
 * pages fit on, with its size.
 */
export function sheetOf(
  f: SettingsForm,
  papers: readonly Paper[],
): Pick<SettingsForm, "paper" | "sheetWidth" | "sheetHeight"> {
  if (f.paper) return { paper: f.paper, sheetWidth: f.sheetWidth, sheetHeight: f.sheetHeight };
  const p = smallestPaper(papers, Number(f.width), Number(f.height));
  return p
    ? { paper: p.id, sheetWidth: String(p.width), sheetHeight: String(p.height) }
    : { paper: "custom", sheetWidth: "", sheetHeight: "" };
}

/** The form's print fields for a checkpoint's print settings. */
export const printFormOf = (
  p: NonNullable<Checkpoint["print"]>,
): Pick<
  SettingsForm,
  "binding" | "caliper" | "sheets" | "paper" | "sheetWidth" | "sheetHeight"
> => ({
  binding: p.binding,
  caliper: String(p.caliper),
  sheets: String(p.booklet?.sheets ?? DEFAULT_SHEETS),
  paper: p.booklet?.paper ?? "",
  sheetWidth: p.booklet ? String(p.booklet.width) : "",
  sheetHeight: p.booklet ? String(p.booklet.height) : "",
});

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
  // The print settings aren't part of a checkpoint's identity: they're changed on the checkpoint.
  const { binding: _b, caliper: _c, booklet: _k, ...format } = s.format;
  return JSON.stringify(sorted({ ...s, format }));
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
  // Built, and made with its arrangement (book-designer.md §6.6).
  const hasPdf = checkpoint?.status === "done" && checkpoint.ready;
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

/**
 * A length in mm in a unit of measurement, rounded for reading: millimeters to 0.1, inches to
 * 0.01 (A4 is 8.27 × 11.69 in).
 */
export function inUnit(mm: number, unit: "mm" | "in"): number {
  return unit === "in" ? Math.round((mm / 25.4) * 100) / 100 : Math.round(mm * 10) / 10;
}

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
  /** The unit was picked on this device; until then it's the account's preferred unit. */
  chosen: boolean;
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
  /** `chosen`: the unit was picked on this device; until then it's the account's preferred one. */
  guides: { on: boolean; unit: Unit; chosen: boolean };
  ruler: MovableState;
}

export const DEFAULT_VIEW: PreviewView = {
  zoom: "spread",
  first: "right",
  guides: { on: false, unit: "mm", chosen: false },
  ruler: { on: false, unit: "mm", chosen: false, x: 0.5, y: 0.3, angle: 0, length: null },
};

export const viewKey = (handle: string) => `scripturetips.preview.${handle}`;

/**
 * A stored view, each part checked: what's missing or wrong takes the default. The guides' and the
 * ruler's units are the account's preferred one (`preferred`) unless one was picked here. A view
 * stored before that was told (no `chosen`) counts as picked when its unit isn't millimeters, the
 * old default, since only a choice gave another.
 */
export function readView(raw: string | null, preferred: Unit = "mm"): PreviewView {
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
  const unitOf = (part: Record<string, unknown>): { unit: Unit; chosen: boolean } => {
    const unit = one(part["unit"], UNITS, "mm");
    const chosen =
      UNITS.includes(part["unit"] as Unit) &&
      (part["chosen"] === undefined ? unit !== "mm" : part["chosen"] === true);
    return chosen ? { unit, chosen } : { unit: preferred, chosen };
  };
  return {
    zoom: one(v["zoom"], ZOOMS, DEFAULT_VIEW.zoom),
    first: one(v["first"], ["left", "right"] as const, DEFAULT_VIEW.first),
    guides: {
      on: g["on"] === true,
      ...unitOf(g),
    },
    ruler: {
      on: r["on"] === true,
      ...unitOf(r),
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
