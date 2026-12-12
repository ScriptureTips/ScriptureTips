import { describe, expect, it } from "vitest";
import { countWords } from "./words.ts";

describe("countWords: references as one word", () => {
  it("counts runs with a letter or a number", () => {
    expect(countWords("In the beginning — God created 2 lights.")).toBe(7);
    expect(countWords("  ")).toBe(0);
  });

  it("counts a reference as one word, however many parts it has", () => {
    expect(countWords("John 3:16")).toBe(1);
    expect(countWords("See 1 Corinthians 13:4-7 for love.")).toBe(4);
    expect(countWords("Compare Psalm 23 with Ps 91")).toBe(4);
  });

  it("counts each reference of a list as a word of its own", () => {
    expect(countWords("Gen 1:1; John 1:1")).toBe(2);
  });

  it("counts what's shaped like a reference as one word, as translator's notes write them", () => {
    // Read by no reader: other books, other numberings, common-word abbreviations, Roman chapters.
    expect(countWords("1 Enoch 1:9")).toBe(1);
    expect(countWords("See Is 1:4.")).toBe(2);
    expect(countWords("Zechariah 1:18–2:17")).toBe(1);
    expect(countWords("Ezra iv. 7.")).toBe(1);
    expect(countWords("Neh. viii. 1.")).toBe(1);
    expect(countWords("Deuteronomy 32:43 LXX")).toBe(2);
    expect(countWords("John 99:1 is no verse")).toBe(4);
  });

  it("leaves numbers and names that aren't references alone", () => {
    expect(countWords("at 3:00 the King came")).toBe(5);
    expect(countWords("Moses was 120 years old")).toBe(5);
  });
});
