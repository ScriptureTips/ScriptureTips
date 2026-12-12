/**
 * Lining layers up and spreading them out (designer.md §7, the toolbox's *Align* tab): pure, by
 * each layer's box as drawn (a turned one by the box round it as turned), moving layers only; and
 * making them the same width or height (`matchSize`). The result is the new boxes of the layers
 * that change, for one step to undo.
 */

import { BOX_LIMITS, type Box, type Layer, type Size, STRETCH_LIMITS } from "./format.ts";
import { tidyBox } from "./geometry.ts";

/**
 * What the layers line up with: the whole page, the print area inside its margins (the owner,
 * 2026-12-12: both, as the area is not the paper's middle), or the first or last chosen (which stays
 * where it is).
 */
export const ALIGN_TO = ["page", "area", "first", "last"] as const;
export type AlignTo = (typeof ALIGN_TO)[number];
/** Whether the layers move as one block, keeping their places to each other, or each on its own. */
export const ALIGN_MODES = ["group", "each"] as const;
export type AlignMode = (typeof ALIGN_MODES)[number];
/** Left or top edges, centers, right or bottom edges. */
export const ALIGN_EDGES = ["start", "center", "end"] as const;
export type AlignEdge = (typeof ALIGN_EDGES)[number];
/**
 * How layers are spread, as CSS spreads flex items: equal gaps before, between and after them
 * (`space-evenly`); the first and last at the edges, equal gaps between (`space-between`); or
 * touching, each one's end at the next one's start.
 */
export const SPREADS = ["evenly", "between", "touching"] as const;
export type Spread = (typeof SPREADS)[number];
export type Axis = "x" | "y";

/** A layer's box as drawn: turned, the box round it, in fractions of a canvas of `size`. */
export function drawnBox(layer: Pick<Layer, "box" | "rotation">, size: Size): Box {
  const { x, y, w, h } = layer.box;
  const turn = ((layer.rotation ?? 0) * Math.PI) / 180;
  if (turn === 0 || size.width <= 0 || size.height <= 0) return layer.box;
  const cos = Math.abs(Math.cos(turn));
  const sin = Math.abs(Math.sin(turn));
  const wide = (w * size.width * cos + h * size.height * sin) / size.width;
  const tall = (w * size.width * sin + h * size.height * cos) / size.height;
  return { x: x + w / 2 - wide / 2, y: y + h / 2 - tall / 2, w: wide, h: tall };
}

/** The whole canvas: what "the page" is when the host draws no margins. */
export const PAGE: Box = { x: 0, y: 0, w: 1, h: 1 };

/**
 * What "the page" is for lining up (the owner's correction, 2026-12-08): the area inside the
 * margins the host draws (`Guide`, kind `margin`), so a picture centered on it sits in the middle
 * of the print area, nearer the outside edge than the paper's middle; on a spread, the box round
 * both pages' areas. The whole canvas when there are none.
 */
export function printArea(margins: readonly Box[]): Box {
  return margins.length > 0 ? around(margins) : PAGE;
}

/** The box round several. */
function around(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
}

/**
 * What the layers (in the order chosen) line up with, and which of them move: the page or its
 * print area (`page` is the area) and all of them, or the first or last chosen as drawn and the
 * others. With one layer, it's the page or the area (the area when `first` or `last` was kept).
 */
function lineUp(layers: readonly Layer[], to: AlignTo, size: Size, page: Box) {
  const ref =
    layers.length < 2 ? null : to === "first" ? layers[0] : to === "last" ? layers.at(-1) : null;
  return {
    container: ref ? drawnBox(ref, size) : to === "page" ? PAGE : page,
    moving: ref ? layers.filter((l) => l !== ref) : [...layers],
  };
}

const start = (b: Box, axis: Axis) => (axis === "x" ? b.x : b.y);
const length = (b: Box, axis: Axis) => (axis === "x" ? b.w : b.h);
const at = (b: Box, axis: Axis, edge: AlignEdge) =>
  start(b, axis) +
  (edge === "start" ? 0 : edge === "center" ? length(b, axis) / 2 : length(b, axis));

/** A layer's box moved `by` along the axis. */
function moved(layer: Layer, axis: Axis, by: number): [string, Box] {
  const b = layer.box;
  return [layer.id, tidyBox(axis === "x" ? { ...b, x: b.x + by } : { ...b, y: b.y + by })];
}

/**
 * The layers' left edges, centers or right edges (`x`), or top edges, centers or bottom edges
 * (`y`), lined up with what `to` names: each on its own, or as one block. The page is `page`, the
 * print area (`printArea`).
 */
