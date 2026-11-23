/**
 * An edition's format (book-designer.md §4): trim size, binding, paper thickness and color. The
 * trim presets are the usual sizes; any size within the limits is allowed. Pure.
 */

import type { Binding, Format } from "./book.ts";
import { DEFAULT_FORMAT } from "./describe.ts";

export const BINDINGS = ["perfect", "case", "coil", "saddle"] as const satisfies readonly Binding[];

/** Trim sizes in mm (book-designer.md §4). */
export const TRIM_PRESETS = [
  { id: "152x229", width: 152, height: 229 },
  { id: "140x216", width: 140, height: 216 },
  { id: "127x203", width: 127, height: 203 },
  { id: "a5", width: 148, height: 210 },
] as const;

/** What an edition's measurements may be, in mm (a page small enough to fold, big enough to bind). */
export const LIMITS = {
  width: { min: 80, max: 300 },
  height: { min: 120, max: 400 },
  caliper: { min: 0.02, max: 0.3 },
} as const;

/** The settings an edition holds. */
export interface EditionFormat {
  readonly width: number;
  readonly height: number;
  readonly binding: Binding;
  readonly caliper: number;
  readonly color: boolean;
}

/** A new edition's settings: the trial's 152 × 229 mm perfect-bound paperback. */
export const DEFAULT_EDITION: EditionFormat = {
  width: DEFAULT_FORMAT.width,
  height: DEFAULT_FORMAT.height,
  binding: DEFAULT_FORMAT.binding,
  caliper: DEFAULT_FORMAT.caliper,
  color: DEFAULT_FORMAT.color,
};

/** The book's format for an edition: its settings over the layout defaults. */
export const formatOf = (e: EditionFormat): Format => ({
  ...DEFAULT_FORMAT,
  width: e.width,
  height: e.height,
  binding: e.binding,
  caliper: e.caliper,
  color: e.color,
});
