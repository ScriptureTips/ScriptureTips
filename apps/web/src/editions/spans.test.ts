import { describe, expect, it } from "vitest";
import { canonicalSpans } from "./spans.ts";

describe("book-designer.md §5: the verses an edition's notes are looked up on", () => {
  it("cover a chapter's verses from first to last, whatever their order", () => {
    expect(canonicalSpans(["Gen.1.3", "Gen.1.1", "Gen.1.31", "Gen.1.2"])).toEqual([
      "Gen.1.1-Gen.1.31",
    ]);
  });

  it("name a single verse alone", () => {
    expect(canonicalSpans(["Joel.2.27"])).toEqual(["Joel.2.27"]);
  });

  it("keep each book's apart, and leave out what isn't a verse", () => {
    expect(canonicalSpans(["Dan.3.1", "PrAzar.1.1", "nonsense", "Dan.3.2"])).toEqual([
      "Dan.3.1-Dan.3.2",
      "PrAzar.1.1",
    ]);
  });

  it("are none for no verses", () => {
    expect(canonicalSpans([])).toEqual([]);
  });
});
