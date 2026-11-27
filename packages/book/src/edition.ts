/**
 * A book's page and paper (book-designer.md §4): trim size, binding, paper thickness and color,
 * part of a release's print settings (`LayoutSettings`). The trim presets are the usual sizes;
 * any size within the limits is allowed. Pure.
 */

import type { Binding, Format } from "./book.ts";

export const BINDINGS = ["perfect", "case", "coil", "saddle"] as const satisfies readonly Binding[];

/** Trim sizes in mm (book-designer.md §4). */
export const TRIM_PRESETS = [
  { id: "152x229", width: 152, height: 229 },
  { id: "140x216", width: 140, height: 216 },
  { id: "127x203", width: 127, height: 203 },
  { id: "a5", width: 148, height: 210 },
  { id: "a4", width: 210, height: 297 },
] as const;

/** What a book's measurements may be, in mm (a page small enough to fold, big enough to bind). */
export const LIMITS = {
  width: { min: 80, max: 300 },
  height: { min: 120, max: 400 },
  caliper: { min: 0.02, max: 0.3 },
  bleed: { min: 0, max: 6 },
} as const;

/** A thick book needs more inner margin to open flat: this much more for every 100 pages. */
export const INNER_MM_PER_100_PAGES = 0.6;
/** The most the inner margin grows, in mm. */
export const INNER_EXTRA_MAX = 6;
/** The inner margin changes in steps of this, in mm, so the builds that find it settle. */
export const INNER_STEP = 0.5;

/**
 * How much wider the inner margin is than the format's, in mm, for a book of this many pages
 * (book-designer.md §4: the gutter widens with the page count). Only a bound book needs it: a
 * coil or a saddle stitch opens flat.
 */
export function innerExtra(format: Pick<Format, "binding">, pages: number): number {
  if (format.binding !== "perfect" && format.binding !== "case") return 0;
  const wanted = Math.min(INNER_EXTRA_MAX, (pages / 100) * INNER_MM_PER_100_PAGES);
  return Math.round(wanted / INNER_STEP) * INNER_STEP;
}
