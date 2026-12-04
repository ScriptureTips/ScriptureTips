import { describe, expect, it } from "vitest";
import { addNotes, withEditionNotes } from "./translator-notes.ts";

const verse = (canonical: string, source: string | undefined, notes: object[] = []) => ({
  ...(source ? { source } : {}),
  canonical: [canonical],
  content: ["Words.", { type: "block", marker: "p" }],
  notes,
});
const own = { position: 1, origin: "own", body: ["Mine."] };
const theirs = { position: 0, body: ["Theirs."] };
const reworded = { position: 2, origin: "modified", body: ["Theirs, reworded."] };
const other = (canonical: string, text: string) => ({
  from: "BSB",
  canonical: [canonical],
  kind: "footnote",
  category: null,
  body: [text],
});

describe("domain-model §2.6: the translator's notes an edition has", () => {
  it("keep a source's notes, reworded ones too, only where it's included", () => {
    const verses = [verse("Gen.1.1", "leb", [theirs, own, reworded])];
    expect(withEditionNotes(verses, new Set(["leb"]), [])[0]?.notes).toEqual([
      theirs,
      own,
      reworded,
    ]);
    expect(withEditionNotes(verses, new Set(), [])[0]?.notes).toEqual([own]);
  });

  it("keep only the compilation's own notes on the user's own wording", () => {
    const verses = [verse("Gen.1.1", undefined, [own, reworded])];
    expect(withEditionNotes(verses, new Set(["leb"]), [])[0]?.notes).toEqual([own]);
  });

  it("add another translation's notes once, marked at the end of the verse's words", () => {
    const verses = [verse("Gen.1.1", "leb"), verse("Gen.1.2", "leb")];
    const done = withEditionNotes(verses, new Set(), [
      other("Gen.1.2", "On two."),
      other("Gen.9.9", "Not here."),
    ]);
    expect(done[0]?.notes).toEqual([]);
    expect(done[1]?.notes).toMatchObject([{ from: "BSB", body: ["On two."] }]);
    const position = (done[1]?.notes as { position: number }[] | undefined)?.[0]?.position;
    expect(done[1]?.content).toEqual([
      "Words.",
      { type: "note", position },
      { type: "block", marker: "p" },
    ]);
  });
});

describe("book-designer.md §8: notes imported into a release from another translation", () => {
  it("are added to the first verse they're on, numbered past the notes it has, which stay", () => {
    const verses = [
      verse("Gen.1.1", "leb", [theirs, own, { position: 1_000_000, from: "NET", body: ["Net."] }]),
      verse("Gen.1.2", "leb"),
    ];
    const { verses: out, added } = addNotes(verses, [
      other("Gen.1.1", "First."),
      other("Gen.1.3", "Not here."),
    ]);
    expect(added).toBe(1);
    expect(out[0]?.notes).toHaveLength(4);
    expect(out[0]?.notes[3]).toMatchObject({ position: 1_000_001, from: "BSB", body: ["First."] });
    // Marked at the end of the verse's words, before the paragraph that ends it.
    expect(out[0]?.content).toEqual([
      "Words.",
      { type: "note", position: 1_000_001 },
      { type: "block", marker: "p" },
    ]);
    expect(out[1]).toBe(verses[1]);
  });
});
