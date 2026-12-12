/**
 * Where the page editor's *Full sheet* view draws pages on the sheet of paper (the owner,
 * 2026-12-10), as booklets.typ prints them. The printer compensation is left out: it is there to
 * make the printed sheet come out like this. Pure.
 */

import type { Build } from "./api.ts";
import type { Plan } from "./arrangement.ts";
import type { SheetPlace } from "./positions.ts";

/** One side of a sheet, in mm. */
export interface SheetSide {
  /** The paper the way round it's printed. */
  width: number;
  height: number;
  back: boolean;
  /** The pages on this side, left to right: its place in the book and its trim's top left. */
  pages: { index: number; x: number; y: number }[];
}

/** A place as how far along the room left over, across and down (packages/book `placeAt`). */
const along = (at: SheetPlace = "center") => ({
  x: at.endsWith("left") ? 0 : at.endsWith("right") ? 1 : 0.5,
  y: at.startsWith("top") ? 0 : at.startsWith("bottom") ? 1 : 0.5,
});

/**
 * The sheet side the book's page at `index` (from 0) prints on: a saddle stitch's booklet sheet
 * with the page beside it there, or another binding's sheet with the page alone. Null with no
 * sheet paper chosen (the print PDF's pages are then the book's own).
 */
export function sheetSide(
  print: Pick<Build["print"], "binding" | "booklet" | "sheet">,
  page: { width: number; height: number },
  plan: Pick<Plan, "booklets">,
  index: number,
): SheetSide | null {
  if (print.binding === "saddle") {
    const paper = print.booklet;
    if (!paper) return null;
    // A booklet's paper is turned landscape.
    const width = Math.max(paper.width, paper.height);
    const height = Math.min(paper.width, paper.height);
    const { x, y } = along(paper.at);
    for (const booklet of plan.booklets)
      for (const sheet of booklet.sheets)
        for (const back of [false, true]) {
          const side = back ? sheet.back : sheet.front;
          if (side.left !== index && side.right !== index) continue;
          // A back is mirrored across, to fall behind its front.
          const left = (width - 2 * page.width) * (back ? 1 - x : x);
          const top = (height - page.height) * y;
          return {
            width,
            height,
            back,
            pages: [
              { index: side.left, x: left, y: top },
              { index: side.right, x: left + page.width, y: top },
            ],
          };
        }
    return null;
  }
  const paper = print.sheet;
  if (!paper) return null;
  // As given, turned only when the page fits no other way (packages/book `leafPaper`).
  const asGiven = paper.width >= page.width && paper.height >= page.height;
  const width = asGiven ? paper.width : paper.height;
  const height = asGiven ? paper.height : paper.width;
  const { x, y } = along(paper.at);
  const back = index % 2 === 1;
  return {
    width,
    height,
    back,
    pages: [
      {
        index,
        x: (width - page.width) * (back ? 1 - x : x),
        y: (height - page.height) * y,
      },
    ],
  };
}