export function alignLayers(
  layers: readonly Layer[],
  size: Size,
  axis: Axis,
  edge: AlignEdge,
  to: AlignTo,
  mode: AlignMode,
  page: Box = PAGE,
): [string, Box][] {
  const { container, moving } = lineUp(layers, to, size, page);
  if (moving.length === 0) return [];
  const target = at(container, axis, edge);
  if (mode === "group") {
    const block = around(moving.map((l) => drawnBox(l, size)));
    const by = target - at(block, axis, edge);
    return moving.map((l) => moved(l, axis, by));
  }
  return moving.map((l) => moved(l, axis, target - at(drawnBox(l, size), axis, edge)));
}

/**
 * The layers spread along the axis (`Spread`), in the order they lie along it (`asTheyLie`), not
 * the order they were chosen (the owner, 2026-12-10, as other software does, in place of the order
 * chosen of 2026-12-08). A gap may come out below 0 where they don't fit: then they overlap evenly.
 *
 * Evenly or from edge to edge: across the page; or, relative to the first or last chosen, by where
 * the layers already are (`asPlaced`). Touching, each one's end edge meets the next one's start: as
 * a group, as they are (`touching`); individually, made the same size to fill what `to` names
 * between them (`filling`, the owner's design, 2026-12-08), changing shape as `shape` says.
 */
export function spreadLayers(
  layers: readonly Layer[],
  size: Size,
  axis: Axis,
  how: Spread,
  to: AlignTo,
  mode: AlignMode = "group",
  shape: Shape = "keep",
  page: Box = PAGE,
): [string, Sized][] {
  if (how === "touching" && mode === "each") return filling(layers, size, axis, to, shape, page);
  if (how === "touching") return sizedAs(touching(layers, size, axis, to));
  if ((to === "first" || to === "last") && layers.length > 1)
    return sizedAs(asPlaced(layers, size, axis, how));
  const lying = asTheyLie(layers, size, axis);
  const whole = to === "page" ? PAGE : page;
  return sizedAs(across(lying, size, axis, how, start(whole, axis), length(whole, axis)));
}

const sizedAs = (moves: [string, Box][]): [string, Sized][] =>
  moves.map(([id, box]) => [id, { box }]);

/**
 * The layers in the order they lie along the axis, by their middles as drawn. Those with the same
 * middle have no order to see: they keep the order chosen.
 */
function asTheyLie(layers: readonly Layer[], size: Size, axis: Axis): Layer[] {
  const middle = (l: Layer) => at(drawnBox(l, size), axis, "center");
  return [...layers].sort((x, y) => middle(x) - middle(y));
}

/** Layers, in turn, spread over `long` of the axis from `from`: evenly, or from edge to edge. */
function across(
  layers: readonly Layer[],
  size: Size,
  axis: Axis,
  how: "evenly" | "between",
  from: number,
  long: number,
): [string, Box][] {
  const drawn = layers.map((layer) => ({ layer, box: drawnBox(layer, size) }));
  const room = long - drawn.reduce((sum, d) => sum + length(d.box, axis), 0);
  const gaps = drawn.length + (how === "evenly" ? 1 : -1);
  const gap = gaps > 0 ? room / gaps : 0;
  let next = from + (how === "evenly" ? gap : 0);
  return drawn.map(({ layer, box }) => {
    const by = next - start(box, axis);
    next += length(box, axis) + gap;
    return moved(layer, axis, by);
  });
}

/**
 * Spread by where the layers already are (the owner's correction, 2026-12-10): the one starting
 * first and the one ending last stay, and those between them are spaced equally, evenly and from
 * edge to edge alike. Where one reaches from the first start to the last end (a frame, or a tall
 * one beside the others), it stays and the others are spread inside its length, `how` says how.
 */
function asPlaced(
  layers: readonly Layer[],
  size: Size,
  axis: Axis,
  how: "evenly" | "between",
): [string, Box][] {
  const lying = asTheyLie(layers, size, axis);
  const edge = (l: Layer, which: "start" | "end") => at(drawnBox(l, size), axis, which);
  const low = Math.min(...lying.map((l) => edge(l, "start")));
  const high = Math.max(...lying.map((l) => edge(l, "end")));
  const starts = (l: Layer) => edge(l, "start") - low < 1e-4;
  const ends = (l: Layer) => high - edge(l, "end") < 1e-4;
  const span = lying.find((l) => starts(l) && ends(l));
  if (span) {
    const others = lying.filter((l) => l !== span);
    return across(others, size, axis, how, low, high - low);
  }
  const first = lying.find(starts);
  const last = lying.find(ends);
  if (!first || !last) return [];
  const middle = lying.filter((l) => l !== first && l !== last);
  const from = edge(first, "end");
  return across(middle, size, axis, "evenly", from, edge(last, "start") - from);
}

