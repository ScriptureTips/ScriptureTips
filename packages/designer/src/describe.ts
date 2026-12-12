import type { Design, Layer, LayerType } from "./format.ts";

/**
 * What a step changed, for a host's undo and redo to name it ("Undo: move picture"): words are
 * the host's, from these. `count` is how many layers it changed, when it's more than one.
 */
export type DesignChange =
  | { readonly action: "add" | "remove"; readonly type: LayerType; readonly count: number }
  | { readonly action: "reorder"; readonly type: LayerType }
  | {
      readonly action: "move" | "resize" | "turn";
      readonly type: LayerType;
      readonly count: number;
    }
  | {
      readonly action: "edit";
      readonly type: LayerType;
      readonly count: number;
      /** The property changed (`text`, `color`, `fit` …), when one alone was. */
      readonly property: string | null;
    }
  | { readonly action: "replace" };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The properties of a layer that differ from another's, its box apart. */
function changed(a: Layer, b: Layer): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter(
    (k) => k !== "box" && k !== "id" && !same(a[k as keyof Layer], b[k as keyof Layer]),
  );
}

/**
 * What changed from one design to the next (a step of the engine's history: `commit`'s
 * `previous` and `design`), as plainly as it can be said; null when nothing did.
 */
export function describeChange(before: Design, after: Design): DesignChange | null {
  const was = new Map(before.layers.map((l) => [l.id, l]));
  const now = new Map(after.layers.map((l) => [l.id, l]));
  const added = after.layers.filter((l) => !was.has(l.id));
  const removed = before.layers.filter((l) => !now.has(l.id));
  if (added.length > 0 && removed.length > 0) return { action: "replace" };
  const [first] = added.length > 0 ? added : removed;
  if (first)
    return {
      action: added.length > 0 ? "add" : "remove",
      type: first.type,
      count: added.length || removed.length,
    };
  const edited = after.layers.filter((l) => !same(l, was.get(l.id)));
  if (edited.length === 0) {
    const moved = after.layers.find((l, i) => before.layers[i]?.id !== l.id);
    return moved ? { action: "reorder", type: moved.type } : null;
  }
  const one = edited[0] as Layer;
  const type = one.type;
  const count = edited.length;
  const props = new Set(edited.flatMap((l) => changed(was.get(l.id) as Layer, l)));
  const boxes = edited.filter((l) => !same(l.box, was.get(l.id)?.box));
  if (props.size === 0) {
    const resized = boxes.some((l) => {
      const b = was.get(l.id)?.box;
      return b !== undefined && (b.w !== l.box.w || b.h !== l.box.h);
    });
    return { action: resized ? "resize" : "move", type, count };
  }
  if (props.size === 1 && props.has("rotation") && boxes.length === 0)
    return { action: "turn", type, count };
  return {
    action: "edit",
    type,
    count,
    property: props.size === 1 && boxes.length === 0 ? ([...props][0] ?? null) : null,
  };
}
