/**
 * A release's print settings (book-designer.md §4, §8): the page, paper, margins, type and font
 * it's printed with, as a release keeps them. They're the book description's `format` and
 * `fonts`, so a build can take them as they are. Pure.
 */

import type { Booklet } from "./book.ts";
import {
  type Book,
  DEFAULT_HEAD,
  DEFAULT_NUMBERS,
  type Format,
  HEAD_POSITIONS,
  type LeafSheet,
  NUMBER_POSITIONS,
  SHEET_PLACES,
} from "./book.ts";
import { BOOKLET_SHEETS, paperFits, SHEET_PAPER } from "./booklet.ts";
import { type ContentChoice, contentChoice, type LooseChoice } from "./content.ts";
import { DEFAULT_FONTS, DEFAULT_FORMAT } from "./describe.ts";
import { innerExtra, LIMITS } from "./edition.ts";
import { PAPER_SIZES } from "./paper.ts";
import { leafFits, SHEET_OFFSET } from "./sheet.ts";

/**
 * How a release is printed, and what of its content (`ContentChoice`: left out when nothing is,
 * as settings made before it were kept).
 */
export type LayoutSettings = Pick<Book, "format" | "fonts"> & { readonly content?: ContentChoice };

/** The fonts the PDF worker has (infra/docker/pdf-worker), by what they set. */
export const FONTS = { body: ["Gentium"], hebrew: ["Ezra SIL"] } as const;

export const DEFAULT_LAYOUT: LayoutSettings = {
  format: DEFAULT_FORMAT,
  fonts: DEFAULT_FONTS,
};

/** What a layout's measurements may be: mm, but the type size and line spacing in points. */
export const LAYOUT_LIMITS = {
  ...LIMITS,
  margin: { min: 5, max: 60 },
  gutter: { min: 2, max: 20 },
  fontSize: { min: 6, max: 24 },
  leading: { min: 7, max: 36 },
} as const;

/** The least room the margins may leave, in mm: for each of the two columns, and down the page. */
export const MIN_COLUMN_WIDTH = 22;
export const MIN_TEXT_HEIGHT = 80;
/** A column is also at least this many times the text size wide, or long words don't fit it. */
export const MIN_COLUMN_EMS = 6;
const MM_PER_POINT = 25.4 / 72;

export type LayoutProblem =
  | `${"width" | "height" | "caliper" | "bleed" | "margin" | "gutter" | "fontSize" | "leading"}-out-of-range`
  | "unknown-font"
  | "leading-too-tight"
  | "text-too-narrow"
  | "text-too-short"
  | "booklet-sheets-out-of-range"
  | "unknown-paper"
  | "sheet-paper-out-of-range"
  | "booklet-paper-too-small"
  | "sheet-paper-too-small"
  | "unknown-sheet-place"
  | "sheet-offset-out-of-range"
  | "unknown-position"
  | "number-over-head";

/** What's wrong with the settings, as an error code; null when a book can be set with them. */
export function checkLayout({ format: f, fonts }: LayoutSettings): LayoutProblem | null {
  const values: [keyof typeof LAYOUT_LIMITS, number][] = [
    ["width", f.width],
    ["height", f.height],
    ["caliper", f.caliper],
    ["bleed", f.bleed],
    ...Object.values(f.margins).map((m): ["margin", number] => ["margin", m]),
    ["gutter", f.gutter],
    ["fontSize", f.fontSize],
    ["leading", f.leading],
  ];
  for (const [key, v] of values)
    if (!(v >= LAYOUT_LIMITS[key].min && v <= LAYOUT_LIMITS[key].max)) return `${key}-out-of-range`;
  if (!includes(FONTS.body, fonts.body) || !includes(FONTS.hebrew, fonts.hebrew))
    return "unknown-font";
  if (f.leading < f.fontSize) return "leading-too-tight";
  // A thick book's inner margin grows (`innerExtra`): leave room for the most it can.
  const inner = f.margins.inner + innerExtra(f, Number.POSITIVE_INFINITY);
  const column = (f.width - inner - f.margins.outer - f.gutter) / 2;
  if (column < Math.max(MIN_COLUMN_WIDTH, MIN_COLUMN_EMS * f.fontSize * MM_PER_POINT))
    return "text-too-narrow";
  if (f.height - f.margins.top - f.margins.bottom < MIN_TEXT_HEIGHT) return "text-too-short";
  const numbers = f.numbers ?? DEFAULT_NUMBERS;
  const head = f.head ?? DEFAULT_HEAD;
  if (!includes(NUMBER_POSITIONS, numbers) || !includes(HEAD_POSITIONS, head))
    return "unknown-position";
  // The running head is never where the page number goes.
  if (numbers === head) return "number-over-head";
  if (f.binding === "saddle" && f.booklet) {
    const { sheets } = f.booklet;
    if (!(Number.isInteger(sheets) && sheets >= BOOKLET_SHEETS.min && sheets <= BOOKLET_SHEETS.max))
      return "booklet-sheets-out-of-range";
    const problem = paperProblem(f.booklet);
    if (problem) return problem;
    if (!paperFits(f, f.booklet)) return "booklet-paper-too-small";
  }
  if (f.binding !== "saddle" && f.sheet) {
    const problem = paperProblem(f.sheet);
    if (problem) return problem;
    if (!leafFits(f, f.sheet)) return "sheet-paper-too-small";
  }
  return null;
}

