import { describe, expect, it } from "vitest";
import { describeChange } from "./describe.ts";
import { DESIGN_VERSION, type Design, type Layer } from "./format.ts";

const text = (id: string, extra: Partial<Layer> = {}): Layer =>
  ({
    id,
    type: "text",
    box: { x: 0.1, y: 0.1, w: 0.5, h: 0.2 },
    text: "Hello",
    size: 12,
    align: "left",
    bold: false,
    italic: false,
    color: "#000000",
    ...extra,
  }) as Layer;
const design = (...layers: Layer[]): Design => ({ version: DESIGN_VERSION, layers });

describe("describeChange: a step of the history, named for the host's undo and redo", () => {
  it("names adding, removing and reordering", () => {
    expect(describeChange(design(), design(text("a")))).toEqual({
      action: "add",
      type: "text",
      count: 1,
    });
    expect(describeChange(design(text("a"), text("b")), design())).toEqual({
      action: "remove",
      type: "text",
      count: 2,
    });
    expect(describeChange(design(text("a"), text("b")), design(text("b"), text("a")))).toEqual({
      action: "reorder",
      type: "text",
    });
  });

  it("names moving, resizing and turning", () => {
    const a = text("a");
    expect(describeChange(design(a), design(text("a", { box: { ...a.box, x: 0.3 } })))).toEqual({
      action: "move",
      type: "text",
      count: 1,
    });
    expect(describeChange(design(a), design(text("a", { box: { ...a.box, w: 0.7 } })))).toEqual({
      action: "resize",
      type: "text",
      count: 1,
    });
    expect(describeChange(design(a), design(text("a", { rotation: 15 })))).toEqual({
      action: "turn",
      type: "text",
      count: 1,
    });
  });

  it("names the one property edited, or none when several were", () => {
    const a = text("a");
    expect(
      describeChange(design(a), design(text("a", { color: "#ff0000" } as Partial<Layer>))),
    ).toEqual({
      action: "edit",
      type: "text",
      count: 1,
      property: "color",
    });
    expect(
      describeChange(design(a), design(text("a", { bold: true, italic: true } as Partial<Layer>))),
    ).toMatchObject({ property: null });
    expect(describeChange(design(a), design(a))).toBeNull();
  });
});
