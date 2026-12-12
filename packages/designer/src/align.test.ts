import { describe, expect, it } from "vitest";
import { alignLayers, drawnBox, matchSize, PAGE, printArea, spreadLayers } from "./align.ts";
import type { Box, Layer } from "./format.ts";

const square = { width: 100, height: 100 };
const layer = (id: string, box: Box, rotation?: number): Layer =>
  ({
    type: "border",
    id,
    box,
    style: "line",
    color: "#000000",
    weight: 1,
    background: null,
    opacity: 1,
    ...(rotation ? { rotation } : {}),
  }) as Layer;

const a = layer("a", { x: 0.1, y: 0.1, w: 0.2, h: 0.1 });
const b = layer("b", { x: 0.5, y: 0.3, w: 0.1, h: 0.2 });
const c = layer("c", { x: 0.3, y: 0.6, w: 0.3, h: 0.1 });
const boxOf = (m: Box | { box: Box }) => ("box" in m ? m.box : m);
const xs = (moves: [string, Box | { box: Box }][]) =>
  Object.fromEntries(moves.map(([id, m]) => [id, boxOf(m).x]));
const ys = (moves: [string, Box | { box: Box }][]) =>
  Object.fromEntries(moves.map(([id, m]) => [id, boxOf(m).y]));

describe("designer §7: aligning layers", () => {
  it("lines each up with the page's left edge, center or right edge", () => {
    expect(xs(alignLayers([a, b], square, "x", "start", "page", "each"))).toEqual({ a: 0, b: 0 });
    expect(xs(alignLayers([a, b], square, "x", "center", "page", "each"))).toEqual({
      a: 0.4,
      b: 0.45,
    });
    expect(xs(alignLayers([a, b], square, "x", "end", "page", "each"))).toEqual({ a: 0.8, b: 0.9 });
  });

  it("lines up with the print area inside the margins, not the paper (the owner's correction, 2026-12-08)", () => {
    // A right-hand page: the inside margin wider than the outside, so the area sits to the right.
    const area = printArea([{ x: 0.2, y: 0.1, w: 0.7, h: 0.8 }]);
    expect(xs(alignLayers([a], square, "x", "center", "area", "each", area))).toEqual({ a: 0.45 });
    expect(xs(alignLayers([a], square, "x", "start", "area", "each", area))).toEqual({ a: 0.2 });
    expect(ys(alignLayers([b], square, "y", "end", "area", "each", area))).toEqual({ b: 0.7 });
    // Spread evenly across it: equal gaps from the area's edges.
    const spread = spreadLayers([a, b], square, "x", "evenly", "area", "group", "keep", area);
    const { a: left } = xs(spread);
    expect(left).toBeCloseTo(0.3333, 4);
    // On a spread, the box round both pages' areas; none drawn, the whole canvas.
    expect(
      printArea([
        { x: 0.05, y: 0.1, w: 0.4, h: 0.8 },
        { x: 0.55, y: 0.1, w: 0.4, h: 0.8 },
      ]),
    ).toEqual({ x: 0.05, y: 0.1, w: 0.9, h: 0.8 });
    expect(printArea([])).toEqual(PAGE);
  });

  it("lines up with the whole page too, ignoring the print area (the owner, 2026-12-12)", () => {
    const area = printArea([{ x: 0.2, y: 0.1, w: 0.7, h: 0.8 }]);
    // The same layer, 0.2 wide: the paper's middle is 0.4 across, the area's 0.45.
    expect(xs(alignLayers([a], square, "x", "center", "page", "each", area))).toEqual({ a: 0.4 });
    expect(xs(alignLayers([a], square, "x", "start", "page", "each", area))).toEqual({ a: 0 });
    expect(xs(alignLayers([a], square, "x", "start", "area", "each", area))).toEqual({ a: 0.2 });
  });

  it("moves them as one block, keeping their places to each other", () => {
    // The block round a and c is 0.1 to 0.6 across: its right edge to the page's.
    expect(xs(alignLayers([a, c], square, "x", "end", "page", "group"))).toEqual({
      a: 0.5,
      c: 0.7,
    });
    // a and b are 0.1 to 0.5 down: its center to the page's (0.5).
    expect(ys(alignLayers([a, b], square, "y", "center", "page", "group"))).toEqual({
      a: 0.3,
      b: 0.5,
    });
  });

  it("lines the others up with the first or last chosen, which stays where it is", () => {
    expect(ys(alignLayers([a, b, c], square, "y", "start", "first", "each"))).toEqual({
      b: 0.1,
      c: 0.1,
    });
    expect(xs(alignLayers([a, b, c], square, "x", "end", "last", "each"))).toEqual({
      a: 0.4,
      b: 0.5,
    });
    // As a group: the block round a and b, its top to c's.
    expect(ys(alignLayers([a, b, c], square, "y", "start", "last", "group"))).toEqual({
      a: 0.6,
      b: 0.8,
    });
  });

  it("lines one layer up with the page whatever it's to line up with", () => {
    expect(xs(alignLayers([b], square, "x", "start", "first", "each"))).toEqual({ b: 0 });
  });

  it("goes by a turned layer's box as drawn", () => {
    const turned = layer("t", { x: 0.4, y: 0.4, w: 0.2, h: 0.1 }, 90);
    const drawn = drawnBox(turned, square);
    expect(drawn.x).toBeCloseTo(0.45);
    expect(drawn.w).toBeCloseTo(0.1);
    // Its drawn left edge to the page's: its box is 0.05 further left than drawn.
    expect(alignLayers([turned], square, "x", "start", "page", "each")[0]?.[1].x).toBeCloseTo(
      -0.05,
    );
    // On a canvas twice as wide as tall, a quarter turn of a box 0.2 wide is 0.4 of its height.
    expect(drawnBox(turned, { width: 200, height: 100 }).h).toBeCloseTo(0.4);
  });
});

