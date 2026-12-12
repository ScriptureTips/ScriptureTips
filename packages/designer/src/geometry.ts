import {
  BOX_LIMITS,
  type Box,
  DESIGN_VERSION,
  type Design,
  type Focus,
  type ImageFit,
  type Layer,
  type Size,
  ZOOM_LIMITS,
} from "./format.ts";

/**
 * Where a picture is drawn within its frame, in the frame's units: its size, and its top left
 * from the frame's (negative where it's cropped). `source` is any size with the picture's shape;
 * a `stretch` draws it that many times wider. A host that prints (Bible printing's stamp.typ)
 * works the same way.
 */
export function drawnPicture(
  frame: Size,
  source: Size,
  image: {
    readonly fit: ImageFit;
    readonly zoom: number;
    readonly focus: Focus;
    readonly stretch?: number;
  },
): Size & { x: number; y: number } {
  // A stretched picture is fitted, zoomed and placed as a picture of its stretched shape.
  const wide = source.width * (image.stretch ?? 1);
  const across = frame.width / wide;
  const down = frame.height / source.height;
  const scale =
    (image.fit === "fill" ? Math.max(across, down) : Math.min(across, down)) * image.zoom;
  const width = wide * scale;
  const height = source.height * scale;
  return {
    width,
    height,
    x: (frame.width - width) * image.focus.x,
    y: (frame.height - height) * image.focus.y,
  };
}

/**
 * Where a picture's focus goes when it's dragged within its frame by (dx, dy) on the screen, in
 * the frame's units: the picture follows the pointer, as far as it can go (focus 0 to 1). A turned
 * frame (`degrees` clockwise) is dragged along its own sides. A picture as wide as its frame (or as
 * tall) can't move that way.
 */
export function panFocus(
  frame: Size,
  source: Size,
  image: {
    readonly fit: ImageFit;
    readonly zoom: number;
    readonly focus: Focus;
    readonly stretch?: number;
  },
  dx: number,
  dy: number,
  degrees = 0,
): Focus {
  const t = (degrees * Math.PI) / 180;
  const across = dx * Math.cos(t) + dy * Math.sin(t);
  const down = -dx * Math.sin(t) + dy * Math.cos(t);
  const drawn = drawnPicture(frame, source, image);
  // Its top left is (frame − drawn) × focus, so the focus moves by the distance over that room.
  const step = (room: number, by: number, at: number) =>
    Math.abs(room) < 1e-9 ? at : round(clamp(at + by / room, 0, 1));
  return {
    x: step(frame.width - drawn.width, across, image.focus.x),
    y: step(frame.height - drawn.height, down, image.focus.y),
  };
}

/** How much one click of the wheel zooms: 5 points of the zoom shown (100% to 105%), finely 1. */
export const WHEEL_ZOOM_STEP = { usual: 0.05, fine: 0.01 } as const;

/**
 * A zoom after a click of the wheel (`delta` its sign: up zooms in, down out), within the limits;
 * `fine` (Ctrl held) a smaller step.
 */
export function wheelZoom(zoom: number, delta: number, fine = false): number {
  const by = -Math.sign(delta) * (fine ? WHEEL_ZOOM_STEP.fine : WHEEL_ZOOM_STEP.usual);
  return round(clamp(zoom + by, ZOOM_LIMITS.min, ZOOM_LIMITS.max));
}

/** A box this near a canvas edge (a fraction of the canvas) is put on it when dragged. */
const SNAP = 0.015;

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
const round = (v: number) => Math.round(v * 100_000) / 100_000;

/**
 * A box within the limits, rounded, with at least the smallest size of it left on the canvas.
 * One ending within a hair of the far edge ends on it exactly.
 */
export function tidyBox(box: Box): Box {
  const { position, size } = BOX_LIMITS;
  const w = clamp(round(box.w), size.min, size.max);
  const h = clamp(round(box.h), size.min, size.max);
  const x = clamp(round(box.x), Math.max(position.min, size.min - w), 1 - size.min);
  const y = clamp(round(box.y), Math.max(position.min, size.min - h), 1 - size.min);
  return {
    x,
    y,
    w: Math.abs(x + w - 1) < 0.0005 ? 1 - x : w,
    h: Math.abs(y + h - 1) < 0.0005 ? 1 - y : h,
  };
}

