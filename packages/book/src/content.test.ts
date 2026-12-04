import { describe, expect, it } from "vitest";
import {
  bookOrder,
  chosenBook,
  contentChoice,
  noteFrom,
  OWN_NOTES,
  printsBook,
  withinRelease,
} from "./content.ts";

const byAbbreviation = new Map([["NET", "net"]]);

const verse = (notes: unknown[]) => ({ source: "kjv", notes, content: [] as unknown[] });

describe("book-designer.md §8: the Content tool's choice", () => {
  it("is undefined when nothing is left out, and in one order otherwise", () => {
    expect(contentChoice(undefined)).toBeUndefined();
    expect(contentChoice({ books: [], notes: { kjv: [] }, annotations: {} })).toBeUndefined();
    expect(contentChoice({ notes: { net: ["John", "Gen", "John"] }, books: ["Ruth"] })).toEqual({
      books: ["Ruth"],
      notes: { net: ["Gen", "John"] },
    });
  });

  it("keeps only what the release holds", () => {
    const held = {
      books: ["Gen", "Ruth"],
      notes: { kjv: ["Gen"] },
      annotations: { c1: ["a", "b"] },
    };
    expect(
      withinRelease(
        {
          books: ["Ruth", "Jude"],
          notes: { kjv: ["Gen", "John"], net: ["Gen"] },
          annotations: { c1: ["b", "z"], c2: ["a"] },
        },
        held,
      ),
    ).toEqual({ books: ["Ruth"], notes: { kjv: ["Gen"] }, annotations: { c1: ["b"] } });
  });

  it("keeps the books' order as sorted, without repeats, and only when it isn't the release's", () => {
    expect(contentChoice({ order: ["Ruth", "Gen", "Ruth"] })).toEqual({ order: ["Ruth", "Gen"] });
    const held = { books: ["Gen", "Ruth", "Jonah"], notes: {}, annotations: {} };
    expect(withinRelease({ order: ["Jonah", "Jude", "Gen", "Ruth"] }, held)).toEqual({
      order: ["Jonah", "Gen", "Ruth"],
    });
    // Those it doesn't name follow in the release's order; its own order is no order.
    expect(withinRelease({ order: ["Ruth"] }, held)).toEqual({ order: ["Ruth", "Gen", "Jonah"] });
    expect(withinRelease({ order: ["Gen", "Ruth", "Jonah"] }, held)).toBeUndefined();
  });

  it("prints the books in the order chosen, or the release's", () => {
    const books = ["Gen", "Ruth", "Jonah"];
    expect(bookOrder(undefined, books)).toEqual(books);
    expect(bookOrder({ order: ["Jonah", "Gen"] }, books)).toEqual(["Jonah", "Gen", "Ruth"]);
    expect(bookOrder({ order: ["Jude", "Ruth"] }, books)).toEqual(["Ruth", "Gen", "Jonah"]);
  });

  it("leaves a book out", () => {
    expect(printsBook({ books: ["Ruth"] }, "Ruth")).toBe(false);
    expect(printsBook({ books: ["Ruth"] }, "Gen")).toBe(true);
    expect(printsBook(undefined, "Ruth")).toBe(true);
  });

  it("tells which translation a note is from", () => {
    const v = verse([]);
    expect(noteFrom(v, { position: 1 }, byAbbreviation)).toBe("kjv");
    expect(noteFrom(v, { position: 1, origin: "modified" }, byAbbreviation)).toBe("kjv");
    expect(noteFrom(v, { position: 1, origin: "own" }, byAbbreviation)).toBe(OWN_NOTES);
    expect(noteFrom(v, { position: 1, from: "NET" }, byAbbreviation)).toBe("net");
  });

  it("takes a translation's notes out of the books chosen, and only those", () => {
    const notes = [
      { position: 1 },
      { position: 2, origin: "own" },
      { position: 1_000_000, from: "NET" },
    ];
    const book = (osis: string) => ({ osis, chapters: [{ chapter: 1, verses: [verse(notes)] }] });
    const choice = { notes: { net: ["Ruth"], kjv: ["Ruth", "Jude"] } };
    expect(chosenBook(book("Ruth"), choice, byAbbreviation).chapters[0]?.verses[0]?.notes).toEqual([
      { position: 2, origin: "own" },
    ]);
    expect(chosenBook(book("Gen"), choice, byAbbreviation)).toEqual(book("Gen"));
  });
});
