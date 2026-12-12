import {
  type BorderLayer,
  checkDesign,
  DEFAULT_LIMITS,
  type Design,
  type DesignLimits,
  EMPTY_DESIGN,
  type ImageLayer,
  type Layer,
  type LayerType,
  sameDesign,
  type TextLayer,
} from "./format.ts";
import { newLayerId, reordered, tidyRotation, withLayer, withoutLayer } from "./geometry.ts";

export type Unsubscribe = () => void;

// The core has no DOM or Node types; every place it runs has a console.
declare const console: { error(...data: unknown[]): void };

/** The canvas a design is drawn on (designer.md §5): its shape and unit. */
export interface Canvas {
  readonly width: number;
  readonly height: number;
  readonly unit: "mm" | "px";
}

/** What the host's picker returns: an asset, and a PDF's page in it. */
export interface AssetChoice {
  readonly asset: string;
  readonly assetPage?: number;
}

export interface DesignerOptions {
  /** The design to start with (as `setDesign`). */
  readonly design?: Design;
  readonly canvas?: Canvas;
  /** What the host takes; a commit past it is refused (an `error`). */
  readonly limits?: DesignLimits;
  /**
   * Asks the user before a layer is deleted (the elements pass the project's confirm dialog).
   * Without it, `remove` deletes at once.
   */
  readonly confirmRemove?: (layer: Layer) => Promise<boolean>;
  /** The host's picker for an image's asset; null when the user chose nothing. */
  readonly pickAsset?: (layer: ImageLayer) => Promise<AssetChoice | null>;
  /** The most steps kept to undo (100). */
  readonly historySize?: number;
}

/** Something that went wrong: the engine's own (by code) or the host's (`showError`). */
export interface DesignerError {
  readonly code: "invalid-design" | "pick-failed" | "host";
  readonly message?: string;
}

export interface DesignerState {
  /** What's shown: the draft while a change is under way, else the committed design. */
  readonly design: Design;
  /** The design as last committed: what the host saves. */
  readonly committed: Design;
  readonly drafting: boolean;
  /** The chosen layer, or null when none is chosen, or several are. */
  readonly selected: string | null;
  /** Every chosen layer, in the order chosen (Ctrl and a press adds one). */
  readonly selection: readonly string[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly error: DesignerError | null;
  readonly canvas: Canvas;
  readonly limits: DesignLimits;
}

export interface DesignerEvents {
  /** Every change of what's shown, drafts included: for live previews elsewhere. */
  readonly change: { readonly design: Design; readonly draft: boolean };
  /** A finished change, checked: the one the host saves. */
  readonly commit: {
    readonly design: Design;
    /** The design before it, for a host that describes the step (`describeChange`). */
    readonly previous: Design;
  };
  /** `layer` the one chosen (null for none or several); `layers` every one chosen. */
  readonly select: { readonly layer: Layer | null; readonly layers: readonly Layer[] };
  readonly error: DesignerError;
}
export type DesignerEventName = keyof DesignerEvents;

/** A change to a layer: any of its properties but its ID and type. */
export type LayerPatch = Partial<Omit<ImageLayer, "id" | "type">> &
  Partial<Omit<TextLayer, "id" | "type">> &
  Partial<Omit<BorderLayer, "id" | "type">>;

type Handler<K extends DesignerEventName> = (event: DesignerEvents[K]) => void;

interface Step {
  readonly design: Design;
  readonly selection: readonly string[];
}

const DEFAULT_CANVAS: Canvas = { width: 148, height: 210, unit: "mm" };

/** A new layer of each type, before the host's own starting values. */
const NEW_LAYERS: { readonly [K in LayerType]: Omit<Extract<Layer, { type: K }>, "id"> } = {
  image: {
    type: "image",
    box: { x: 0.15, y: 0.25, w: 0.7, h: 0.5 },
    asset: null,
    assetPage: 1,
    fit: "fit",
    zoom: 1,
    focus: { x: 0.5, y: 0.5 },
  },
  text: {
    type: "text",
    box: { x: 0.1, y: 0.45, w: 0.8, h: 0.1 },
    text: "",
    size: 12,
    align: "center",
    bold: false,
    italic: false,
    color: "#000000",
  },
  border: {
    type: "border",
    box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
    style: "line",
    color: "#000000",
    weight: 1,
    background: null,
    opacity: 1,
  },
};

/** A layer with a patch applied: its ID and type kept, a rotation tidied (0 is none). */
function patched(layer: Layer, patch: LayerPatch): Layer {
  const next = { ...layer, ...patch, id: layer.id, type: layer.type } as Layer & {
    rotation?: number;
    stretch?: number;
  };
  if (next.rotation !== undefined) {
    const rotation = tidyRotation(next.rotation);
    if (rotation === 0) delete next.rotation;
    else next.rotation = rotation;
  }
  // A picture drawn in its own shape has no stretch; nothing else has one.
  if (next.stretch !== undefined) {
    const stretch = Math.round(next.stretch * 100_000) / 100_000;
    if (stretch === 1 || next.type !== "image") delete next.stretch;
    else next.stretch = stretch;
  }
  return next;
}

/**
 * One design being edited (designer.md §4): the design as committed, a draft while a change is
 * under way (a drag, typing, a slider), the selected layer, and the steps to undo and redo. The
 * elements that share an instance name all draw this one state; a host reads and drives it
 * through the same methods. No DOM in here, so a host, a test or a server can use it alone.
 *
 * The widget commits; the host saves (`onCommit`). A draft is never a step to undo: a drag is
 * one step, as is typing into a field until it's left (`flush`).
 */
export class DesignerEngine {
  readonly name: string;
  private committed: Design = EMPTY_DESIGN;
  private draft: Design | null = null;
  private selection: readonly string[] = [];
  private error: DesignerError | null = null;
  private canvas: Canvas = DEFAULT_CANVAS;
  private limits: DesignLimits = DEFAULT_LIMITS;
  private confirmRemove: DesignerOptions["confirmRemove"];
  private picker: DesignerOptions["pickAsset"];
  private historySize = 100;
  private past: Step[] = [];
  private future: Step[] = [];
  private destroyed = false;
  private readonly listeners = new Set<(state: DesignerState) => void>();
  private readonly handlers = new Map<DesignerEventName, Set<(event: never) => void>>();