/**
 * The layers (but the first or last chosen, when that's what they line up with) made the same size
 * along the axis, an equal share of what they line up with, and chained edge to edge across it in
 * the order they lie. Their other side changes as `shape` says (`resized`). A turned one is sized by
 * its own box and placed by its box as drawn.
 */
function filling(
  layers: readonly Layer[],
  size: Size,
  axis: Axis,
  to: AlignTo,
  shape: Shape,
  page: Box,
): [string, Sized][] {
  const { container, moving } = lineUp(layers, to, size, page);
  if (moving.length === 0) return [];
  const want = length(container, axis) / moving.length;
  let next = start(container, axis);
  return asTheyLie(moving, size, axis).map((layer) => {
    const sized = resized(layer, axis === "x" ? "w" : "h", want, shape);
    const drawn = drawnBox({ ...layer, box: sized.box }, size);
    const box = moved({ ...layer, box: sized.box }, axis, next - start(drawn, axis))[1];
    next += length(drawn, axis);
    return [layer.id, { ...sized, box }];
  });
}

/**
 * The layers chained edge to edge along the axis in the order they lie: the first or last chosen
 * stays put, those before it ending at its start and those after it starting at its end. Relative
 * to the page, the first as they lie stays.
 */
function touching(layers: readonly Layer[], size: Size, axis: Axis, to: AlignTo): [string, Box][] {
  const lying = asTheyLie(layers, size, axis);
  const pinned = to === "first" ? layers[0] : to === "last" ? layers.at(-1) : lying[0];
  if (!pinned || layers.length < 2) return [];
  const here = lying.indexOf(pinned);
  const still = drawnBox(pinned, size);
  let end = start(still, axis);
  const before = lying
    .slice(0, here)
    .reverse()
    .map((layer) => {
      const box = drawnBox(layer, size);
      end -= length(box, axis);
      return moved(layer, axis, end - start(box, axis));
    })
    .reverse();
  let next = at(still, axis, "end");
  const after = lying.slice(here + 1).map((layer) => {
    const box = drawnBox(layer, size);
    const by = next - start(box, axis);
    next += length(box, axis);
    return moved(layer, axis, by);
  });
  return [...before, ...after];
}

/** How layers made the same size change shape: in proportion, stretched, or cropped. */
export const SHAPES = ["keep", "stretch", "crop"] as const;
export type Shape = (typeof SHAPES)[number];

/** What making a layer the same size changes: its box, and a picture's stretch. */
export interface Sized {
  readonly box: Box;
  readonly stretch?: number;
}

/**
 * The layers made as wide (`w`) or as tall (`h`) as what `to` names: the page, or the first or last
 * chosen (its own width or height, not turned). Each keeps its top left corner. `keep` changes the
 * other side alike, so its proportions stay (held within the size limits); `crop` changes only that
 * side, the frame showing more or less of a picture as it is; `stretch` changes only that side too,
 * and a picture is stretched with its frame (`stretch`, within its limits). Text and borders have
 * nothing to stretch: they're cropped.
 */
export function matchSize(
  layers: readonly Layer[],
  side: "w" | "h",
  to: AlignTo,
  shape: Shape,
  page: Box = PAGE,
): [string, Sized][] {
  const ref =
    layers.length < 2 ? null : to === "first" ? layers[0] : to === "last" ? layers.at(-1) : null;
  const moving = ref ? layers.filter((l) => l !== ref) : layers;
  const want = ref ? ref.box[side] : to === "area" ? page[side] : 1;
  return moving.map((l) => [l.id, resized(l, side, want, shape)]);
}

/** A layer made `want` wide (`w`) or tall (`h`), keeping its top left corner (`matchSize`). */
function resized(l: Layer, side: "w" | "h", want: number, shape: Shape): Sized {
  const { min, max } = BOX_LIMITS.size;
  const b = l.box;
  if (shape !== "keep") {
    const box = tidyBox({ ...b, [side]: want });
    if (shape === "crop" || l.type !== "image") return { box };
    // Wider by k across, or taller by k down (narrower in proportion by 1/k).
    const k = side === "w" ? box.w / b.w : b.h / box.h;
    const stretch = Math.min(
      Math.max((l.stretch ?? 1) * k, STRETCH_LIMITS.min),
      STRETCH_LIMITS.max,
    );
    return { box, stretch: Math.round(stretch * 100_000) / 100_000 };
  }
  const other = side === "w" ? "h" : "w";
  const k = Math.min(Math.max(want / b[side], min / b[other], min / b[side]), max / b[other]);
  return { box: tidyBox({ ...b, [side]: b[side] * k, [other]: b[other] * k }) };
}