// Across they lie a, c, b; down a, b, c (by their middles). Each is chosen in another order.
describe("designer §7: spreading layers, in the order they lie (the owner, 2026-12-10)", () => {
  const frame = layer("f", { x: 0.1, y: 0.1, w: 0.8, h: 0.8 });

  it("spreads them across the page with equal gaps before, between and after", () => {
    expect(xs(spreadLayers([b, a, c], square, "x", "evenly", "page"))).toEqual({
      a: 0.1,
      c: 0.4,
      b: 0.8,
    });
  });

  it("puts the outermost at the page's edges, equal gaps between", () => {
    expect(xs(spreadLayers([b, c, a], square, "x", "between", "page"))).toEqual({
      a: 0,
      c: 0.4,
      b: 0.9,
    });
  });

  it("chains them edge to edge, the chosen one staying put with the others either side", () => {
    // Down, c (0.6) chosen first stays: b ends at it, a at b.
    expect(ys(spreadLayers([c, b, a], square, "y", "touching", "first"))).toEqual({
      a: 0.3,
      b: 0.4,
    });
    // b chosen last stays (0.3 to 0.5): a ends at it, c starts at its end.
    expect(ys(spreadLayers([c, a, b], square, "y", "touching", "last"))).toEqual({
      a: 0.2,
      c: 0.5,
    });
    // Relative to the page, the first as they lie stays.
    expect(ys(spreadLayers([c, b, a], square, "y", "touching", "page"))).toEqual({
      b: 0.2,
      c: 0.4,
    });
  });

  it("individually, makes them an equal share of the page, touching", () => {
    // Three chosen: a third of the page each, cropped (only their widths change).
    const moves = spreadLayers([c, b, a], square, "x", "touching", "page", "each", "crop");
    expect(Object.fromEntries(moves.map(([id, m]) => [id, m.box]))).toEqual({
      a: { x: 0, y: 0.1, w: 0.33333, h: 0.1 },
      c: { x: 0.33333, y: 0.6, w: 0.33333, h: 0.1 },
      // The last ends on the page edge exactly.
      b: { x: 0.66666, y: 0.3, w: 1 - 0.66666, h: 0.2 },
    });
  });

  it("individually, fills the first chosen with the others, keeping their proportions", () => {
    // Down a frame 0.8 tall: a and b 0.4 tall each, from its top, widened alike.
    const moves = spreadLayers([frame, b, a], square, "y", "touching", "first", "each", "keep");
    expect(Object.fromEntries(moves.map(([id, m]) => [id, m.box]))).toEqual({
      a: { x: 0.1, y: 0.1, w: 0.8, h: 0.4 },
      b: { x: 0.5, y: 0.5, w: 0.2, h: 0.4 },
    });
  });

  it("relative to one chosen, keeps the outermost two and spaces the rest, either way", () => {
    // Across they lie a (0.1 to 0.3), c (0.3 to 0.6), d (0.7 to 0.8): a and d stay, whichever was
    // chosen first or last, and c goes midway in the room between them.
    const d = layer("d", { x: 0.7, y: 0.6, w: 0.1, h: 0.1 });
    for (const how of ["evenly", "between"] as const)
      for (const to of ["first", "last"] as const)
        expect(xs(spreadLayers([c, d, a], square, "x", how, to))).toEqual({ c: 0.35 });
    // Down: a (0.1 to 0.2) and c (from 0.6) stay; e, 0.2 tall, goes midway between them.
    const e = layer("e", { x: 0.5, y: 0.22, w: 0.1, h: 0.2 });
    expect(ys(spreadLayers([c, a, e], square, "y", "between", "first"))).toEqual({ e: 0.3 });
    // Two are the outermost two: nothing moves.
    expect(spreadLayers([a, b], square, "x", "evenly", "last")).toEqual([]);
  });

  it("spreads the others inside one reaching from end to end, a frame or one beside them", () => {
    expect(xs(spreadLayers([frame, b, a], square, "x", "between", "first"))).toEqual({
      a: 0.1,
      b: 0.8,
    });
    // Evenly: 0.5 of the frame left over, in three gaps.
    expect(xs(spreadLayers([frame, b, a], square, "x", "evenly", "first"))).toEqual({
      a: 0.26667,
      b: 0.63333,
    });
    // Down, a tall one beside two short ones holds them in its height, chosen or not.
    const tall = layer("t", { x: 0, y: 0.1, w: 0.1, h: 0.8 });
    const up = layer("u", { x: 0.5, y: 0.2, w: 0.1, h: 0.1 });
    const low = layer("l", { x: 0.5, y: 0.5, w: 0.1, h: 0.1 });
    for (const to of ["first", "last"] as const)
      expect(ys(spreadLayers([tall, low, up], square, "y", "between", to))).toEqual({
        u: 0.1,
        l: 0.8,
      });
  });
});