  constructor(name: string, options: DesignerOptions = {}) {
    this.name = name;
    this.configure(options);
  }

  /** Changes the canvas, limits and host callbacks; a `design` given is loaded (`setDesign`). */
  configure(options: DesignerOptions): void {
    if (options.canvas) this.canvas = options.canvas;
    if (options.limits) this.limits = options.limits;
    if (options.confirmRemove) this.confirmRemove = options.confirmRemove;
    if (options.pickAsset) this.picker = options.pickAsset;
    if (options.historySize !== undefined) this.historySize = Math.max(0, options.historySize);
    if (options.design) this.setDesign(options.design);
    else this.notify();
  }

  get state(): DesignerState {
    return {
      design: this.draft ?? this.committed,
      committed: this.committed,
      drafting: this.draft !== null,
      selected: this.selected,
      selection: this.selection,
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
      error: this.error,
      canvas: this.canvas,
      limits: this.limits,
    };
  }

  /** The layer with this ID as shown, if there is one. */
  layer(id: string): Layer | undefined {
    return (this.draft ?? this.committed).layers.find((l) => l.id === id);
  }

  // Events

  /** Every change of state. */
  subscribe(listener: (state: DesignerState) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  on<K extends DesignerEventName>(event: K, handler: Handler<K>): Unsubscribe {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as (event: never) => void);
    return () => set.delete(handler as (event: never) => void);
  }

  onChange = (handler: Handler<"change">): Unsubscribe => this.on("change", handler);
  onCommit = (handler: Handler<"commit">): Unsubscribe => this.on("commit", handler);
  onSelect = (handler: Handler<"select">): Unsubscribe => this.on("select", handler);
  onError = (handler: Handler<"error">): Unsubscribe => this.on("error", handler);

  private emit<K extends DesignerEventName>(event: K, payload: DesignerEvents[K]): void {
    for (const handler of [...(this.handlers.get(event) ?? [])]) {
      // A subscriber that throws doesn't stop the others.
      try {
        (handler as Handler<K>)(payload);
      } catch (e) {
        console.error(`designer "${this.name}": a ${event} handler threw`, e);
      }
    }
  }

  private notify(): void {
    const state = this.state;
    for (const listener of [...this.listeners]) {
      try {
        listener(state);
      } catch (e) {
        console.error(`designer "${this.name}": a subscriber threw`, e);
      }
    }
  }

  private fail(error: DesignerError): void {
    this.error = error;
    this.emit("error", error);
  }

  // Loading

