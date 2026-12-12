/**
 * Where the page number and running head go, and where on its sheet a page is printed, apart from
 * `api.ts` (it reads the request's cookies, so client components import only its types).
 */

/** Where the page number goes (packages/book `NUMBER_POSITIONS`). */
export const NUMBER_POSITIONS = [
  "top-outer",
  "top-center",
  "bottom-center",
  "bottom-outer",
] as const;
export type NumberPosition = (typeof NUMBER_POSITIONS)[number];
/** Where the running head goes (packages/book `HEAD_POSITIONS`). */
export const HEAD_POSITIONS = ["top-center", "top-outer"] as const;
export type HeadPosition = (typeof HEAD_POSITIONS)[number];
/** Where on its sheet of paper a page is printed, on the front (packages/book `SHEET_PLACES`). */
export const SHEET_PLACES = [
  "top-left",
  "top-center",
  "top-right",
  "middle-left",
  "center",
  "middle-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
] as const;
export type SheetPlace = (typeof SHEET_PLACES)[number];
