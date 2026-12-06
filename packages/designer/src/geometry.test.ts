import { describe, expect, it } from "vitest";
import { EMPTY_DESIGN, type Layer, type TextLayer } from "./format.ts";
import {
  moveBox,
  newLayerId,
  reordered,
  resizeBox,
  tidyBox,
  tidyRotation,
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

  it("keeps a rotation from 0 up to 360, to a hundredth", () => {
    expect(tidyRotation(-90)).toBe(270);
    expect(tidyRotation(720.123)).toBe(0.12);
    expect(tidyRotation(359.999)).toBe(0);
    expect(tidyRotation(Number.NaN)).toBe(0);
  });
});