const near = (v: number, to: number) => Math.abs(v - to) <= SNAP;

/** A box dragged by a share of the canvas, snapping to its edges. */
export function moveBox(box: Box, dx: number, dy: number): Box {
  const slide = (at: number, length: number) =>
    near(at, 0) ? 0 : near(at + length, 1) ? 1 - length : at;
  return tidyBox({ ...box, x: slide(box.x + dx, box.w), y: slide(box.y + dy, box.h) });
}

/**
 * Several boxes moved together (the chosen layers): as one, the box round them all snapping to
 * the canvas's edges as a single box does, so they keep their places to each other.
 */
export function moveBoxes(boxes: readonly Box[], dx: number, dy: number): Box[] {
  if (boxes.length === 0) return [];
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const all = {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
  const slide = (at: number, length: number) =>
    near(at, 0) ? 0 : near(at + length, 1) ? 1 - length : at;
  const by = { x: slide(all.x + dx, all.w) - all.x, y: slide(all.y + dy, all.h) - all.y };
  return boxes.map((b) => tidyBox({ ...b, x: b.x + by.x, y: b.y + by.y }));
}

export const CORNERS = ["nw", "ne", "sw", "se"] as const;
export type Corner = (typeof CORNERS)[number];

/**
 * A box resized by one corner, the opposite one staying, snapping to the canvas's edges. With
 * `keep`, its proportions are kept (width and height scaled alike, which keeps them on the page
 * too): by whichever of the two the pointer changes more, with no snapping.
 */
export function resizeBox(box: Box, corner: Corner, dx: number, dy: number, keep = false): Box {
  const { min, max } = BOX_LIMITS.size;
  if (keep && box.w > 0 && box.h > 0) {
    const across = (box.w + (corner.endsWith("w") ? -dx : dx)) / box.w;
    const down = (box.h + (corner.startsWith("n") ? -dy : dy)) / box.h;
    const by = Math.abs(across - 1) >= Math.abs(down - 1) ? across : down;
    const k = clamp(by, Math.max(min / box.w, min / box.h), Math.min(max / box.w, max / box.h));
    const w = box.w * k;
    const h = box.h * k;
    return tidyBox({
      x: corner.endsWith("w") ? box.x + box.w - w : box.x,
      y: corner.startsWith("n") ? box.y + box.h - h : box.y,
      w,
      h,
    });
  }
  const edge = (at: number) => (near(at, 0) ? 0 : near(at, 1) ? 1 : at);
  let left = box.x;
  let top = box.y;
  let right = box.x + box.w;
  let bottom = box.y + box.h;
  if (corner.endsWith("w")) left = clamp(edge(left + dx), right - max, right - min);
  else right = clamp(edge(right + dx), left + min, left + max);
  if (corner.startsWith("n")) top = clamp(edge(top + dy), bottom - max, bottom - min);
  else bottom = clamp(edge(bottom + dy), top + min, top + max);
  return tidyBox({ x: left, y: top, w: right - left, h: bottom - top });
}

/**
 * A turned box resized by one corner (§3: turned clockwise about its center), the pointer moved
 * `dx`, `dy` CSS pixels on a canvas `size` pixels across: the move is taken along the box's own
 * sides, and the box moved so that the opposite corner stays where it is on the canvas. With
 * `keep`, its proportions are kept.
 */
export function resizeTurned(
  box: Box,
  corner: Corner,
  dx: number,
  dy: number,
  rotation: number,
  size: { readonly width: number; readonly height: number },
  keep = false,
): Box {
  if (!rotation) return resizeBox(box, corner, dx / size.width, dy / size.height, keep);
  const a = (rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const r = resizeBox(
    box,
    corner,
    (dx * cos + dy * sin) / size.width,
    (-dx * sin + dy * cos) / size.height,
    keep,
  );
  // How far the center moved, unturned, in pixels; turned, it must move this far instead.
  const cx = (r.x + r.w / 2 - box.x - box.w / 2) * size.width;
  const cy = (r.y + r.h / 2 - box.y - box.h / 2) * size.height;
  const tx = cx * cos - cy * sin;
  const ty = cx * sin + cy * cos;
  return tidyBox({
    ...r,
    x: r.x + (tx - cx) / size.width,
    y: r.y + (ty - cy) / size.height,
  });
}

/** The most grid lines drawn along one side; a finer grid isn't drawn. */
export const GRID_MAX_LINES = 400;

/**
 * Where a grid of `cell` draws its lines along a side `length` long (the bleed's edge to edge), as
 * distances from its start: counted in from both ends toward the middle, so the piece left over,
 * with a cell when the whole cells are an odd number, is in the middle (the owner's design,
 * 2026-12-08). The ends themselves aren't among them. None for a grid finer than
 * `GRID_MAX_LINES` lines.
 */
export function gridLines(length: number, cell: number): number[] {
  if (!(length > 0 && cell > 0)) return [];
  // A hair's tolerance, so a side that's a whole number of cells meets in the middle.
  const each = Math.floor(length / 2 / cell + 1e-9);
  if (each * 2 > GRID_MAX_LINES) return [];
  const lines: number[] = [];
  for (let k = 1; k <= each; k++) lines.push(k * cell);
  for (let k = each; k >= 1; k--) {
    const at = length - k * cell;
    // Both halves land on the middle when they meet there: one line.
    if (Math.abs(at - each * cell) > 1e-9) lines.push(at);
  }
  return lines;
}

/** One part of the grid: the stretch of canvas it covers, and its lines in it, as fractions. */
export interface GridZone {
  /** What its lines cross: out to the bleed's edges (the canvas's), or to the fold on a spread. */
  readonly box: Box;
  /** Where its lines across (left to right) and down (top to bottom) are. */
  readonly x: readonly number[];
  readonly y: readonly number[];
}

/**
 * The grid's lines (the owner's corrections, 2026-12-08): counted from the edges of each print
 * area, inside the margins the host draws, in toward its middle (`gridLines`), and on out through
 * the margins at the same spacing to the paper's edge and the bleed's. A spread's two pages each
 * have their own, meeting halfway between their areas (the fold). Without margins, the bleed's
 * edges (the canvas's) are the area. The areas' edges are among the lines (the margin guides
 * draw them). None for a grid finer than `GRID_MAX_LINES`.
 */
export function gridZones(
  guides: readonly { readonly kind: string; readonly box: Box }[],
  canvas: { readonly width: number; readonly height: number },
  cell: number,
): GridZone[] {
  if (!(cell > 0 && canvas.width > 0 && canvas.height > 0)) return [];
  const outer = guides.find((g) => g.kind === "bleed")?.box ?? { x: 0, y: 0, w: 1, h: 1 };
  const margins = guides
    .filter((g) => g.kind === "margin")
    .map((g) => g.box)
    .sort((a, b) => a.x - b.x);
  const areas = margins.length > 0 ? margins : [outer];
  const zones: GridZone[] = [];
  for (const [i, area] of areas.entries()) {
    const before = areas[i - 1];
    const after = areas[i + 1];
    const left = before ? (before.x + before.w + area.x) / 2 : outer.x;
    const right = after ? (area.x + area.w + after.x) / 2 : outer.x + outer.w;
    const box = { x: left, y: outer.y, w: right - left, h: outer.h };
    const x = along(area.x, area.w, box.x, box.w, cell / canvas.width);
    const y = along(area.y, area.h, box.y, box.h, cell / canvas.height);
    if (x === null || y === null) return [];
    zones.push({ box, x, y });
  }
  return zones;
}

/** One side's lines: the area's own, its edges, then on out to the zone's edges (`gridZones`). */
function along(start: number, length: number, from: number, span: number, cell: number) {
  const inside = gridLines(length, cell);
  if (inside.length === 0 && length > 2 * cell) return null;
  const end = start + length;
  // Lines out past each edge, but not on the zone's own edge, nor too many to draw.
  const before = Math.floor((start - from) / cell - 1e-9);
  const after = Math.floor((from + span - end) / cell - 1e-9);
  if (inside.length + before + after > GRID_MAX_LINES) return null;
  const lines: number[] = [];
  for (let k = Math.max(before, 0); k >= 1; k--) lines.push(start - k * cell);
  lines.push(start, ...inside.map((at) => start + at), end);
  for (let k = 1; k <= after; k++) lines.push(end + k * cell);
  return lines;
}

/** Lines a box snaps to (the grid's, other layers' edges and middles), as fractions of the canvas. */
export interface SnapLines {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

/** The move from `at` to the nearest line within `near`, or null when none is that near. */
function nearest(at: number, lines: readonly number[], near: number): number | null {
  let best: number | null = null;
  for (const line of lines) {
    const by = line - at;
    if (Math.abs(by) <= near && (best === null || Math.abs(by) < Math.abs(best))) best = by;
  }
  return best;
}

/**
 * How far to move a box so that its start, middle or end, whichever is nearest one, lies on a line,
 * across and down, each only when a line is within `near` (fractions of the canvas); else 0.
 */
export function snapBy(
  box: Box,
  lines: SnapLines,
  near: { readonly x: number; readonly y: number },
): { x: number; y: number } {
  const pull = (start: number, length: number, at: readonly number[], within: number) => {
    let best: number | null = null;
    for (const edge of [start, start + length / 2, start + length]) {
      const by = nearest(edge, at, within);
      if (by !== null && (best === null || Math.abs(by) < Math.abs(best))) best = by;
    }
    return best ?? 0;
  };
  return { x: pull(box.x, box.w, lines.x, near.x), y: pull(box.y, box.h, lines.y, near.y) };
}

/**
 * A box being resized by a corner with the edges that corner moves put on a line within `near`,
 * the opposite corner staying. With `keep`, its proportions are kept: by whichever of the two edges
 * is nearer its line.
 */
export function snapResize(
  box: Box,
  corner: Corner,
  lines: SnapLines,
  near: { readonly x: number; readonly y: number },
  keep: boolean,
): Box {
  const west = corner.endsWith("w");
  const north = corner.startsWith("n");
  const px = nearest(west ? box.x : box.x + box.w, lines.x, near.x);
  const py = nearest(north ? box.y : box.y + box.h, lines.y, near.y);
  if (px === null && py === null) return box;
  let w = box.w + (px ?? 0) * (west ? -1 : 1);
  let h = box.h + (py ?? 0) * (north ? -1 : 1);
  if (keep) {
    const byX = px !== null && (py === null || Math.abs(px) <= Math.abs(py));
    if (byX) h = (box.h * w) / box.w;
    else w = (box.w * h) / box.h;
  }
  const { min, max } = BOX_LIMITS.size;
  if (w < min || h < min || w > max || h > max) return box;
  return tidyBox({
    x: west ? box.x + box.w - w : box.x,
    y: north ? box.y + box.h - h : box.y,
    w,
    h,
  });
}

/** A rotation in degrees as stored: from 0 up to 360, to a hundredth; 0 is none. */
export function tidyRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  const r = Math.round((((degrees % 360) + 360) % 360) * 100) / 100;
  return r >= 360 ? 0 : r;
}

/** A layer ID no other in the design has. */
export function newLayerId(layers: readonly Layer[]): string {
  const taken = new Set(layers.map((l) => l.id));
  for (let n = 1; ; n++) if (!taken.has(`l${n}`)) return `l${n}`;
}

/** The design with this layer put in its place, or at the front when it's new. */
export const withLayer = (design: Design, layer: Layer): Design => ({
  version: DESIGN_VERSION,
  layers: design.layers.some((l) => l.id === layer.id)
    ? design.layers.map((l) => (l.id === layer.id ? layer : l))
    : [...design.layers, layer],
});

export const withoutLayer = (design: Design, id: string): Design => ({
  version: DESIGN_VERSION,
  layers: design.layers.filter((l) => l.id !== id),
});

/** The design with a layer moved to place `to` (0 the back), the others keeping their order. */
export function reordered(design: Design, id: string, to: number): Design {
  const from = design.layers.findIndex((l) => l.id === id);
  const moved = design.layers[from];
  const at = clamp(Math.round(to), 0, design.layers.length - 1);
  if (!moved || at === from) return design;
  const layers = design.layers.filter((l) => l.id !== id);
  layers.splice(at, 0, moved);
  return { version: DESIGN_VERSION, layers };
}
