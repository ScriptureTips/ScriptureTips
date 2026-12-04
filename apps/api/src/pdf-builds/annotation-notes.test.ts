import { describe, expect, it } from "vitest";
import { printedItems, withItems } from "./annotation-notes.ts";
import type { ContentCollection } from "./edition-content.service.ts";

const pinned = (verse: string, start: number, end: number, endVerse = verse) => ({
  in: "@compilation",
  compilation: "c",
  start: { verse, offset: start },
  end: { verse: endVerse, offset: end },
});

const collection = (
  id: string,
  annotations: ContentCollection["annotations"],
  links: ContentCollection["links"] = [],
): ContentCollection => ({ id, title: id, description: null, links, annotations });

const annotation = (
  id: string,
  start: string,
  body: string,
  quote: string | null = null,
  anchor: unknown = null,
) => ({ id, source: { start, end: start }, quote, anchor, body });

const verse = (canonical: string, content: unknown[], notes: object[] = []) => ({
  canonical: [canonical],
  content,
  notes,
});
const book = (verses: (ReturnType<typeof verse> & { chapter?: number; verse?: number })[]) => ({
  osis: "Gen",
  chapters: [{ verses }],
});

describe("book-designer.md §5.3: a release's annotations and links print as notes", () => {
  it("print an annotation's text, and a link's passage then its note, an item once", () => {
    const link = {
      id: "l",
      source: { start: "Gen.1.1", end: "Gen.1.1" },
      target: { start: "John.1.1", end: "John.1.3" },
      quote: null,
      anchor: null,
      relationshipType: null,
      note: "The  Word\nmade flesh",
    };
    const items = printedItems(
      [
        collection("a", [annotation("n", "Gen.1.2", "Light  first.")], [link]),
        collection("b", [annotation("n", "Gen.1.2", "Light first.")]),
      ],
      undefined,
      (c) => c.id ?? "",
    );
    expect(items.map((i) => [i.id, i.text])).toEqual([
      ["l", "John 1:1–3; The Word made flesh"],
      ["n", "Light first."],
    ]);
  });

  it("leave out the items the choice leaves out, by collection", () => {
    const items = printedItems(
      [collection("a", [annotation("x", "Gen.1.1", "X."), annotation("y", "Gen.1.1", "Y.")])],
      { annotations: { a: ["x"] } },
      (c) => c.id ?? "",
    );
    expect(items.map((i) => i.id)).toEqual(["y"]);
  });

  it("mark an item after its words, interleaved with the translator's notes", () => {
    const content = ["In the beginning God created", { type: "note", position: 0 }, " the earth."];
    const items = printedItems(
      [
        collection("a", [
          annotation("n", "Gen.1.1", "On God.", "beginning God", pinned("Gen.1.1", 7, 20)),
        ]),
      ],
      undefined,
      (c) => c.id ?? "",
    );
    const done = withItems(
      book([verse("Gen.1.1", content, [{ position: 0, body: ["TN"] }])]),
      items,
    );
    const v = done.chapters[0]?.verses[0];
    expect(v?.content).toEqual([
      "In the beginning God",
      { type: "note", position: 2_000_000 },
      " created",
      { type: "note", position: 0 },
      " the earth.",
    ]);
    expect(v?.notes).toEqual([
      { position: 0, body: ["TN"] },
      { position: 2_000_000, body: ["On God."] },
    ]);
  });

  it("choose, of the words' repeats in a verse, the one they were pinned at", () => {
    const items = printedItems(
      [collection("a", [annotation("n", "Gen.1.1", "Second.", "and", pinned("Gen.1.1", 8, 11))])],
      undefined,
      (c) => c.id ?? "",
    );
    const done = withItems(book([verse("Gen.1.1", ["A and B and C."])]), items);
    expect(done.chapters[0]?.verses[0]?.content).toEqual([
      "A and B and",
      { type: "note", position: 2_000_000 },
      " C.",
    ]);
  });

  it("mark words that run on into the next verse after their last part there", () => {
    const items = printedItems(
      [
        collection("a", [
          annotation(
            "n",
            "Gen.1.1",
            "Both.",
            "the earth. And the earth",
            pinned("Gen.1.1", 4, 13, "Gen.1.2"),
          ),
        ]),
      ],
      undefined,
      (c) => c.id ?? "",
    );
    const done = withItems(
      book([verse("Gen.1.1", ["God made the earth."]), verse("Gen.1.2", ["And the earth was."])]),
      items,
    );
    expect(done.chapters[0]?.verses[0]?.content).toEqual(["God made the earth."]);
    expect(done.chapters[0]?.verses[1]?.content).toEqual([
      "And the earth",
      { type: "note", position: 2_000_000 },
      " was.",
    ]);
  });

  it("mark an item whose words aren't found at its verse's end, before a paragraph opening the next", () => {
    const items = printedItems(
      [collection("a", [annotation("n", "Gen.1.1", "Gone.", "not here")])],
      undefined,
      (c) => c.id ?? "",
    );
    const done = withItems(
      book([verse("Gen.1.1", ["Words.", { type: "block", marker: "p" }])]),
      items,
    );
    expect(done.chapters[0]?.verses[0]?.content).toEqual([
      "Words.",
      { type: "note", position: 2_000_000 },
      { type: "block", marker: "p" },
    ]);
  });

  it("find an item's verse by its canonical verse, and skip one the book doesn't have", () => {
    const items = printedItems(
      [
        collection("a", [
          annotation("in", "Gen.1.2", "Here."),
          annotation("out", "Gen.9.9", "Not here."),
          annotation("other", "Exod.1.1", "Another book."),
        ]),
      ],
      undefined,
      (c) => c.id ?? "",
    );
    // A compilation numbered otherwise: its verse 1:3 stands for canonical 1:2.
    const done = withItems(
      book([{ ...verse("Gen.1.2", ["Words."]), chapter: 1, verse: 3 }]),
      items,
    );
    expect(done.chapters[0]?.verses[0]?.notes).toEqual([{ position: 2_000_000, body: ["Here."] }]);
  });
});
