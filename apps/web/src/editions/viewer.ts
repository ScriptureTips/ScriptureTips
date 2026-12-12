/**
 * The page viewer's one place in a book and what turning does from it (the owner, 2026-12-12:
 * one viewer for reading and designing, in place of the flip-through, the page editor's turning
 * and *Full sheet*'s own). Pure, and knows nothing of an arrangement: it takes the pages looked
 * through (a book, or a saddle stitch's booklet) in order, so the settings preview can use it too.
 */

/** Two pages as the book opens, or one page where it falls on its sheet (*Full sheet*). */
export type ViewerLayout = "facing" | "sheet";

/** A page as the viewer needs it. `spread`: its design runs across it and the next. */
export type ViewerPage =
  | { readonly kind: "text" | "blank" }
  | { readonly kind: "back"; readonly insert: string }
  | {
      readonly kind: "picture";
      readonly insert: string;
      readonly page: number;
      readonly spread?: boolean;
    };

/** The pair of facing pages holding the page at `index`: the first is alone, at the right. */
const leafOf = (index: number) => Math.floor((index + 1) / 2);
/** The first page is a right-hand one. */
const isRight = (index: number) => index % 2 === 0;

/** The first page of the spread holding `index`, or `index` itself. */
export function stopAt(pages: readonly ViewerPage[], index: number): number {
  const before = pages[index - 1];
  return before?.kind === "picture" && before.spread ? index - 1 : index;
}

/** The pages on screen: left and right (null where none), or the one on its sheet. */
export function shownAt(
  pages: readonly ViewerPage[],
  index: number,
  layout: ViewerLayout,
): (number | null)[] {
  if (layout === "sheet") return [index];
  const right = 2 * leafOf(index);
  return [right > 0 ? right - 1 : null, right < pages.length ? right : null];
}

/** The picture page (or an insert's empty back) designed at `index`; null on text and blank. */
export function designAt(
  pages: readonly ViewerPage[],
  index: number,
): { readonly insert: string; readonly page: number | "back" } | null {
  const page = pages[stopAt(pages, index)];
  if (page?.kind === "picture") return { insert: page.insert, page: page.page };
  return page?.kind === "back" ? { insert: page.insert, page: "back" } : null;
}

/**
 * Where *Previous* (-1) or *Next* (1) goes; null at an end. On a sheet, one page, a spread's two
 * as one. Facing, the next pair, resting on its picture page: the one on the side being looked at
 * if both are, so a design isn't left for the page opposite.
 */
export function turn(
  pages: readonly ViewerPage[],
  index: number,
  layout: ViewerLayout,
  by: -1 | 1,
): number | null {
  const here = stopAt(pages, index);
  if (layout === "sheet") {
    const page = pages[here];
    const step = by > 0 && page?.kind === "picture" && page.spread ? 2 : by;
    const to = here + step;
    return to < 0 || to >= pages.length ? null : stopAt(pages, to);
  }
  const leaf = leafOf(index) + by;
  if (leaf < 0 || leaf > leafOf(pages.length - 1)) return null;
  const sides = shownAt(pages, 2 * leaf, "facing").filter((i): i is number => i !== null);
  const same = sides.find((i) => isRight(i) === isRight(index));
  const picture = [same, ...sides].find((i) => i !== undefined && pages[i]?.kind === "picture");
  const to = picture ?? same ?? sides[0];
  if (to === undefined) return null;
  // A spread whose halves no longer face each other keeps its place here: going to its first
  // page would leave this pair out.
  const stop = stopAt(pages, to);
  return leafOf(stop) === leaf ? stop : to;
}
