import { describe, expect, it } from "vitest";
import {
  checkDesign,
  DEFAULT_LIMITS,
  designAssets,
  EMPTY_DESIGN,
  type ImageLayer,
  sameDesign,
} from "./format.ts";
import { drawnPicture } from "./geometry.ts";

const image: ImageLayer = {
  type: "image",
  id: "a",
  box: { x: 0, y: 0, w: 1, h: 1 },
  asset: "00000000-0000-0000-0000-000000000001",
  assetPage: 1,
  fit: "fill",
  zoom: 1,
  focus: { x: 0.5, y: 0.5 },
};
const text = {
  type: "text",
  id: "t",
  box: { x: 0.1, y: 0.1, w: 0.8, h: 0.1 },
  text: "Heading",
  size: 20,
  align: "center",
  bold: true,
  italic: false,
  color: "#000000",
} as const;
const design = (...layers: unknown[]) => ({ version: 1, layers });

describe("designer §3: the format", () => {
  it("takes a design of this version, and lists the assets it places once each", () => {
    const d = design(image, text, { ...image, id: "b" });
    expect(checkDesign(d)).toEqual(d);
    expect(designAssets(design(image, text, { ...image, id: "b" }) as never)).toEqual([
      image.asset,
    ]);
  });

  it("refuses another version, repeated IDs and values out of bounds", () => {
    expect(checkDesign({ layers: [image] })).toBeNull();
    expect(checkDesign({ version: 2, layers: [image] })).toBeNull();
    expect(checkDesign(design(image, image))).toBeNull();
    expect(checkDesign(design({ ...image, zoom: 0.5 }))).toBeNull();
    expect(checkDesign(design({ ...text, text: "a\0b" }))).toBeNull();
    // The 1.8.0 drafts' names are not this format.
    expect(checkDesign({ version: 1, elements: [image] })).toBeNull();
    expect(checkDesign(design({ ...image, type: undefined, kind: "image" }))).toBeNull();
  });

  it("compares designs whatever order their keys came back in", () => {
    expect(sameDesign({ layers: [], version: 1 } as never, EMPTY_DESIGN)).toBe(true);
    // The same layer with its keys the other way round.
    const turned = Object.fromEntries(
      Object.entries({ ...image, box: { h: 1, w: 1, y: 0, x: 0 } }).reverse(),
    );
    expect(sameDesign(design(turned) as never, design(image) as never)).toBe(true);
    expect(sameDesign(design({ ...image, zoom: 2 }) as never, design(image) as never)).toBe(false);
  });

  it("drops what it doesn't know, and a rotation of 0", () => {
    expect(checkDesign(design({ ...image, extra: 1, rotation: 0 }))).toEqual(design(image));
  });

  it("keeps to the host's limits: layers, text, types, rotation, asset references", () => {
    const bible = {
      ...DEFAULT_LIMITS,
      maxLayers: 1,
      maxText: 3,
      types: ["image"] as const,
      properties: [],
      asset: /^[0-9a-f-]{36}$/,
    };
    expect(checkDesign(design(image), bible)).toEqual(design(image));
    expect(checkDesign(design(image, { ...image, id: "b" }), bible)).toBeNull();
    expect(checkDesign(design(text), bible)).toBeNull();
    expect(checkDesign(design({ ...image, rotation: 90 }), bible)).toBeNull();
    expect(checkDesign(design({ ...image, asset: "x" }), bible)).toBeNull();
    expect(
      checkDesign(design({ ...text, text: "four" }), { ...bible, types: ["text"] }),
    ).toBeNull();
  });

  it("takes a border of a known style, with a color and thickness in range, and a background or none", () => {
    const border = {
      type: "border",
      id: "f",
      box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
      style: "certificate",
      color: "#9a7b2f",
      weight: 1.5,
      background: null,
      opacity: 1,
    };
    expect(checkDesign(design(border))).toEqual(design(border));
    expect(checkDesign(design({ ...border, background: "#ffffff", opacity: 0.4 }))).toEqual(
      design({ ...border, background: "#ffffff", opacity: 0.4 }),
    );
    expect(checkDesign(design({ ...border, style: "wavy" }))).toBeNull();
    expect(checkDesign(design({ ...border, color: "red" }))).toBeNull();
    expect(checkDesign(design({ ...border, background: "url(x)" }))).toBeNull();
    expect(checkDesign(design({ ...border, weight: 0.1 }))).toBeNull();
    expect(checkDesign(design({ ...border, weight: 13 }))).toBeNull();
    expect(checkDesign(design({ ...border, opacity: 1.5 }))).toBeNull();
    expect(checkDesign(design(border), { ...DEFAULT_LIMITS, types: ["image", "text"] })).toBeNull();
  });

  it("takes a picture's stretch within its limits where the host allows it, dropping 1", () => {
    expect(checkDesign(design({ ...image, stretch: 1.5 }))?.layers[0]).toMatchObject({
      stretch: 1.5,
    });
    expect(checkDesign(design({ ...image, stretch: 1 }))).toEqual(design(image));
    expect(checkDesign(design({ ...image, stretch: 0.01 }))).toBeNull();
    expect(checkDesign(design({ ...image, stretch: 21 }))).toBeNull();
    expect(
      checkDesign(design({ ...image, stretch: 2 }), {
        ...DEFAULT_LIMITS,
        properties: ["rotation"],
      }),
    ).toBeNull();
  });

  it("takes a rotation from 0 up to 360 where the host allows it", () => {
    expect(checkDesign(design({ ...image, rotation: 12.5 }))?.layers[0]).toMatchObject({
      rotation: 12.5,
    });
    expect(checkDesign(design({ ...image, rotation: 360 }))).toBeNull();
    expect(checkDesign(design({ ...image, rotation: -1 }))).toBeNull();
  });
});

describe("designer §3: crop, zoom and position", () => {
  const frame = { width: 100, height: 100 };
  const wide = { width: 200, height: 100 };

  it("covers the frame, cropping what falls outside, at the part in focus", () => {
    expect(drawnPicture(frame, wide, image)).toEqual({ width: 200, height: 100, x: -50, y: 0 });
    expect(drawnPicture(frame, wide, { ...image, focus: { x: 1, y: 0 } }).x).toBe(-100);
  });

  it("draws a stretched picture as a picture of its stretched shape", () => {
    // Half as wide: a square, covering the frame exactly.
    expect(drawnPicture(frame, wide, { ...image, stretch: 0.5 })).toEqual({
      width: 100,
      height: 100,
      x: 0,
      y: 0,
    });
    // A frame twice as wide with the picture stretched alike: the same picture, twice as wide.
    expect(
      drawnPicture({ width: 200, height: 100 }, wide, { ...image, fit: "fit", stretch: 2 }),
    ).toEqual({ width: 200, height: 50, x: 0, y: 25 });
  });

  it("shows the whole picture when fitted, and zooms from there", () => {
    const fitted = { ...image, fit: "fit" as const };
    expect(drawnPicture(frame, wide, fitted)).toEqual({ width: 100, height: 50, x: 0, y: 25 });
    expect(drawnPicture(frame, wide, { ...fitted, zoom: 2 }).width).toBe(200);
  });
});