  /**
   * Loads a design (opening a page): no commit, and the undo history starts afresh. Returns false,
   * keeping what's shown, when the host's limits refuse it.
   */
  setDesign(design: Design): boolean {
    const checked = checkDesign(design, this.limits);
    if (!checked) {
      this.fail({ code: "invalid-design" });
      this.notify();
      return false;
    }
    this.load(checked);
    this.past = [];
    this.future = [];
    this.notify();
    return true;
  }

  /**
   * Puts back the design the host last saved, after it refused a save: no commit. The history is
   * kept, without the steps the refused one leads back to, so undo goes on from there.
   */
  revert(design: Design): boolean {
    const checked = checkDesign(design, this.limits);
    if (!checked) return this.setDesign(design);
    this.load(checked);
    while (this.past.length > 0 && sameDesign(this.past.at(-1)?.design ?? EMPTY_DESIGN, checked))
      this.past.pop();
    this.future = [];
    this.notify();
    return true;
  }

  private load(design: Design): void {
    this.draft = null;
    this.committed = design;
    this.emit("change", { design, draft: false });
    this.choose(this.selection);
  }

  /** The one chosen layer, or null for none or several. */
  private get selected(): string | null {
    return this.selection.length === 1 ? (this.selection[0] ?? null) : null;
  }

  // Changes

  /** The host replaces the design as the user's own change (a template chosen): can be undone. */
  apply(design: Design): boolean {
    this.flush();
    const before = this.selection;
    this.choose([]);
    return this.commit(design, before);
  }

  /** A new layer at the front, selected; its ID, or null when the limits refuse it. */
  add(type: LayerType, init: LayerPatch = {}): string | null {
    this.flush();
    const id = newLayerId(this.committed.layers);
    const layer = patched({ ...NEW_LAYERS[type], id } as Layer, init);
    const before = this.selection;
    this.selection = [id];
    if (!this.commit(withLayer(this.committed, layer), before)) {
      this.selection = before;
      this.notify();
      return null;
    }
    this.emit("select", { layer, layers: [layer] });
    this.notify();
    return id;
  }

  /**
   * Asks the host's picker first, then adds an image layer with what it chose (as `add`); null
   * when nothing was chosen. Without a picker it adds an empty frame.
   */
  async addImage(init: LayerPatch = {}): Promise<string | null> {
    if (!this.picker) return this.add("image", init);
    const id = newLayerId(this.committed.layers);
    const frame = patched({ ...NEW_LAYERS.image, id } as Layer, init) as ImageLayer;
    try {
      const chosen = await this.picker(frame);
      if (!chosen) return null;
      return this.add("image", { ...init, asset: chosen.asset, assetPage: chosen.assetPage ?? 1 });
    } catch (e) {
      this.fail({ code: "pick-failed", message: e instanceof Error ? e.message : String(e) });
      this.notify();
      return null;
    }
  }

  /** Changes a layer; with `draft` it's only shown, until it's committed (`flush`). */
  update(id: string, patch: LayerPatch, options: { draft?: boolean } = {}): void {
    this.updateAll([[id, patch]], options);
  }

  /** Changes several layers at once (moving the chosen ones together): one step to undo. */
  updateAll(
    patches: Iterable<readonly [string, LayerPatch]>,
    options: { draft?: boolean } = {},
  ): void {
    const base = this.draft ?? this.committed;
    let next = base;
    for (const [id, patch] of patches) {
      const layer = next.layers.find((l) => l.id === id);
      if (layer) next = withLayer(next, patched(layer, patch));
    }
    if (next === base) return;
    if (!options.draft) {
      this.commit(next);
      return;
    }
    this.draft = next;
    this.emit("change", { design: next, draft: true });
    this.notify();
  }

  /** Asks first (`confirmRemove`), then deletes the layer. Whether it was deleted. */
  async remove(id: string): Promise<boolean> {
    return this.removeAll([id]);
  }

  /**
   * Deletes several layers (the chosen ones) as one step to undo, each asked about first
   * (`confirmRemove`); none if one is refused. Whether they were deleted.
   */
  async removeAll(ids: readonly string[]): Promise<boolean> {
    const layers = ids.flatMap((id) => this.layer(id) ?? []);
    if (layers.length === 0) return false;
    for (const layer of layers)
      if (this.confirmRemove && !(await this.confirmRemove(layer))) return false;
    this.flush();
    const gone = new Set(layers.map((l) => l.id));
    const next = {
      ...this.committed,
      layers: this.committed.layers.filter((l) => !gone.has(l.id)),
    };
    if (next.layers.length === this.committed.layers.length) return false;
    const before = this.selection;
    this.choose(this.selection.filter((id) => !gone.has(id)));
    return this.commit(next, before);
  }

