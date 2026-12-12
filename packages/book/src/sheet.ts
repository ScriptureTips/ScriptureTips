/**
 * Printing a book of single leaves (coil, perfect, case) on sheets of the user's paper
 * (book-designer.md §6.6; `booklets.typ`): a page to a side, placed where the user says. Pure.
 */

import { DEFAULT_PLACE, type Format, type SheetPlace } from "./book.ts";

type Sides = { readonly width: number; readonly height: number };

/** The most a printer compensation may move what's printed, either way, in mm. */
export const SHEET_OFFSET = { min: -50, max: 50 } as const;

/** Whether a page of this trim size fits on paper this size, either way round. */
export const leafFits = (format: Pick<Format, "width" | "height">, paper: Sides): boolean =>
  (paper.width >= format.width && paper.height >= format.height) ||
  (paper.height >= format.width && paper.width >= format.height);

/** The paper as it's printed: the way round it was given, turned when the page only fits so. */
export const leafPaper = (format: Pick<Format, "width" | "height">, paper: Sides): Sides =>
  paper.width >= format.width && paper.height >= format.height
    ? { width: paper.width, height: paper.height }
    : { width: paper.height, height: paper.width };

/**
 * A place as how far along the room left over the page goes, across and down: 0 against the left
 * or top edge, 0.5 in the middle, 1 against the right or bottom. For a sheet's front.
 */
export function placeAt(at: SheetPlace = DEFAULT_PLACE): { x: number; y: number } {
  const x = at.endsWith("left") ? 0 : at.endsWith("right") ? 1 : 0.5;
  const y = at.startsWith("top") ? 0 : at.startsWith("bottom") ? 1 : 0.5;
  return { x, y };
}
