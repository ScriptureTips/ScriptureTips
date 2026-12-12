import { describe, expect, it } from "vitest";
import { EMPTY_DESIGN, type Layer, type TextLayer } from "./format.ts";
import {
  moveBox,
  moveBoxes,
  newLayerId,
  panFocus,
  reordered,
  resizeBox,
  resizeTurned,
  tidyBox,
  tidyRotation,
  wheelZoom,
  withLayer,
  withoutLayer,
} from "./geometry.ts";

const layer = (id: string): TextLayer => ({
  type: "text",
  id,
  box: { x: 0.1, y: 0.1, w: 0.5, h: 0.1 },
  text: id,
  size: 10,
  align: "left",
  bold: false,
  italic: false,
  color: "#000000",
});

describe("designer §3: layers are added, ordered and deleted", () => {
  it("gives each new layer an ID of its own", () => {
    const one = withLayer(EMPTY_DESIGN, layer(newLayerId([])));
    expect(newLayerId(one.layers)).toBe("l2");
    expect(withLayer(one, { ...layer("l1"), text: "changed" }).layers).toHaveLength(1);
    expect(withoutLayer(one, "l1").layers).toEqual([]);
  });

  it("moves a layer to its new place, the others keeping their order", () => {
    const d = { version: 1, layers: ["a", "b", "c"].map(layer) } as const;
    const ids = (x: { layers: readonly Layer[] }) => x.layers.map((l) => l.id);
    expect(ids(reordered(d, "a", 2))).toEqual(["b", "c", "a"]);
    expect(ids(reordered(d, "c", 0))).toEqual(["c", "a", "b"]);
    expect(ids(reordered(d, "b", 9))).toEqual(["a", "c", "b"]);
    expect(reordered(d, "a", 0)).toBe(d);
    expect(reordered(d, "z", 1)).toBe(d);
  });
});

describe("designer §5: boxes on the canvas", () => {
  it("snaps to the canvas's edges, and keeps a box within reach", () => {
    const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };
    expect(moveBox(box, -0.095, 0).x).toBe(0);
    const far = moveBox(box, 0.595, 0);
    expect(far.x + far.w).toBe(1);
    expect(moveBox(box, 5, 5)).toMatchObject({ x: 0.99, y: 0.99 });
    expect(resizeBox(box, "se", -1, -1)).toEqual({ x: 0.1, y: 0.1, w: 0.01, h: 0.01 });
    expect(resizeBox(box, "nw", -0.09, -0.09)).toEqual({ x: 0, y: 0, w: 0.4, h: 0.4 });
    expect(tidyBox({ x: -3, y: 0, w: 9, h: 1 })).toMatchObject({ x: -0.5, w: 2 });
  });

  it("moves several boxes together, the box round them snapping to the edges as one", () => {
    const a = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 };
    const b = { x: 0.5, y: 0.4, w: 0.3, h: 0.1 };
    expect(moveBoxes([a, b], 0.1, 0.05)).toEqual([
      { x: 0.2, y: 0.15, w: 0.2, h: 0.2 },
      { x: 0.6, y: 0.45, w: 0.3, h: 0.1 },
    ]);
    // Near the left edge, the leftmost goes onto it and the other keeps its distance.
    expect(moveBoxes([a, b], -0.095, 0)).toEqual([
      { x: 0, y: 0.1, w: 0.2, h: 0.2 },
      { x: 0.4, y: 0.4, w: 0.3, h: 0.1 },
    ]);
    expect(moveBoxes([], 0.1, 0.1)).toEqual([]);
  });

  it("resizes a turned box along its own sides, its opposite corner staying put", () => {
    const size = { width: 200, height: 400 };
    const box = { x: 0.3, y: 0.4, w: 0.4, h: 0.1 };
    // A corner of a box turned `deg` clockwise about its center, in pixels on the canvas.
    const at = (b: typeof box, deg: number, right: boolean, bottom: boolean) => {
      const a = (deg * Math.PI) / 180;
      const cx = (b.x + b.w / 2) * size.width;
      const cy = (b.y + b.h / 2) * size.height;
      const x = (right ? b.w / 2 : -b.w / 2) * size.width;
      const y = (bottom ? b.h / 2 : -b.h / 2) * size.height;
      return [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)];
    };
    // Turned a quarter: the box's right side faces down, so dragging its bottom-right corner
    // down 20 px makes it 20 px wider.
    const r = resizeTurned(box, "se", 0, 20, 90, size);
    expect(r.w * size.width).toBeCloseTo(box.w * size.width + 20, 1);
    expect(r.h).toBeCloseTo(box.h, 3);
    const [x0, y0] = at(box, 90, false, false);
    const [x1, y1] = at(r, 90, false, false);
    expect(x1).toBeCloseTo(x0 ?? 0, 0);
    expect(y1).toBeCloseTo(y0 ?? 0, 0);
    // Unturned, it's an ordinary resize.
    expect(resizeTurned(box, "se", 20, 0, 0, size)).toEqual(resizeBox(box, "se", 0.1, 0));
  });

  it("keeps a box's proportions when asked, by whichever side the pointer changes more", () => {
    const box = { x: 0.2, y: 0.2, w: 0.4, h: 0.2 };
    // Dragged out across: twice as wide, so twice as tall, from the top left.
    expect(resizeBox(box, "se", 0.4, 0.01, true)).toEqual({ x: 0.2, y: 0.2, w: 0.8, h: 0.4 });
    // Dragged in by the bottom: half as tall, so half as wide.
    expect(resizeBox(box, "se", 0, -0.1, true)).toEqual({ x: 0.2, y: 0.2, w: 0.2, h: 0.1 });
    // By the top left, the bottom right stays.
    const nw = resizeBox(box, "nw", -0.2, 0, true);
    expect(nw).toEqual({ x: 0, y: 0.1, w: 0.6, h: 0.3 });
    // No smaller than the least size on either side, still in proportion.
    expect(resizeBox(box, "se", -1, -1, true)).toEqual({ x: 0.2, y: 0.2, w: 0.02, h: 0.01 });
    // Turned, it's the same box size; unkept, it's free.
    const size = { width: 200, height: 400 };
    const turned = resizeTurned(box, "se", 40, 0, 30, size, true);
    expect(turned.w / turned.h).toBeCloseTo(box.w / box.h, 3);
    expect(resizeBox(box, "se", 0.4, 0.01)).toMatchObject({ w: 0.8, h: 0.21 });
  });

  it("keeps a rotation from 0 up to 360, to a hundredth", () => {
    expect(tidyRotation(-90)).toBe(270);
    expect(tidyRotation(720.123)).toBe(0.12);
    expect(tidyRotation(359.999)).toBe(0);
    expect(tidyRotation(Number.NaN)).toBe(0);
  });
});

