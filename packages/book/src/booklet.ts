/**
 * Saddle-stitched books (book-designer.md §4): the interior padded with blank pages to a multiple
 * of 4, and its pages laid out two to a side on sheets of paper, a booklet of folded sheets at a
 * time, for printing on both sides, folding and stapling. Pure.
 */

import type { Booklet, Format } from "./book.ts";
import { PAPER_SIZES, type PaperId } from "./paper.ts";

/** What a custom sheet paper's sides may be, in mm. */
export const SHEET_PAPER = { min: 100, max: 1500 } as const;

/** How many sheets a booklet may have. */
export const BOOKLET_SHEETS = { min: 1, max: 25 } as const;

/** The sheets a booklet has unless the user chooses: 32 pages. */
export const DEFAULT_BOOKLET_SHEETS = 8;

/** A book's page count, with the blank pages that make it a multiple of 4. */
export const paddedPages = (pages: number): number => Math.ceil(pages / 4) * 4;

/**
 * Whether two pages of this trim size fit side by side on paper this size (either way round: it's
 * turned landscape).
 */
export function paperFits(
  format: Pick<Format, "width" | "height">,
  paper: { readonly width: number; readonly height: number },
): boolean {
  const long = Math.max(paper.width, paper.height);
  const short = Math.min(paper.width, paper.height);
  return long >= 2 * format.width && short >= format.height;
}

/** The smallest named paper two pages fit on side by side; null when none does. */
export function smallestPaper(format: Pick<Format, "width" | "height">): PaperId | null {
  const fits = PAPER_SIZES.filter((p) => paperFits(format, p));
  fits.sort((a, b) => a.width * a.height - b.width * b.height);
  return fits[0]?.id ?? null;
}

/** The booklet settings a saddle-stitched book is printed with: its own, or the defaults. */
export function bookletOf(format: Pick<Format, "width" | "height" | "booklet">): Booklet | null {
  if (format.booklet) return format.booklet;
  const paper = PAPER_SIZES.find((p) => p.id === smallestPaper(format));
  return paper
    ? { sheets: DEFAULT_BOOKLET_SHEETS, paper: paper.id, width: paper.width, height: paper.height }
    : null;
}

/** One side of a sheet: the pages on its left and right halves, numbered from 1. */
export interface SheetSide {
  /** Which booklet, sheet in it (from the outside) and side, each from 1. */
  readonly booklet: number;
  readonly sheet: number;
  readonly side: "front" | "back";
  readonly left: number;
  readonly right: number;
}

/**
 * Every sheet side in printing order: booklet by booklet, each sheet's front and then its back,
 * from the outermost sheet in. A book of `pages` (padded to a multiple of 4) is cut into booklets
 * of `sheets` sheets, the last taking what's left. In a booklet of n pages starting after page s,
 * sheet i (from 0) has s+n−2i and s+1+2i on its front, s+2+2i and s+n−1−2i on its back.
 */
export function sheetSides(pages: number, sheets: number): SheetSide[] {
  const total = paddedPages(pages);
  const per = sheets * 4;
  const sides: SheetSide[] = [];
  for (let start = 0, booklet = 1; start < total; start += per, booklet++) {
    const n = Math.min(per, total - start);
    for (let i = 0; i < n / 4; i++) {
      const sheet = i + 1;
      sides.push({
        booklet,
        sheet,
        side: "front",
        left: start + n - 2 * i,
        right: start + 1 + 2 * i,
      });
      sides.push({
        booklet,
        sheet,
        side: "back",
        left: start + 2 + 2 * i,
        right: start + n - 1 - 2 * i,
      });
    }
  }
  return sides;
}