  /** Moves a layer to place `to` (0 the back). */
  reorder(id: string, to: number): void {
    this.flush();
    this.commit(reordered(this.committed, id, to));
  }

  /** Selects a layer (or none), alone; a change still only shown is committed first. */
  select(id: string | null): void {
    this.flush();
    this.choose(id === null ? [] : [id]);
    this.notify();
  }

  /** Adds a layer to those chosen, or takes it out if it's one of them (Ctrl and a press). */
  toggle(id: string): void {
    this.flush();
    this.choose(
      this.selection.includes(id)
        ? this.selection.filter((s) => s !== id)
        : [...this.selection, id],
    );
    this.notify();
  }

  /** Chooses the layers given that there are, in order, once each. */
  private choose(ids: readonly string[]): void {
    const layers = [...new Set(ids)].flatMap((id) => this.layer(id) ?? []);
    const next = layers.map((l) => l.id);
    if (next.length === this.selection.length && next.every((id, i) => this.selection[i] === id))
      return;
    this.selection = next;
    this.emit("select", { layer: layers.length === 1 ? (layers[0] ?? null) : null, layers });
  }

  /** Commits what's only shown. Called on selection change, before the host navigates away. */
  flush(): void {
    if (this.draft) this.commit(this.draft);
  }

  /** Drops what's only shown (a drag given up with Escape). */
  cancelDraft(): void {
    if (!this.draft) return;
    this.draft = null;
    this.emit("change", { design: this.committed, draft: false });
    this.notify();
  }

  /** Asks the host's picker for an image's asset, and puts what it returns in the frame. */
  async pickAsset(id: string): Promise<void> {
    const layer = this.layer(id);
    if (!this.picker || layer?.type !== "image") return;
    try {
      const chosen = await this.picker(layer);
      if (chosen) this.update(id, { asset: chosen.asset, assetPage: chosen.assetPage ?? 1 });
    } catch (e) {
      this.fail({ code: "pick-failed", message: e instanceof Error ? e.message : String(e) });
      this.notify();
    }
  }

  /** A message the host wants shown (a refused save); null clears it. */
  showError(message: string | null): void {
    this.error = message === null ? null : { code: "host", message };
    this.notify();
  }

  /**
   * A finished change: checked against the host's limits, kept as a step to undo, and emitted
   * for the host to save. One the same as what's committed is dropped. `selectedBefore` is the
   * selection the step to undo gives back (it differs when the change selected something).
   */
  private commit(design: Design, selectedBefore: readonly string[] = this.selection): boolean {
    this.draft = null;
    const checked = checkDesign(design, this.limits);
    if (!checked) {
      this.fail({ code: "invalid-design" });
      this.emit("change", { design: this.committed, draft: false });
      this.notify();
      return false;
    }
    if (sameDesign(checked, this.committed)) {
      this.notify();
      return true;
    }
    this.past.push({ design: this.committed, selection: selectedBefore });
    if (this.past.length > this.historySize)
      this.past.splice(0, this.past.length - this.historySize);
    this.future = [];
    this.publish(checked);
    return true;
  }

  private publish(design: Design, previous: Design = this.committed): void {
    this.committed = design;
    this.error = null;
    this.emit("change", { design, draft: false });
    this.emit("commit", { design, previous });
    this.notify();
  }

  // History

  /** Goes back a step: a commit, as any change. Whether there was one. */
  undo(): boolean {
    // A draft is committed first: that ends what could be redone, so the lists are read after it.
    this.flush();
    return this.step(this.past, this.future);
  }

  /** Goes forward a step undone. */
  redo(): boolean {
    this.flush();
    return this.step(this.future, this.past);
  }

  private step(from: Step[], to: Step[]): boolean {
    const target = from.pop();
    if (!target) return false;
    const previous = this.committed;
    to.push({ design: previous, selection: this.selection });
    // The selection is the step's, looked up in the design it brings back.
    this.committed = target.design;
    this.choose(target.selection);
    this.publish(target.design, previous);
    return true;
  }

  /** Commits what's only shown, ends the instance and forgets its listeners. */
  destroy(): void {
    if (this.destroyed) return;
    this.flush();
    this.destroyed = true;
    this.listeners.clear();
    this.handlers.clear();
  }
}
