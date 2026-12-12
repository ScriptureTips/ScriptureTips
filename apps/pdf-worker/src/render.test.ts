import { type Arrangement, type PageDesign, planBook } from "@scripturetips/book";
import { borderSvg } from "@scripturetips/designer";
import { describe, expect, it } from "vitest";
import { type ArrangedDocument, stampPages } from "./render.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const GONE = "33333333-3333-4333-8333-333333333333";
const documents: Record<string, ArrangedDocument> = {
  [ID]: { bytes: new Uint8Array(), type: "jpeg", pages: 1 },
};

/** The arrangement with its insert's pages designed, and the spreads among them. */
const placed = (
  arrangement: Arrangement,
  designs: Record<string, PageDesign>,
  spreads?: number[],
): Arrangement => ({
  ...arrangement,
  inserts: arrangement.inserts.map((i) => ({ ...i, designs, ...(spreads ? { spreads } : {}) })),
});

/** The first picture page's design as stamp.json gets it. */
function stamped(design: PageDesign) {
  const arrangement: Arrangement = {
    fixed: {},
    inserts: [
      {
        id: "p",
        after: 0,
        leaves: 1,
        paper: { kind: "silk", gsm: 150 },
        anchor: null,
      },
    ],
  };
  const plan = planBook({ binding: "perfect", textPages: 2, sheets: 1, arrangement });
  const page = stampPages(plan, [], placed(arrangement, { "0": design }), documents)[0];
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

  it("draws a border as the designer does, its thickness in points against the 148 mm page", () => {
    const border = {
      type: "border",
      id: "f",
      box: { x: 0.1, y: 0.1, w: 0.5, h: 0.25 },
      style: "line",
      color: "#1a3d6b",
      weight: 2,
      background: "#ffffff",
      opacity: 0.5,
      rotation: 10,
    } as const;
    const design = stamped({ version: 1, layers: [border] });
    const layer = design && "layers" in design ? design.layers[0] : undefined;
    expect(layer).toEqual({
      type: "border",
      box: border.box,
      rotation: 10,
      svg: borderSvg(border, 74, 52.5, 25.4 / 72),
    });
    // 74 × 52.5 mm, a 2 pt (0.706 mm) line.
    expect(layer && "svg" in layer ? layer.svg : "").toContain('viewBox="0 0 74 52.5"');
    expect(layer && "svg" in layer ? layer.svg : "").toContain('stroke-width="0.706"');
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
          after: 0,
          leaves: 1,
          paper: { kind: "silk", gsm: 150 },
          anchor: null,
        },
      ],
    };
    const plan = planBook({ binding: "perfect", textPages: 2, sheets: 1, arrangement });
    const page = stampPages(plan, [], placed(arrangement, { "0": design }), {
      [ID]: { bytes: new Uint8Array(), type: "jpeg", pages: 1, credit },
    })[0];
    expect(page).toMatchObject({ design: { credits: [credit] } });
  });

  it("draws the empty page before an insert's pictures with its design and its credit (§6.6)", () => {
    const credit = "Map © David P. Barrett, biblemapper.com";
    const back = {
      document: ID,
      documentPage: 1,
      fit: "fit",
      area: "margins",
      caption: "",
    } as const;
    const arrangement: Arrangement = {
      fixed: {},
      inserts: [
        { id: "p", after: 1, leaves: 1, paper: { kind: "silk", gsm: 150 }, anchor: null, back },
      ],
    };
    const plan = planBook({ binding: "perfect", textPages: 2, sheets: 1, arrangement });
    const page = stampPages(plan, [], arrangement, {
      [ID]: { bytes: new Uint8Array(), type: "jpeg", pages: 1, credit },
    })[1];
    expect(page).toMatchObject({ kind: "back", design: { credits: [credit], fit: "fit" } });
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
          after: 2,
          leaves: 2,
          paper: { kind: "silk", gsm: 150 },
          anchor: null,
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
      placed(arrangement, { "1": design }, [1]),
      { [ID]: { bytes: new Uint8Array(), type: "jpeg", pages: 1, credit } },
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

  it("draws a border across a spread against both pages and their inner bleeds (designer.md §5.1)", () => {
    const arrangement: Arrangement = {
      fixed: {},
      inserts: [
        {
          id: "p",
          after: 2,
          leaves: 2,
          paper: { kind: "silk", gsm: 150 },
          anchor: null,
        },
      ],
    };
    const border = {
      type: "border",
      id: "f",
      box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 },
      style: "greek",
      color: "#333333",
      weight: 1.5,
      background: null,
      opacity: 1,
    } as const;
    const plan = planBook({ binding: "perfect", textPages: 2, sheets: 1, arrangement });
    const pages = stampPages(
      plan,
      [],
      placed(arrangement, { "1": { version: 1, layers: [border] } }, [1]),
      documents,
      3,
      { width: 148, height: 210 },
    );
    // Two 148 mm pages and two 3 mm bleeds: 302 mm across, 210 down.
    const svg = borderSvg(border, 151, 105, 25.4 / 72);
    for (const page of [pages[3], pages[4]]) {
      const design = page && "design" in page ? page.design : undefined;
      expect(design && "layers" in design ? design.layers[0] : undefined).toMatchObject({ svg });
    }
  });
});