describe("designer §7: making layers the same size", () => {
  const boxes = (moves: [string, { box: Box }][]) =>
    Object.fromEntries(moves.map(([id, m]) => [id, m.box]));

  it("makes the others as wide as the first chosen, keeping their proportions or cropped", () => {
    expect(boxes(matchSize([a, b, c], "w", "first", "keep"))).toEqual({
      b: { x: 0.5, y: 0.3, w: 0.2, h: 0.4 },
      c: { x: 0.3, y: 0.6, w: 0.2, h: 0.06667 },
    });
    expect(boxes(matchSize([a, b, c], "w", "first", "crop"))).toEqual({
      b: { x: 0.5, y: 0.3, w: 0.2, h: 0.2 },
      c: { x: 0.3, y: 0.6, w: 0.2, h: 0.1 },
    });
  });

  it("makes each as tall as the page, or the last chosen", () => {
    expect(boxes(matchSize([a], "h", "first", "crop"))).toEqual({
      a: { x: 0.1, y: 0.1, w: 0.2, h: 1 },
    });
    expect(boxes(matchSize([a, c, b], "h", "last", "keep"))).toEqual({
      a: { x: 0.1, y: 0.1, w: 0.4, h: 0.2 },
      c: { x: 0.3, y: 0.6, w: 0.6, h: 0.2 },
    });
  });

  it("keeps proportions within the size limits", () => {
    // A box 0.5 wide and 0.1 tall, as tall as the page, would be 5 wide: held at 2 wide, 0.4 tall.
    const wide = layer("w", { x: 0, y: 0, w: 0.5, h: 0.1 });
    expect(matchSize([wide], "h", "page", "keep")[0]?.[1].box).toMatchObject({ w: 2, h: 0.4 });
  });

  it("stretches a picture with its frame, and crops text and borders", () => {
    const picture = {
      type: "image",
      id: "p",
      box: { x: 0, y: 0, w: 0.2, h: 0.2 },
      asset: "x",
      assetPage: 1,
      fit: "fill",
      zoom: 1,
      focus: { x: 0.5, y: 0.5 },
      stretch: 1.5,
    } as Layer;
    const wider = layer("r", { x: 0, y: 0, w: 0.6, h: 0.4 });
    // Three times as wide: drawn three times as wide again. Twice as tall: half as wide for its height.
    expect(matchSize([wider, picture, a], "w", "first", "stretch")).toEqual([
      ["p", { box: { x: 0, y: 0, w: 0.6, h: 0.2 }, stretch: 4.5 }],
      ["a", { box: { x: 0.1, y: 0.1, w: 0.6, h: 0.1 } }],
    ]);
    expect(matchSize([wider, picture], "h", "first", "stretch")[0]?.[1].stretch).toBe(0.75);
    expect(matchSize([wider, picture], "h", "first", "crop")[0]?.[1]).toEqual({
      box: { x: 0, y: 0, w: 0.2, h: 0.4 },
    });
  });
});