describe("designer §7: a picture dragged and zoomed within its frame", () => {
  const frame = { width: 100, height: 100 };
  const wide = { width: 200, height: 100 };
  const cover = { fit: "fill" as const, zoom: 1, focus: { x: 0.5, y: 0.5 } };

  it("follows the pointer: dragged right, more of its left side shows", () => {
    // 200 wide in a frame of 100: 100 to spare, so 25 to the right is a quarter less focus.
    expect(panFocus(frame, wide, cover, 25, 0)).toEqual({ x: 0.25, y: 0.5 });
    expect(panFocus(frame, wide, cover, -25, 0)).toEqual({ x: 0.75, y: 0.5 });
  });

  it("stops at its edges, and can't move along a side it fills exactly", () => {
    expect(panFocus(frame, wide, cover, 500, 40)).toEqual({ x: 0, y: 0.5 });
  });

  it("moves a picture smaller than its frame within it", () => {
    const contain = { ...cover, fit: "fit" as const };
    // 100 × 50 in the frame: 50 to spare down, so 25 down is half more focus.
    expect(panFocus(frame, wide, contain, 0, 25)).toEqual({ x: 0.5, y: 1 });
  });

  it("drags a turned frame along its own sides", () => {
    // Turned a quarter clockwise, the frame's across runs down the screen.
    const moved = panFocus(frame, wide, cover, 0, 25, 90);
    expect(moved.x).toBeCloseTo(0.25);
    expect(moved.y).toBe(0.5);
  });

  it("zooms 5% a click of the wheel, in when it turns up, out when down, within the limits", () => {
    expect(wheelZoom(1, -100)).toBe(1.05);
    expect(wheelZoom(1.05, -3)).toBe(1.1);
    expect(wheelZoom(2, 100)).toBe(1.95);
    expect(wheelZoom(1, 100)).toBe(1);
    expect(wheelZoom(10, -100)).toBe(10);
  });

  it("zooms 1% a click with Ctrl held too", () => {
    expect(wheelZoom(1, -100, true)).toBe(1.01);
    expect(wheelZoom(1.5, 100, true)).toBe(1.49);
  });
});
