import { describe, expect, it } from "vitest";
import { designAt, shownAt, turn, type ViewerPage } from "./viewer.ts";

const text: ViewerPage = { kind: "text" };
const pic = (insert: string, page: number, spread = false): ViewerPage => ({
  kind: "picture",
  insert,
  page,
  ...(spread ? { spread } : {}),
});

// The owner's case (2026-12-12): after Genesis, a leaf of pictures, then two leaves whose second
// and third pages face each other as a spread.
const book = [
  text,
  text,
  text,
  text,
  pic("a", 0),
  pic("a", 1),
  pic("b", 0),
  pic("b", 1, true),
  pic("b", 2),
  pic("b", 3),
  text,
];

/** Every place turned to from `from`, one way. */
const walk = (from: number, layout: "facing" | "sheet", by: -1 | 1) => {
  const seen = [from];
  for (let at = turn(book, from, layout, by); at !== null; at = turn(book, at, layout, by))
    seen.push(at);
  return seen;
};

describe("the page viewer's turning (the owner, 2026-12-12)", () => {
  it("shows facing pages as the book opens, the first alone at the right", () => {
    expect(shownAt(book, 0, "facing")).toEqual([null, 0]);
    expect(shownAt(book, 5, "facing")).toEqual([5, 6]);
    expect(shownAt(book, 10, "facing")).toEqual([9, 10]);
    expect(shownAt(book, 5, "sheet")).toEqual([5]);
  });

  it("skips no pair, turning facing pages, text and pictures alike", () => {
    const pairs = (at: number[]) => at.map((i) => shownAt(book, i, "facing")[0] ?? "first");
    expect(pairs(walk(0, "facing", 1))).toEqual(["first", 1, 3, 5, 7, 9]);
    expect(pairs(walk(10, "facing", -1))).toEqual([9, 7, 5, 3, 1, "first"]);
  });

  it("turns a page at a time on sheets, a spread as one", () => {
    expect(walk(0, "sheet", 1)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 9, 10]);
    expect(walk(10, "sheet", -1)).toEqual([10, 9, 7, 6, 5, 4, 3, 2, 1, 0]);
  });

  it("designs the picture page turned to, none on text", () => {
    expect(designAt(book, 0)).toBeNull();
    // Either half of a spread is its first page.
    expect(designAt(book, 8)).toEqual({ insert: "b", page: 1 });
    expect(designAt([text, { kind: "back", insert: "a" }], 1)).toEqual({
      insert: "a",
      page: "back",
    });
  });

  it("leaves no pair out where a spread's halves no longer face", () => {
    const split = [text, text, pic("c", 0, true), pic("c", 1), text, text, text];
    // Back from the end: the pair holding the spread's second half is still stopped at.
    const at = turn(split, 6, "facing", -1);
    expect(shownAt(split, at ?? 0, "facing")).toEqual([3, 4]);
  });
});
