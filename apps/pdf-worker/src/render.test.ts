import { type Arrangement, type PageDesign, planBook } from "@scripturetips/book";
import { describe, expect, it } from "vitest";
import { type ArrangedDocument, stampPages } from "./render.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const GONE = "33333333-3333-4333-8333-333333333333";
/** The page design version the arrangement places. */
const VERSION = "44444444-4444-4444-8444-444444444444";
const documents: Record<string, ArrangedDocument> = {
  [ID]: { bytes: new Uint8Array(), type: "jpeg", pages: 1 },
};

/** The first picture page's design as stamp.json gets it. */
function stamped(design: PageDesign) {
  const arrangement: Arrangement = {
    fixed: {},
    inserts: [
      {
        id: "p",
        at: 0,
        leaves: 1,
        paper: { kind: "silk", gsm: 150 },
        anchor: null,
        pages: { "0": VERSION },
      },
    ],
  };
  const plan = planBook({ binding: "perfect", textPages: 2, sheets: 1, arrangement });
  const page = stampPages(plan, [], arrangement, documents, { [VERSION]: design })[0];
  return page && "design" in page ? page.design : undefined;
}

describe("a picture page's design for stamp.typ (book-designer.md §3.3, §6.6)", () => {
  it("gives a design of one document its file, fit, area and caption", () => {
    expect(
      stamped({
        document: ID,
        documentPage: 4,
        fit: "fill",
        area: "bleed",
        caption: "A caption",
      }),
    ).toEqual({ file: `doc-${ID}.jpg`, page: 1, fit: "fill", area: "bleed", caption: "A caption" });
  });

  it("carries a library map's credit line, for the page to print", () => {
    const credit = "Map © David P. Barrett, biblemapper.com";
    const design = {
      document: ID,
      documentPage: 1,
      fit: "fit",
      area: "margins",
      caption: "",
    } as const;
    const arrangement: Arrangement = {
      fixed: {},
      inserts: [
        {
          id: "p",
          at: 0,
          leaves: 1,
          paper: { kind: "silk", gsm: 150 },
          anchor: null,
          pages: { "0": VERSION },
        },
      ],
    };
    const plan = planBook({ binding: "perfect", textPages: 2, sheets: 1, arrangement });
    const page = stampPages(
      plan,
      [],
      arrangement,
      { [ID]: { bytes: new Uint8Array(), type: "jpeg", pages: 1, credit } },
      { [VERSION]: design },
    )[0];
    expect(page).toMatchObject({ design: { credits: [credit] } });
  });

  it("keeps the layers in order, names their files, and leaves a frame without its document empty", () => {
    const picture = {
      type: "image" as const,
      box: { x: 0, y: 0, w: 1, h: 1 },
      assetPage: 3,
      fit: "fit" as const,
      zoom: 2,
      focus: { x: 0, y: 1 },
    };
    const text = {
      type: "text" as const,
      id: "t",
      box: { x: 0.1, y: 0.1, w: 0.8, h: 0.1 },
      text: "#pagebreak()",
      size: 12,
      align: "justify" as const,
      bold: true,
      italic: false,
      color: "#ffffff",
    };
    const { assetPage: _, ...kept } = picture;
    expect(
      stamped({
        version: 1,
        layers: [
          { ...picture, id: "a", asset: ID },
          text,
          { ...picture, id: "b", asset: null },
          { ...picture, id: "c", asset: GONE },
        ],
      }),
    ).toEqual({
      layers: [
        { ...kept, file: `doc-${ID}.jpg`, page: 1 },
        text,
        { ...kept, file: null, page: 1 },
        { ...kept, file: null, page: 1 },
      ],
    });
  });

  it("gives a spread's two pages their halves, its credit on the right-hand one only (designer.md §5.1)", () => {
    const credit = "Map © David P. Barrett, biblemapper.com";
    const arrangement: Arrangement = {
      fixed: {},
      inserts: [
        {
          id: "p",
          at: 1,
          leaves: 2,
          paper: { kind: "silk", gsm: 150 },
          anchor: null,
          pages: { "1": VERSION },
        },
      ],
    };
    const design: PageDesign = {
      version: 1,
      layers: [
        {
          type: "image" as const,
          id: "a",
          box: { x: 0, y: 0, w: 1, h: 1 },
          asset: ID,
          assetPage: 1,
          fit: "fill" as const,
          zoom: 1,
          focus: { x: 0.5, y: 0.5 },
        },
      ],
    };
    const plan = planBook({ binding: "perfect", textPages: 2, sheets: 1, arrangement });
    const pages = stampPages(
      plan,
      [],
      arrangement,
      { [ID]: { bytes: new Uint8Array(), type: "jpeg", pages: 1, credit } },
      { [VERSION]: design },
      [VERSION],
      3,
    );
    const designs = pages.map((p) => ("design" in p ? p.design : undefined));
    // The insert's pages 0 to 3 follow the two text pages.
    expect(designs[2]).toBeNull();
    expect(designs[3]).toMatchObject({ spread: { half: "left", bleed: 3 } });
    expect(designs[3]).not.toHaveProperty("credits");
    expect(designs[4]).toMatchObject({ spread: { half: "right", bleed: 3 }, credits: [credit] });
    expect(designs[5]).toBeNull();
  });
});