/** What's wrong with a sheet's paper or the place on it, if anything. */
function paperProblem(sheet: LeafSheet): LayoutProblem | null {
  const { paper, width, height, at, offsetX = 0, offsetY = 0 } = sheet;
  // A named paper is its own size; a custom one is within the limits.
  const named = PAPER_SIZES.find((p) => p.id === paper);
  if (!named && paper !== "custom") return "unknown-paper";
  if (named && !(named.width === width && named.height === height)) return "unknown-paper";
  if (![width, height].every((v) => v >= SHEET_PAPER.min && v <= SHEET_PAPER.max))
    return "sheet-paper-out-of-range";
  if (at && !includes(SHEET_PLACES, at)) return "unknown-sheet-place";
  if (![offsetX, offsetY].every((v) => v >= SHEET_OFFSET.min && v <= SHEET_OFFSET.max))
    return "sheet-offset-out-of-range";
  return null;
}

const includes = (list: readonly string[], v: string): boolean => list.includes(v);

/** A narrow character's width, as a share of the text size: fewer than most, so more fit. */
const NARROW_CHARACTER = 0.4;

/**
 * More characters than a quick preview's two pages can hold with these settings: their text
 * area, both columns, filled with narrow characters line after line, and half as many again. A
 * quick preview sets at least this much of its book, so its pages are full.
 */
export function boostCharacters(f: Format): number {
  const width = f.width - f.margins.inner - f.margins.outer - f.gutter;
  const height = f.height - f.margins.top - f.margins.bottom;
  const perLine = width / (NARROW_CHARACTER * f.fontSize * MM_PER_POINT);
  const lines = height / (f.leading * MM_PER_POINT);
  return Math.ceil(2 * perLine * lines * 1.5);
}

/**
 * What changes how a built book is printed, not its text or preview (book-designer.md §6.6): the
 * binding, the paper's thickness, a saddle stitch's booklets and the sheets another binding's
 * pages are printed on. They're kept apart from the release's settings, and are changed after
 * it's built, so they don't make a new preview.
 */
export interface PrintSettings {
  readonly binding: Format["binding"];
  readonly caliper: number;
  readonly booklet?: Booklet;
  readonly sheet?: LeafSheet;
}

export const printOf = (f: Format): PrintSettings => ({
  binding: f.binding,
  caliper: f.caliper,
  ...(f.booklet ? { booklet: f.booklet } : {}),
  ...(f.sheet ? { sheet: f.sheet } : {}),
});

/**
 * The format with these print settings: the booklets only for a saddle stitch, the leaves' sheet
 * only for another binding.
 */
export function withPrint(f: Format, p: PrintSettings): Format {
  const { booklet: _booklet, sheet: _sheet, ...rest } = f;
  return {
    ...rest,
    binding: p.binding,
    caliper: p.caliper,
    ...(p.binding === "saddle" && p.booklet ? { booklet: p.booklet } : {}),
    ...(p.binding !== "saddle" && p.sheet ? { sheet: p.sheet } : {}),
  };
}

/**
 * Whether a binding widens the inside margin with the page count (`innerExtra`): the text is set
 * with it, so moving to or from one of these needs a new build; any other change of print
 * settings is only arranging again.
 */
export const marginsWiden = (binding: Format["binding"]): boolean =>
  binding === "perfect" || binding === "case";

/** Settings as they were kept, with the default for any option added since. */
export function layoutSettings(stored: {
  format?: Partial<Format>;
  fonts?: Partial<LayoutSettings["fonts"]>;
  content?: LooseChoice | undefined;
}): LayoutSettings {
  const content = contentChoice(stored.content);
  return {
    format: {
      ...DEFAULT_LAYOUT.format,
      ...stored.format,
      margins: { ...DEFAULT_LAYOUT.format.margins, ...stored.format?.margins },
    },
    fonts: { ...DEFAULT_LAYOUT.fonts, ...stored.fonts },
    ...(content ? { content } : {}),
  };
}

/**
 * The settings as canonical JSON, the same for the same settings whatever order their keys came
 * in: what a release's previews and build were made with, to tell when it has changed.
 */
export function settingsKey(settings: LayoutSettings): string {
  // The print settings (binding, paper thickness, booklets) aren't part of the key: they don't
  // change the preview (`PrintSettings`). Keyed as the defaults.
  const keyed = layoutSettings({
    ...settings,
    format: {
      ...settings.format,
      binding: DEFAULT_FORMAT.binding,
      caliper: DEFAULT_FORMAT.caliper,
    },
  });
  const { booklet: _booklet, sheet: _sheet, ...keyedFormat } = keyed.format;
  const sorted = (v: unknown): unknown =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sorted((v as Record<string, unknown>)[k])]),
        )
      : v;
  const full = { ...keyed, format: keyedFormat };
  // The positions are left out at their defaults, so settings made before they existed keep
  // their key.
  const { numbers, head, ...format } = full.format;
  return JSON.stringify(
    sorted({
      ...full,
      format: {
        ...format,
        ...(numbers && numbers !== DEFAULT_NUMBERS ? { numbers } : {}),
        ...(head && head !== DEFAULT_HEAD ? { head } : {}),
      },
    }),
  );
}
