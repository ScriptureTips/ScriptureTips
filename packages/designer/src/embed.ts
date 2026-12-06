import { confirmDialog } from "@scripturetips/dialogs";
import { assetInfo, type DesignerHost, removeHost, setHost, stringsOf } from "./elements/host.ts";
import { layerNames } from "./elements/model.ts";
import { fill } from "./elements/strings.ts";
import type { Canvas, DesignerEngine, DesignerOptions } from "./engine.ts";
import type { Design } from "./format.ts";
import { getDesigner, removeDesigner } from "./registry.ts";
import "./elements/index.ts";

/** An element, or a selector that finds it (the first match). */
export type Target = Element | string;

export interface DesignerConfig extends DesignerOptions {
  /** Its pictures, words, notes, guides and overlays (`DesignerHost`). */
  readonly host?: DesignerHost;
}

/**
 * Sets up a named designer for its elements: the engine's options and the host. Deleting a layer
 * asks through the host's `confirm`, or the project's dialog (`danger`), naming the layer.
 */
export function configureDesigner(name: string, config: DesignerConfig): DesignerEngine {
  const { host = {}, ...options } = config;
  setHost(name, host);
  const ask = host.confirm ?? ((o) => confirmDialog({ ...o, danger: true }));
  return getDesigner(name, {
    confirmRemove: (layer) => {
      const strings = stringsOf(name);
      // Named as the layer list names it.
      const design = getDesigner(name).state.design;
      const names = layerNames(design, strings, (a) => assetInfo(name, a)?.name);
      return ask({
        title: strings.removeTitle,
        message: fill(strings.removeMessage, { name: names[layer.id] ?? "" }),
        confirmLabel: strings.remove,
        cancelLabel: strings.cancel,
      });
    },
    ...options,
  });
}

export interface MountOptions extends Omit<DesignerConfig, "canvas"> {
  /** The canvas's shape and unit (the engine's `canvas`). */
  readonly canvasSize?: Canvas;
  /** One container for the canvas and toolbox together (`<st-designer>`)… */
  readonly element?: Target;
  /** …or each in its own. */
  readonly canvas?: Target;
  readonly toolbox?: Target;
  /** The design's name for `ScriptureTipsDesigner.get(name)`; made up if left out. */
  readonly name?: string;
  /** A finished change, to save (the engine's `commit`). */
  readonly onCommit?: (design: Design) => void;
}

export interface DesignerHandle {
  readonly name: string;
  readonly engine: DesignerEngine;
  /** Commits a draft, takes the elements off the page and ends the designer. */
  destroy(): void;
}

let counter = 0;

const find = (target: Target | undefined): Element | null =>
  !target ? null : typeof target === "string" ? document.querySelector(target) : target;

/**
 * Puts a designer on a page (designer.md §7): the canvas and toolbox in one container, or each in
 * an element of the page's choosing. Returns null when the page has no such element.
 */
export function mountDesigner(options: MountOptions): DesignerHandle | null {
  const both = find(options.element);
  const canvasAt = find(options.canvas);
  const toolboxAt = find(options.toolbox);
  if (!both && !(canvasAt && toolboxAt)) return null;
  const {
    element: _e,
    canvas: _c,
    toolbox: _t,
    name: given,
    onCommit,
    canvasSize,
    ...config
  } = options;
  const name = given ?? `designer-${++counter}`;
  const engine = configureDesigner(name, {
    ...config,
    ...(canvasSize ? { canvas: canvasSize } : {}),
  });
  const ends = onCommit ? [engine.onCommit(({ design }) => onCommit(design))] : [];
  const made: Element[] = [];
  const add = (into: Element, tag: string) => {
    const el = document.createElement(tag);
    el.setAttribute("instance", name);
    into.append(el);
    made.push(el);
  };
  if (both) add(both, "st-designer");
  else if (canvasAt && toolboxAt) {
    add(canvasAt, "st-designer-canvas");
    add(toolboxAt, "st-designer-toolbox");
  }
  return {
    name,
    engine,
    destroy() {
      for (const end of ends) end();
      for (const el of made) el.remove();
      removeDesigner(name);
      removeHost(name);
    },
  };
}
