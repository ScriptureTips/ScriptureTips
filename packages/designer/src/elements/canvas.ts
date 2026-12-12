import { html, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { styleMap } from "lit/directives/style-map.js";
import { drawnBox } from "../align.ts";
import { borderSvg } from "../border.ts";
import type { DesignerEngine, LayerPatch } from "../engine.ts";
import {
  BORDER_STYLES,
  BORDER_WEIGHT,
  type BorderLayer,
  type Box,
  type ImageLayer,
  type Layer,
  type Size,
  TEXT_ALIGNS,
  TEXT_SIZE,
  type TextAlign,
  type TextLayer,
} from "../format.ts";
import {
  CORNERS,
  type Corner,
  type GridZone,
  gridZones,
  moveBox,
  moveBoxes,
  panFocus,
  resizeTurned,
  type SnapLines,
  snapBy,
  snapResize,
  tidyBox,
  wheelZoom,
} from "../geometry.ts";
import { layerArt, layerStyle, overlays } from "./art.ts";
import { DesignerElement } from "./base.ts";
import { boxFields, numberField } from "./fields.ts";
import { assetImage, assetInfo, type Guide, gridOf, hostOf, ratioLocks, snapOf } from "./host.ts";
import { drawIcon } from "./icons.ts";
import {
  arrowStep,
  borderStyleName,
  boxPercent,
  fieldUnit,
  historyKey,
  layerNames,
  rotateKey,
  textCqw,
} from "./model.ts";
import { fill, type Strings } from "./strings.ts";
import { artStyles, canvasStyles, tokens } from "./styles.ts";

/** A pointer moved less than this (CSS pixels) is a press, not a drag. */
const DRAG_AFTER = 4;
/** How near a line, in pixels on the screen, a dragged edge or middle snaps to it. */
const SNAP_PX = 6;

/** Two presses on a text this close together (ms) open it for typing in place. */
const DOUBLE_PRESS = 450;

const ALIGN_ICONS = {
  left: "alignLeft",
  center: "alignCenter",
  right: "alignRight",
  justify: "alignJustify",
} as const satisfies Record<TextAlign, keyof Strings>;

/**
 * A press on a layer: moving its frame on the page, resizing it by a corner, or moving a picture
 * within its frame (`source` the picture's size, `frame` the frame's on the screen).
 */
type Drag = {
  readonly pointer: number;
  readonly layer: Layer;
  readonly x: number;
  readonly y: number;
  moved: boolean;
  /** The layer was already chosen when it was pressed: let go without moving, it's put down. */
  readonly chosen: boolean;
  /** Ctrl and the press added it to the layers chosen, or took it out: nothing else is done. */
  readonly toggled: boolean;
} & (
  | { readonly mode: "move" }
  /** Several chosen layers moved together: each one's box as it was. */
  | { readonly mode: "group"; readonly boxes: ReadonlyMap<string, Box> }
  | { readonly mode: "resize"; readonly corner: Corner }
  | {
      readonly mode: "pan";
      readonly layer: ImageLayer;
      readonly source: Size;
      readonly frame: Size;
    }
);

/**
 * What a layer's button has open, for which layer: its menu, or a bar (a picture's document, a
 * text's font size and alignment, or its style and color; either's size and position).
 */
interface Popup {
  readonly layer: string;
  readonly what: "menu" | "place" | "document" | "type" | "style" | "border" | "colors";
}

/**
 * After the wheel or the R key rests this long (ms), what it changed is one step to undo, however
 * many clicks or presses (a held key repeats) made it.
 */
const SETTLES = 400;

/**
 * `<st-designer-canvas>` (designer.md §7): the design being edited, at the canvas's shape. Layers
 * are chosen and resized by their corners, by mouse, pen or touch. A drag moves a layer, a
 * picture with its frame; Shift and a drag (or a drag from the picture's middle button) move a
 * picture within its frame (the owner's swap, 2026-12-10), and Shift and the wheel zoom it. A
 * drag is shown as a draft and committed when it's let go (Escape gives it up). A text is typed in place: pressed twice (a double click
 * or tap), or Enter on the chosen one, opens it; leaving it or Escape closes it. With the
 * keyboard, the arrows move the chosen layer 1 unit of the canvas (10 with Shift), R turns it 5°
 * (Shift+R back, with Ctrl 1°), Delete removes it (at once: Undo puts it back), and Ctrl+Z /
 * Ctrl+Shift+Z (or Ctrl+Y) undo and redo. The host's guides and overlays are drawn over it. The
 * chosen layer has a button just inside its top right corner (a picture's, a text's pencil),
 * whose flyout menu opens a picture's size and position, fit and document, or a text's font size
 * and alignment, style and color, and size and position. It passes the engine's events on as
 * `st-designer-change`,
 * `-commit`, `-select` and `-error`.
 */
export class StDesignerCanvas extends DesignerElement {
  static override styles = [tokens, artStyles, canvasStyles];
  static override properties = {
    ...DesignerElement.properties,
    popup: { state: true },
    fitOpen: { state: true },
    pagesOpen: { state: true },
    shift: { state: true },
    editing: { state: true },
  };

  /** What the picture's button has open: its menu, or a panel. */
  declare popup: Popup | null;
  /** The menu's *Fit* submenu is open. */
  declare fitOpen: boolean;
  /** The document panel's list of pages is open. */
  declare pagesOpen: boolean;
  /** How tall the list of pages may be before it scrolls, in CSS pixels. */
  private pagesRoom = 0;
  declare shift: boolean;
  /** The text being typed in place. */
  declare editing: string | null;

  private drag: Drag | null = null;
  /** A finger or pen down on a layer not chosen yet: chosen if it lifts without having moved. */
  private tap: { pointer: number; id: string; x: number; y: number } | null = null;

  /**
   * Whether a layer keeps its proportions as it's resized: as its size bar's chain was last set, or
   * by default a picture's yes and a text's no. Not part of the design.
   */
  private keeps(layer: Layer): boolean {
    return ratioLocks.get(this.instance)?.get(layer.id) ?? layer.type === "image";
  }

  /** The chain pressed: the layer's proportions locked, or unlocked. */
  private toggleRatio(layer: Layer): void {
    const locks = ratioLocks.get(this.instance) ?? new Map<string, boolean>();
    locks.set(layer.id, !this.keeps(layer));
    ratioLocks.set(this.instance, locks);
    this.requestUpdate();
  }

  /** The last press on a text that didn't move it: a second one soon after opens it for typing. */
  private lastPress: { readonly id: string; readonly at: number } | null = null;
  /** The last press moved what it pressed: the click that ends it isn't a press of the button. */
  private dragMoved = false;
  /** A chosen text pressed once: put down unless a second press soon after opens it for typing. */
  private putDown: ReturnType<typeof setTimeout> | undefined;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.popup = null;
    this.fitOpen = false;
    this.pagesOpen = false;
    this.shift = false;
    this.editing = null;
  }

  protected override wire(engine: DesignerEngine): (() => void)[] {
    return [
      engine.onChange((e) => this.fire("st-designer-change", e)),
      engine.onCommit((e) => this.fire("st-designer-commit", e)),
      engine.onSelect((e) => this.fire("st-designer-select", e)),
      engine.onError((e) => this.fire("st-designer-error", e)),
    ];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("keydown", this.onHistoryKey);
    window.addEventListener("keydown", this.onShift);
    window.addEventListener("keyup", this.onShift);
    window.addEventListener("blur", this.onShift);
    window.addEventListener("pointerdown", this.onOutside, true);
    window.addEventListener("click", this.onClickOutside, true);
  }

  override disconnectedCallback(): void {
    this.removeEventListener("keydown", this.onHistoryKey);
    window.removeEventListener("keydown", this.onShift);
    window.removeEventListener("keyup", this.onShift);
    window.removeEventListener("blur", this.onShift);
    window.removeEventListener("pointerdown", this.onOutside, true);
    window.removeEventListener("click", this.onClickOutside, true);
    clearTimeout(this.putDown);
    clearTimeout(this.settleTimer);
    if (this.settleTimer) this.engine?.flush();
    super.disconnectedCallback();
  }

  /** Whether Shift is held, so a picture's cursor says a drag moves its frame. */
  private readonly onShift = (e: Event) => {
    const held = e instanceof KeyboardEvent && e.shiftKey;
    if (held !== this.shift) this.shift = held;
  };

  private readonly onHistoryKey = (e: KeyboardEvent) => {
    // Typing in place, the text's own undo and its letters (an R) are the browser's.
    if (this.editing) return;
    if (this.rotate(e)) return;
    const which = historyKey(e);
    if (!which || !this.engine || hostOf(this.instance).history === "host") return;
    e.preventDefault();
    if (which === "undo") this.engine.undo();
    else this.engine.redo();
  };

  /**
   * R turns the chosen layer 5° clockwise, Shift+R back, and with Ctrl 1° (Ctrl+R isn't a reload
   * here), where the host allows turning; not while a field is being typed in. Held, it repeats,
   * and is one step to undo once it's let go.
   */
  private rotate(e: KeyboardEvent): boolean {
    const by = rotateKey(e);
    const engine = this.engine;
    const id = engine?.state.selected;
    if (by === null || !engine || !id) return false;
    if (!engine.state.limits.properties.includes("rotation")) return false;
    const at = e.composedPath()[0];
    if (
      at instanceof HTMLInputElement ||
      at instanceof HTMLSelectElement ||
      at instanceof HTMLTextAreaElement
    )
      return false;
    const layer = engine.layer(id);
    if (!layer) return false;
    e.preventDefault();
    engine.update(id, { rotation: (layer.rotation ?? 0) + by }, { draft: true });
    this.settle(engine);
    return true;
  }

  private page(): DOMRect | null {
    return this.renderRoot.querySelector(".page")?.getBoundingClientRect() ?? null;
  }

  /**
   * A press on a layer. A corner resizes it. A drag moves it on the page, a picture with its frame;
   * on a picture, with Shift held (or from its middle button, `button`, so a finger can), it moves
   * the picture within its frame (the owner's swap, 2026-12-10). A text, or a frame with no
   * picture in it yet, moves with or without Shift.
   */
  private down(e: PointerEvent, layer: Layer, corner: Corner | null, button = false): void {
    const engine = this.engine;
    const page = this.page();
    if (e.button !== 0 || this.drag || !engine || !page) return;
    clearTimeout(this.putDown);
    // A finger (or pen) scrolls the page over a layer not chosen: a tap chooses it first (the
    // owner, 2026-12-11), and only then does a drag move it.
    if (e.pointerType !== "mouse" && !corner && !button) {
      if (!engine.state.selection.includes(layer.id)) {
        this.tap = { pointer: e.pointerId, id: layer.id, x: e.clientX, y: e.clientY };
        return;
      }
    }
    const { selected, selection } = engine.state;
    const chosen = selected === layer.id;
    // Ctrl (or Cmd) and a press adds the layer to those chosen, or takes it out; a press on one of
    // several chosen keeps them all, to move together; any other press chooses the layer alone.
    const toggled = (e.ctrlKey || e.metaKey) && !corner && !button;
    if (toggled) {
      engine.toggle(layer.id);
      if (!engine.state.selection.includes(layer.id)) return;
    } else if (!selection.includes(layer.id)) engine.select(layer.id);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const at = {
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      chosen,
      toggled,
    };
    const group = engine.state.selection;
    if (group.length > 1) {
      const boxes = new Map<string, Box>();
      for (const id of group) {
        const box = engine.layer(id)?.box;
        if (box) boxes.set(id, box);
      }
      this.drag = { ...at, layer, mode: "group", boxes };
      return;
    }
    const image =
      layer.type === "image" && layer.asset
        ? assetImage(this.instance, layer.asset, layer.assetPage)
        : null;
    if (corner) this.drag = { ...at, layer, mode: "resize", corner };
    else if ((button || e.shiftKey) && layer.type === "image" && image && typeof image === "object")
      this.drag = {
        ...at,
        layer,
        mode: "pan",
        source: image,
        frame: { width: layer.box.w * page.width, height: layer.box.h * page.height },
      };
    else this.drag = { ...at, layer, mode: "move" };
  }

  /** What the drag has made of its layer where the pointer is now; null before it's a drag. */
  private dragged(e: PointerEvent): LayerPatch | null {
    const d = this.drag;
    const size = this.page();
    if (!d || d.mode === "group" || d.pointer !== e.pointerId || !size) return null;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_AFTER) return null;
    d.moved = true;
    const turned = d.layer.rotation ?? 0;
    if (d.mode === "pan") return { focus: panFocus(d.frame, d.source, d.layer, dx, dy, turned) };
    // Ctrl held does the other: a picture stretched, a text kept in proportion.
    if (d.mode === "resize") {
      const keep = this.keeps(d.layer) !== e.ctrlKey;
      const box = resizeTurned(d.layer.box, d.corner, dx, dy, turned, size, keep);
      // A turned box's edges aren't along the lines: it isn't snapped.
      const lines = turned ? null : this.snapLines([d.layer.id]);
      return { box: lines ? snapResize(box, d.corner, lines, this.snapNear(size), keep) : box };
    }
    return {
      box:
        this.snapped(
          [d.layer],
          [moveBox(d.layer.box, dx / size.width, dy / size.height)],
          size,
        )[0] ?? d.layer.box,
    };
  }

  /** How near a line an edge snaps to it: a few pixels on the screen, as fractions of the page. */
  private snapNear(size: { width: number; height: number }) {
    return { x: SNAP_PX / size.width, y: SNAP_PX / size.height };
  }

  /**
   * The lines layers snap to when snapping is on (`setSnap`), the layers `moving` left out: the
   * page's edges; the grid's lines and the bleed's edges while it shows; and each other layer's
   * edges and middle, as drawn. Null when snapping is off.
   */
  private snapLines(moving: readonly string[]): SnapLines | null {
    const engine = this.engine;
    if (!engine || !snapOf(this.instance)) return null;
    const { canvas, design } = engine.state;
    const x = [0, 1];
    const y = [0, 1];
    const cell = gridOf(this.instance);
    if (cell) {
      const guides = hostOf(this.instance).guides?.() ?? [];
      const bleed = guides.find((g) => g.kind === "bleed")?.box;
      if (bleed) {
        x.push(bleed.x, bleed.x + bleed.w);
        y.push(bleed.y, bleed.y + bleed.h);
      }
      for (const zone of gridZones(guides, canvas, cell)) {
        x.push(...zone.x);
        y.push(...zone.y);
      }
    }
    for (const layer of design.layers) {
      if (moving.includes(layer.id)) continue;
      const b = drawnBox(layer, canvas);
      x.push(b.x, b.x + b.w / 2, b.x + b.w);
      y.push(b.y, b.y + b.h / 2, b.y + b.h);
    }
    return { x, y };
  }

  /**
   * Boxes being moved together (`boxes`, the `layers`' new boxes) moved on so the box round them,
   * as drawn, snaps to the lines; as they are when snapping is off.
   */
  private snapped(layers: readonly Layer[], boxes: readonly Box[], size: DOMRect): Box[] {
    const engine = this.engine;
    const lines = this.snapLines(layers.map((l) => l.id));
    if (!engine || !lines || boxes.length === 0) return [...boxes];
    const drawn = layers.map((l, i) =>
      drawnBox({ ...l, box: boxes[i] ?? l.box }, engine.state.canvas),
    );
    const x = Math.min(...drawn.map((b) => b.x));
    const y = Math.min(...drawn.map((b) => b.y));
    const around = {
      x,
      y,
      w: Math.max(...drawn.map((b) => b.x + b.w)) - x,
      h: Math.max(...drawn.map((b) => b.y + b.h)) - y,
    };
    const by = snapBy(around, lines, this.snapNear(size));
    if (by.x === 0 && by.y === 0) return [...boxes];
    return boxes.map((b) => tidyBox({ ...b, x: b.x + by.x, y: b.y + by.y }));
  }

  /** Where a drag of several chosen layers has put each of them; null before it's a drag. */
  private groupDragged(e: PointerEvent): [string, LayerPatch][] | null {
    const d = this.drag;
    const size = this.page();
    if (d?.mode !== "group" || d.pointer !== e.pointerId || !size) return null;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_AFTER) return null;
    d.moved = true;
    const ids = [...d.boxes.keys()];
    const layers = ids.flatMap((id) => this.engine?.layer(id) ?? []);
    const moved = moveBoxes([...d.boxes.values()], dx / size.width, dy / size.height);
    const boxes = layers.length === ids.length ? this.snapped(layers, moved, size) : moved;
    return ids.flatMap((id, i) => {
      const box = boxes[i];
      return box ? [[id, { box }] as [string, LayerPatch]] : [];
    });
  }

  private readonly move = (e: PointerEvent) => {
    if (this.drag?.mode === "group") {
      const patches = this.groupDragged(e);
      if (patches) this.engine?.updateAll(patches, { draft: true });
      return;
    }
    const patch = this.dragged(e);
    if (patch && this.drag) this.engine?.update(this.drag.layer.id, patch, { draft: true });
  };

  private readonly up = (e: PointerEvent) => {
    const tap = this.tap;
    if (tap?.pointer === e.pointerId) {
      this.tap = null;
      if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) >= DRAG_AFTER) return;
      this.engine?.select(tap.id);
      // The first of two taps that open a text for typing.
      if (this.engine?.layer(tap.id)?.type === "text")
        this.lastPress = { id: tap.id, at: e.timeStamp };
      return;
    }
    if (this.drag?.pointer !== e.pointerId) return;
    const engine = this.engine;
    if (this.drag.mode === "group") {
      const patches = this.groupDragged(e);
      const { layer, moved, toggled } = this.drag;
      this.dragMoved = moved;
      this.drag = null;
      this.lastPress = null;
      if (patches) engine?.updateAll(patches, { draft: true });
      // Moved, they're put where they are; pressed without moving (no Ctrl), it's chosen alone.
      if (moved) engine?.flush();
      else if (!toggled) engine?.select(layer.id);
      return;
    }
    const patch = this.dragged(e);
    const { layer, moved, chosen, toggled } = this.drag;
    this.dragMoved = moved;
    this.drag = null;
    if (patch) {
      engine?.update(layer.id, patch, { draft: true });
      engine?.flush();
    }
    const target = e.currentTarget as Element;
    if (moved || toggled || !target.matches(".pick, .selection, .open-layer")) {
      this.lastPress = null;
      return;
    }
    // Pressed twice, by mouse, pen or finger, a text opens for typing: on it or its pencil (which
    // shows at its middle once it's chosen, under the second press), not a corner.
    if (layer.type === "text") {
      const now = e.timeStamp;
      const again = this.lastPress?.id === layer.id && now - this.lastPress.at < DOUBLE_PRESS;
      this.lastPress = again ? null : { id: layer.id, at: now };
      if (again) {
        this.startEdit(layer.id);
        return;
      }
    }
    // A press on the chosen layer itself (not its button) puts it down; a chosen text once no
    // second press has come, which would open it for typing.
    if (!chosen || target.matches(".open-layer")) return;
    if (layer.type !== "text") engine?.select(null);
    else
      this.putDown = setTimeout(() => {
        if (engine?.state.selected === layer.id && this.editing !== layer.id) engine.select(null);
      }, DOUBLE_PRESS);
  };

  /** Opens a text for typing in place, all of it chosen to type over. */
  private startEdit(id: string): void {
    clearTimeout(this.settleTimer);
    if (this.settleTimer) this.engine?.flush();
    this.settleTimer = undefined;
    this.closePopup(false);
    this.editing = id;
    void this.updateComplete.then(() => {
      const box = this.renderRoot.querySelector<HTMLTextAreaElement>(".text-edit");
      box?.focus();
      box?.select();
    });
  }

  /** Closes the text being typed: what was typed is one step to undo. */
  private endEdit(back: boolean): void {
    const id = this.editing;
    if (!id) return;
    this.engine?.flush();
    this.editing = null;
    if (back)
      void this.updateComplete.then(() =>
        this.renderRoot.querySelector<HTMLElement>(`.pick[data-id="${CSS.escape(id)}"]`)?.focus(),
      );
  }

  /**
   * Shift and the wheel zoom a picture within its frame, 5% a click (with Ctrl too, 1%); the wheel
   * alone scrolls the page, as always. A turn of the wheel is a draft, kept as one step once it
   * settles.
   */
  private wheel(e: WheelEvent, layer: Layer): void {
    const engine = this.engine;
    if (!e.shiftKey || layer.type !== "image" || !layer.asset || !engine) return;
    // With Shift, some browsers turn the wheel sideways. Each event is a click.
    const delta = e.deltaY || e.deltaX;
    if (!delta) return;
    e.preventDefault();
    if (engine.state.selected !== layer.id) engine.select(layer.id);
    const now = engine.layer(layer.id);
    if (now?.type !== "image") return;
    engine.update(layer.id, { zoom: wheelZoom(now.zoom, delta, e.ctrlKey) }, { draft: true });
    this.settle(engine);
  }

  /** A draft made by the wheel or a key, kept as one step once they rest. */
  private settle(engine: DesignerEngine): void {
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.settleTimer = undefined;
      engine.flush();
    }, SETTLES);
  }

  private readonly cancel = (e: PointerEvent) => {
    // The browser took the finger to scroll with.
    if (this.tap?.pointer === e.pointerId) this.tap = null;
    if (this.drag?.pointer !== e.pointerId) return;
    this.drag = null;
    this.engine?.cancelDraft();
  };

  private key(e: KeyboardEvent, layer: Layer): void {
    const engine = this.engine;
    if (!engine) return;
    const chosen = layer.id === engine.state.selected;
    // Tab goes to the chosen layer's button, which is after every layer in the page's order.
    if (e.key === "Tab" && !e.shiftKey && chosen) {
      e.preventDefault();
      void this.updateComplete.then(() =>
        this.renderRoot.querySelector<HTMLElement>(".open-layer")?.focus(),
      );
      return;
    }
    // Enter on the chosen text opens it for typing, as pressing it twice does.
    if (e.key === "Enter" && chosen && layer.type === "text") {
      e.preventDefault();
      this.startEdit(layer.id);
      return;
    }
    if (e.key === "Escape" && this.drag) {
      this.drag = null;
      engine.cancelDraft();
      return;
    }
    // On one of several chosen, Delete and the arrows act on them all.
    const { selection } = engine.state;
    const all = selection.length > 1 && selection.includes(layer.id) ? selection : null;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      void (all ? engine.removeAll(all) : engine.remove(layer.id));
      return;
    }
    const by = arrowStep(e.key, e.shiftKey);
    if (!by) return;
    e.preventDefault();
    const { canvas } = engine.state;
    if (all) {
      engine.updateAll(
        all.flatMap((id) => {
          const box = engine.layer(id)?.box;
          return box
            ? [
                [
                  id,
                  {
                    box: tidyBox({
                      ...box,
                      x: box.x + by[0] / canvas.width,
                      y: box.y + by[1] / canvas.height,
                    }),
                  },
                ] as [string, LayerPatch],
              ]
            : [];
        }),
      );
      return;
    }
    engine.select(layer.id);
    const now = engine.layer(layer.id)?.box ?? layer.box;
    // No snapping: a step near an edge has to be able to leave it.
    const box = { ...now, x: now.x + by[0] / canvas.width, y: now.y + by[1] / canvas.height };
    engine.update(layer.id, { box: tidyBox(box) });
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    const engine = this.engine;
    if (this.popup && engine?.state.selected !== this.popup.layer) {
      this.popup = null;
      this.fitOpen = false;
      this.pagesOpen = false;
    }
    // Another layer chosen (or this one gone, by Undo): the typing is over.
    if (this.editing && engine?.state.selected !== this.editing) {
      engine?.flush();
      this.editing = null;
    }
  }

  override render() {
    const engine = this.engine;
    if (!engine) return nothing;
    const { design, canvas, selected, selection } = engine.state;
    const strings = this.strings;
    const names = layerNames(design, strings, (a) => assetInfo(this.instance, a)?.name);
    const chosen = design.layers.find((l) => l.id === selected);
    // Every chosen layer has its outline; one alone has its corners and its button too.
    const outlined = design.layers.filter((l) => selection.includes(l.id));
    const typing = chosen?.type === "text" && chosen.id === this.editing ? chosen : null;
    const guides = hostOf(this.instance).guides?.() ?? [];
    return html`<div
      class=${this.shift ? "page shift" : "page"}
      part="page"
      role="group"
      aria-label=${strings.canvas}
      style=${styleMap({
        aspectRatio: `${canvas.width} / ${canvas.height}`,
        "--_ratio": String(canvas.width / canvas.height),
      })}
    >
      <div class="art">
        <button
          type="button"
          class="paper"
          tabindex="-1"
          aria-label=${strings.deselect}
          @click=${() => engine.select(null)}
        ></button>
        ${design.layers.map(
          (layer) =>
            html`<button
              type="button"
              class=${
                layer.type === "image" && layer.asset
                  ? "layer pick picture"
                  : layer.id === typing?.id
                    ? "layer pick typing"
                    : "layer pick"
              }
              part="layer"
              data-id=${layer.id}
              style=${layerStyle(layer)}
              aria-label=${names[layer.id] ?? ""}
              aria-pressed=${selection.includes(layer.id) ? "true" : "false"}
              @click=${(e: MouseEvent) => {
                // The pointer's presses are taken on letting go (up); this is the keyboard's
                // (Space), which puts the chosen layer down as a second press does, and with Ctrl
                // adds it to those chosen or takes it out.
                if (e.detail !== 0) return;
                if (e.ctrlKey || e.metaKey) engine.toggle(layer.id);
                else engine.select(selected === layer.id ? null : layer.id);
              }}
              @pointerdown=${(e: PointerEvent) => this.down(e, layer, null)}
              @pointermove=${this.move}
              @pointerup=${this.up}
              @pointercancel=${this.cancel}
              @keydown=${(e: KeyboardEvent) => this.key(e, layer)}
              @wheel=${(e: WheelEvent) => this.wheel(e, layer)}
            >
              ${layerArt(this.instance, layer, canvas)}
            </button>`,
        )}
        ${typing ? this.textEdit(typing) : nothing}
        ${overlays(this.instance, design, canvas)}
      </div>
      ${this.grid(guides)}
      ${guides.map(
        (g) =>
          html`<span
            class="guide"
            part="guide"
            data-kind=${g.kind}
            aria-hidden="true"
            style=${styleMap(boxPercent(g.box))}
          ></span>`,
      )}
      ${outlined.map((one) => this.outline(one, outlined.length === 1, typing?.id === one.id))}
      ${
        // Kept in the page while the layer is chosen, hidden rather than removed: taking it out
        // from under the pointer sets Firefox off redrawing it every frame (leave, enter, again).
        chosen ? this.layerButton(chosen, names[chosen.id] ?? "") : nothing
      }
    </div>`;
  }

  /**
   * The grid, when the host shows one (`setGrid`): dashed lines counted from each print area's
   * edges, in to its middle and out to the paper's and the bleed's edges (`gridZones`).
   */
  private grid(guides: readonly Guide[]) {
    const cell = gridOf(this.instance);
    const canvas = this.engine?.state.canvas;
    if (!cell || !canvas) return nothing;
    const lines = gridZones(guides, canvas, cell).map((zone) => this.gridIn(zone));
    return html`<span class="grid" part="grid" aria-hidden="true">${lines}</span>`;
  }

  /** One zone's grid lines, across and down it. */
  private gridIn({ box, x, y }: GridZone) {
    const pct = (v: number) => `${v * 100}%`;
    const across = x.map(
      (at) =>
        html`<span
          class="grid-line"
          data-axis="x"
          style=${styleMap({ left: pct(at), top: pct(box.y), height: pct(box.h) })}
        ></span>`,
    );
    const down = y.map(
      (at) =>
        html`<span
          class="grid-line"
          data-axis="y"
          style=${styleMap({ top: pct(at), left: pct(box.x), width: pct(box.w) })}
        ></span>`,
    );
    return html`${across}${down}`;
  }

  /**
   * A chosen layer's outline, taking the presses inside it over the layers in front of it; a layer
   * chosen alone has corners to resize it by.
   */
  private outline(chosen: Layer, alone: boolean, typing: boolean) {
    return html`<span class="chosen" style=${layerStyle(chosen)}
              ><span
                class=${
                  typing
                    ? "selection typing"
                    : chosen.type === "image" && chosen.asset
                      ? "selection picture"
                      : "selection"
                }
                part="selection"
                aria-hidden="true"
                @pointerdown=${(e: PointerEvent) => this.down(e, chosen, null)}
                @pointermove=${this.move}
                @pointerup=${this.up}
                @pointercancel=${this.cancel}
                @wheel=${(e: WheelEvent) => this.wheel(e, chosen)}
              ></span>
              ${
                alone
                  ? CORNERS.map(
                      (corner) =>
                        html`<span
                    class="handle"
                    part="handle"
                    data-corner=${corner}
                    aria-hidden="true"
                    style=${styleMap({
                      left: corner.endsWith("e") ? "100%" : "0",
                      top: corner.startsWith("s") ? "100%" : "0",
                    })}
                    @pointerdown=${(e: PointerEvent) => {
                      e.preventDefault();
                      this.down(e, chosen, corner);
                    }}
                    @pointermove=${this.move}
                    @pointerup=${this.up}
                    @pointercancel=${this.cancel}
                  ></span>`,
                    )
                  : nothing
              }</span
            >`;
  }

  /**
   * The text being typed in place: a box over it, in its place, turn and type, with the text
   * under it hidden. Each letter is shown at once; it's one step to undo when it's closed.
   */
  private textEdit(layer: TextLayer) {
    const engine = this.engine;
    if (!engine) return nothing;
    const { canvas, limits } = engine.state;
    return html`<textarea
      class="layer text-edit"
      part="text-edit"
      aria-label=${this.strings.text}
      maxlength=${limits.maxText}
      spellcheck="true"
      ?data-justify=${layer.align === "justify"}
      style=${styleMap({
        left: `${layer.box.x * 100}%`,
        top: `${layer.box.y * 100}%`,
        width: `${layer.box.w * 100}%`,
        height: `${layer.box.h * 100}%`,
        ...(layer.rotation ? { transform: `rotate(${layer.rotation}deg)` } : {}),
        fontSize: `${textCqw(layer.size, canvas)}cqw`,
        textAlign: layer.align,
        fontWeight: layer.bold ? "700" : "400",
        fontStyle: layer.italic ? "italic" : "normal",
        color: layer.color,
      })}
      .value=${live(layer.text)}
      @input=${(e: Event) =>
        engine.update(
          layer.id,
          { text: (e.currentTarget as HTMLTextAreaElement).value.replaceAll("\0", "") },
          { draft: true },
        )}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        this.endEdit(true);
      }}
      @blur=${() => this.endEdit(false)}
    ></textarea>`;
  }

  /**
   * The chosen layer's button, just inside its top right corner (the owner, 2026-12-10): a
   * picture's, or a text's pencil. Shown while the layer is chosen, not while its text is typed. It
   * opens a flyout menu under itself: for a picture, *Size and position* and *Document* open a bar,
   * and *Fit* a submenu that sets the fit at once; for a text, *Font size and alignment*, *Style
   * and color* and *Size and position* open a bar. A drag that starts on it moves a picture within
   * its frame.
   */
  private layerButton(layer: Layer, name: string) {
    const id = layer.id;
    const open = this.popup?.layer === id ? this.popup.what : null;
    const opens = {
      image: [this.strings.openPicture, "open-picture", "picture"],
      text: [this.strings.openText, "open-text", "pencil"],
      border: [this.strings.openBorder, "open-border", "border"],
    } as const;
    const [words, part, icon] = opens[layer.type];
    const label = fill(words, { name });
    return html`<button
        type="button"
        class="open-layer"
        part=${part}
        ?hidden=${this.editing === id}
        aria-label=${label}
        title=${label}
        aria-haspopup="menu"
        aria-expanded=${open === "menu" ? "true" : "false"}
        style=${styleMap(this.corner(layer))}
        @pointerdown=${(e: PointerEvent) => this.down(e, layer, null, true)}
        @pointermove=${this.move}
        @pointerup=${this.up}
        @pointercancel=${this.cancel}
        @wheel=${(e: WheelEvent) => this.wheel(e, layer)}
        @keydown=${(e: KeyboardEvent) => this.iconKey(e, layer)}
        @click=${() => {
          if (this.dragMoved) {
            this.dragMoved = false;
            return;
          }
          // The second of two presses, which opened the text for typing.
          if (this.editing === id) return;
          if (open === "menu") this.closePopup();
          else this.openPopup(id, "menu");
        }}
      >
        ${drawIcon(icon)}
      </button>
      ${
        open === "menu"
          ? layer.type === "image"
            ? this.pictureMenu(layer, label)
            : this.textMenu(layer, label)
          : open === "place"
            ? this.placePanel(layer)
            : open === "document" && layer.type === "image"
              ? this.documentPanel(layer)
              : open === "type" && layer.type === "text"
                ? this.typePanel(layer)
                : open === "style" && layer.type === "text"
                  ? this.stylePanel(layer)
                  : open === "border" && layer.type === "border"
                    ? this.borderPanel(layer)
                    : open === "colors" && layer.type === "border"
                      ? this.colorsPanel(layer)
                      : nothing
      }`;
  }

  /**
   * The middle of a layer's button: just inside its top right corner as drawn (a turned layer's
   * corner furthest up and to the right, in along its own sides), clear of the corner's handle.
   */
  private corner(layer: Layer) {
    const { x, y, w, h } = layer.box;
    const page = this.page();
    const turn = ((layer.rotation ?? 0) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const [rx, ry] =
      page && page.width > 0 && page.height > 0
        ? [(w * page.width) / 2, (h * page.height) / 2]
        : [w / 2, h / 2];
    // The corners from the middle, as their signs across and down; the top right one first.
    let best = { sx: 1, sy: -1, far: Number.NEGATIVE_INFINITY };
    for (const [sx, sy] of [
      [1, -1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const far = sx * rx * cos - sy * ry * sin - (sx * rx * sin + sy * ry * cos);
      if (far > best.far + 0.001) best = { sx, sy, far };
    }
    const { sx, sy } = best;
    const at =
      page && layer.rotation && page.width > 0 && page.height > 0
        ? {
            x: x + w / 2 + (sx * rx * cos - sy * ry * sin) / page.width,
            y: y + h / 2 + (sx * rx * sin + sy * ry * cos) / page.height,
          }
        : { x: x + w, y };
    // Half the button, and a little, in from the corner.
    const inward = 1.625;
    return {
      left: `calc(${at.x * 100}% + ${(-sx * cos + sy * sin) * inward}rem)`,
      top: `calc(${at.y * 100}% + ${(-sx * sin - sy * cos) * inward}rem)`,
    };
  }

  /** A menu or bar opens under the button, its left side with the button's. */
  private placed(layer: Layer) {
    const { left, top } = this.corner(layer);
    return { left: `calc(${left} - 1.375rem)`, top: `calc(${top} + 1.625rem)` };
  }

  /**
   * Keeps the button and what it opens in the window, as a flyout menu is: a menu or bar past the
   * window's right goes with the button's right side, and past its foot over the button. The fit's
   * submenu past the right opens to the left, and with no room there either (a phone) inside the
   * menu, under *Fit*.
   */
  private keepInView(): void {
    const button = this.renderRoot.querySelector<HTMLElement>(".open-layer");
    if (!button) return;
    const edge = 4;
    const right = document.documentElement.clientWidth - edge;
    button.style.marginLeft = "";
    const over = button.getBoundingClientRect().right - right;
    if (over > 0) button.style.marginLeft = `${-over}px`;
    const popup = this.renderRoot.querySelector<HTMLElement>(".popup:not(.submenu)");
    if (!popup) return;
    popup.style.translate = "";
    const submenu = popup.querySelector<HTMLElement>(".submenu");
    if (submenu) delete submenu.dataset["place"];
    const at = popup.getBoundingClientRect();
    const by = button.getBoundingClientRect();
    let dx = at.right > right ? by.right - at.width - at.left : 0;
    dx = Math.max(dx, edge - at.left);
    if (dx) popup.style.translate = `${dx}px`;
    if (submenu && submenu.getBoundingClientRect().right > right) {
      submenu.dataset["place"] = "left";
      if (submenu.getBoundingClientRect().left < edge) submenu.dataset["place"] = "under";
    }
    // Measured again: the submenu inside the menu makes it taller.
    const now = popup.getBoundingClientRect();
    const above = now.bottom > window.innerHeight - edge && by.top - now.height - edge > 0;
    const dy = above ? by.top - edge - now.height - now.top : 0;
    if (dx || dy) popup.style.translate = `${dx}px ${dy}px`;
    popup.dataset["side"] = above ? "above" : "below";
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    this.keepInView();
    // Measured again once what's inside it (the color field's own elements) has taken its width:
    // on a phone a bar made wider than it was is kept in the window too.
    cancelAnimationFrame(this.viewFrame);
    this.viewFrame = requestAnimationFrame(() => this.keepInView());
  }

  private viewFrame = 0;

  /** Shift+Tab goes back to the picture, Tab on to the layer after it (or out of the canvas). */
  private iconKey(e: KeyboardEvent, layer: Layer): void {
    if (e.key === "ArrowDown" && !this.popup) {
      e.preventDefault();
      this.openPopup(layer.id, "menu");
      return;
    }
    if (e.key !== "Tab") return;
    const picks = [...this.renderRoot.querySelectorAll<HTMLElement>(".pick")];
    const own = picks.findIndex((p) => p.dataset["id"] === layer.id);
    const to = e.shiftKey ? picks[own] : picks[own + 1];
    if (!to) return;
    e.preventDefault();
    to.focus();
  }

  /** Opens the menu or a panel, and puts the keyboard in it. */
  private openPopup(layer: string, what: Popup["what"]): void {
    // A press before a bar was opened (the menu's own press aside) isn't the first of two.
    if (what !== "menu") this.lastPress = null;
    this.popup = { layer, what };
    this.fitOpen = false;
    this.pagesOpen = false;
    void this.updateComplete.then(() =>
      this.renderRoot
        .querySelector<HTMLElement>(
          what === "menu"
            ? ".layer-menu [role='menuitem']"
            : ".popup input, .popup button, .popup st-color-field",
        )
        ?.focus(),
    );
  }

  /** Closes what the button opened; with `back`, the keyboard goes back to the button. */
  private closePopup(back = true): void {
    if (!this.popup) return;
    this.lastPress = null;
    this.popup = null;
    this.fitOpen = false;
    this.pagesOpen = false;
    if (back)
      void this.updateComplete.then(() =>
        this.renderRoot.querySelector<HTMLElement>(".open-layer")?.focus(),
      );
  }

  /** A press anywhere but the button and what it opened closes it. */
  private readonly onOutside = (e: PointerEvent) => {
    if (!this.popup) return;
    const inside = e
      .composedPath()
      .some((n) => n instanceof Element && n.matches(".popup, .open-layer"));
    if (!inside) this.closePopup(false);
  };

  /**
   * A click outside the designer puts the chosen layer down: anywhere but this canvas, this
   * instance's other elements (its toolbox, with the host's sections slotted in it) and a dialog
   * (a picker or a question the designer asked). A click, not a press, so a scroll bar dragged
   * doesn't.
   */
  private readonly onClickOutside = (e: MouseEvent) => {
    const engine = this.engine;
    if (!engine?.state.selection.length || this.drag) return;
    const inside = e
      .composedPath()
      .some(
        (n) =>
          n === this ||
          (n instanceof DesignerElement && n.instance === this.instance) ||
          (n instanceof Element &&
            (n.localName === "dialog" || n.matches('[role="dialog"], [role="alertdialog"]'))),
      );
    if (!inside) engine.select(null);
  };

  /** Escape closes the menu or panel (a submenu or page list first); Tab leaves it, closed. */
  private popupKey(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (this.fitOpen) {
        this.fitOpen = false;
        void this.updateComplete.then(() =>
          this.renderRoot.querySelector<HTMLElement>(".layer-menu .has-sub")?.focus(),
        );
      } else if (this.pagesOpen) {
        this.pagesOpen = false;
        void this.updateComplete.then(() =>
          this.renderRoot.querySelector<HTMLElement>(".popup .name")?.focus(),
        );
      } else this.closePopup();
      return;
    }
    if (e.key === "Tab" && this.popup?.what === "menu") this.closePopup(false);
  }

  /** Up and down (Home, End) through a menu's items; right opens a submenu, left closes it. */
  private menuKey(e: KeyboardEvent): void {
    const at = e.composedPath()[0] as HTMLElement;
    const menu = at.closest("[role='menu']");
    if (!menu) return;
    const items = [
      ...menu.querySelectorAll<HTMLElement>(
        ":scope > [role^='menuitem'], :scope > .sub > [role^='menuitem']",
      ),
    ];
    const i = items.indexOf(at);
    const to =
      e.key === "ArrowDown"
        ? (i + 1) % items.length
        : e.key === "ArrowUp"
          ? (i + items.length - 1) % items.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? items.length - 1
              : null;
    if (to !== null) {
      e.preventDefault();
      items[to]?.focus();
      return;
    }
    if (e.key === "ArrowRight" && at.classList.contains("has-sub")) {
      e.preventDefault();
      this.fitOpen = true;
      void this.updateComplete.then(() =>
        this.renderRoot.querySelector<HTMLElement>(".submenu [role='menuitemradio']")?.focus(),
      );
    } else if (e.key === "ArrowLeft" && menu.classList.contains("submenu")) {
      e.preventDefault();
      this.fitOpen = false;
      void this.updateComplete.then(() =>
        this.renderRoot.querySelector<HTMLElement>(".layer-menu .has-sub")?.focus(),
      );
    }
  }

  /** The button's menu, under it: *Size and position*, *Fit* (its submenu) and *Document*. */
  private pictureMenu(layer: ImageLayer, label: string) {
    const strings = this.strings;
    const engine = this.engine;
    const cover = layer.fit === "fill";
    const fit = (to: "fill" | "fit") => {
      if (layer.fit !== to) engine?.update(layer.id, { fit: to });
      this.closePopup();
    };
    return html`<div
      class="popup layer-menu"
      part="picture-menu"
      role="menu"
      aria-label=${label}
      style=${styleMap(this.placed(layer))}
      @keydown=${(e: KeyboardEvent) => {
        this.menuKey(e);
        this.popupKey(e);
      }}
    >
      <button
        type="button"
        role="menuitem"
        tabindex="-1"
        @pointerenter=${() => {
          this.fitOpen = false;
        }}
        @click=${() => this.openPopup(layer.id, "place")}
      >
        ${drawIcon("move")}<span>${strings.placeSize}</span>
      </button>
      <div class="sub">
        <button
          type="button"
          role="menuitem"
          class="has-sub"
          tabindex="-1"
          aria-haspopup="menu"
          aria-expanded=${this.fitOpen ? "true" : "false"}
          @pointerenter=${() => {
            this.fitOpen = true;
          }}
          @click=${() => {
            this.fitOpen = true;
          }}
        >
          ${drawIcon(cover ? "cover" : "contain")}<span>${strings.fit}</span>${drawIcon("chevron")}
        </button>
        ${
          this.fitOpen
            ? html`<div class="popup submenu" role="menu" aria-label=${strings.fit}>
                <button
                  type="button"
                  role="menuitemradio"
                  tabindex="-1"
                  aria-checked=${cover ? "true" : "false"}
                  title=${strings.fitFill}
                  @click=${() => fit("fill")}
                >
                  ${drawIcon("cover")}<span>${strings.fitCover}</span>
                </button>
                <button
                  type="button"
                  role="menuitemradio"
                  tabindex="-1"
                  aria-checked=${cover ? "false" : "true"}
                  title=${strings.fitFit}
                  @click=${() => fit("fit")}
                >
                  ${drawIcon("contain")}<span>${strings.fitContain}</span>
                </button>
              </div>`
            : nothing
        }
      </div>
      <button
        type="button"
        role="menuitem"
        tabindex="-1"
        @pointerenter=${() => {
          this.fitOpen = false;
        }}
        @click=${() => this.chooseDocument(layer)}
      >
        ${drawIcon("document")}<span>${strings.document}</span>
      </button>
    </div>`;
  }

  /**
   * The text's button's menu, under it: *Font size and alignment*, *Style and color*, and *Size
   * and position*, each a bar over the button.
   */
  private textMenu(layer: TextLayer | BorderLayer, label: string) {
    const strings = this.strings;
    const item = (icon: Parameters<typeof drawIcon>[0], words: string, what: Popup["what"]) =>
      html`<button
        type="button"
        role="menuitem"
        tabindex="-1"
        @click=${() => this.openPopup(layer.id, what)}
      >
        ${drawIcon(icon)}<span>${words}</span>
      </button>`;
    return html`<div
      class="popup layer-menu"
      part="text-menu"
      role="menu"
      aria-label=${label}
      style=${styleMap(this.placed(layer))}
      @keydown=${(e: KeyboardEvent) => {
        this.menuKey(e);
        this.popupKey(e);
      }}
    >
      ${
        layer.type === "text"
          ? [
              item("fontSize", strings.fontSizeAlign, "type"),
              item("palette", strings.styleColor, "style"),
            ]
          : [
              item("border", strings.borderStyle, "border"),
              item("palette", strings.colors, "colors"),
            ]
      }
      ${item("move", strings.placeSize, "place")}
    </div>`;
  }

  /** The border's style, a swatch of each, and its thickness, in a bar centered over its button. */
  private borderPanel(layer: BorderLayer) {
    const engine = this.engine;
    if (!engine) return nothing;
    const strings = this.strings;
    // Each swatch is the style itself, small, in the border's color; None, a background alone.
    const swatch = (style: BorderLayer["style"]) => {
      const shown = style === "none" ? { background: "#d5dce3", opacity: 1 } : { background: null };
      const svg = borderSvg({ ...layer, style, weight: 1.6, ...shown }, 44, 32, 1);
      const name = borderStyleName(style, strings);
      return html`<button
        type="button"
        class="swatch"
        aria-label=${name}
        title=${name}
        aria-pressed=${layer.style === style ? "true" : "false"}
        @click=${() => {
          if (layer.style !== style) engine.update(layer.id, { style });
        }}
      >
        <img src=${`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt="" />
      </button>`;
    };
    return html`<div
      class="popup bar border-bar"
      part="border-style"
      role="group"
      aria-label=${strings.borderStyle}
      style=${styleMap(this.placed(layer))}
      @keydown=${(e: KeyboardEvent) => this.popupKey(e)}
    >
      <span class="swatches">${BORDER_STYLES.map(swatch)}</span>
      ${numberField(
        strings.thickness,
        layer.weight,
        { ...BORDER_WEIGHT, step: 0.25 },
        (weight) => engine.update(layer.id, { weight }),
        strings.thicknessShort,
      )}
    </div>`;
  }

  /**
   * The border's colors, in a bar centered over its button: the border's, and the background's
   * (or none) with how solid it is.
   */
  private colorsPanel(layer: BorderLayer) {
    const engine = this.engine;
    if (!engine) return nothing;
    const strings = this.strings;
    const color = (
      label: string,
      value: string,
      set: (v: string) => LayerPatch,
      opened?: () => void,
    ) => this.colorField(layer.id, label, value, set, opened);
    return html`<div
      class="popup bar"
      part="colors"
      role="group"
      aria-label=${strings.colors}
      style=${styleMap(this.placed(layer))}
      @keydown=${(e: KeyboardEvent) => this.popupKey(e)}
    >
      ${color(strings.borderColor, layer.color, (color) => ({ color }))}
      ${color(
        strings.background,
        layer.background ?? "#ffffff",
        (background) => ({ background }),
        // With no background the swatch already says white: opening it turns the background on.
        () => {
          if (layer.background === null) engine.update(layer.id, { background: "#ffffff" });
        },
      )}
      <button
        type="button"
        class="toggle"
        aria-label=${strings.noBackground}
        title=${strings.noBackground}
        aria-pressed=${layer.background === null ? "true" : "false"}
        @click=${() =>
          engine.update(layer.id, { background: layer.background === null ? "#ffffff" : null })}
      >
        ${drawIcon("noFill")}
      </button>
      ${numberField(
        strings.opacity,
        Math.round(layer.opacity * 100),
        { min: 0, max: 100, step: 1 },
        (percent) => engine.update(layer.id, { opacity: percent / 100 }),
        strings.opacityShort,
      )}
    </div>`;
  }

  /** The text's font size and alignment, in a bar centered over its button. */
  private typePanel(layer: TextLayer) {
    const engine = this.engine;
    if (!engine) return nothing;
    const strings = this.strings;
    return html`<div
      class="popup bar"
      part="type"
      role="group"
      aria-label=${strings.fontSizeAlign}
      style=${styleMap(this.placed(layer))}
      @keydown=${(e: KeyboardEvent) => this.popupKey(e)}
    >
      ${numberField(
        engine.state.canvas.unit === "mm" ? strings.sizePt : strings.sizePx,
        layer.size,
        TEXT_SIZE,
        (size) => engine.update(layer.id, { size }),
        strings.sizeShort,
      )}
      <span class="toggles" role="group" aria-label=${strings.align}>
        ${TEXT_ALIGNS.map(
          (a) =>
            html`<button
              type="button"
              class="toggle"
              aria-label=${strings[ALIGN_ICONS[a]]}
              title=${strings[ALIGN_ICONS[a]]}
              aria-pressed=${layer.align === a ? "true" : "false"}
              @click=${() => {
                if (layer.align !== a) engine.update(layer.id, { align: a });
              }}
            >
              ${drawIcon(ALIGN_ICONS[a])}
            </button>`,
        )}
      </span>
    </div>`;
  }

  /** A layer's color, picked: a draft while it's dragged, one undo step once settled on. */
  private colorField(
    id: string,
    label: string,
    value: string,
    set: (v: string) => LayerPatch,
    opened?: () => void,
  ) {
    return html`<st-color-field
      .label=${label}
      .value=${value}
      .strings=${this.strings}
      @color-open=${opened}
      @color-input=${(e: CustomEvent<string>) =>
        this.engine?.update(id, set(e.detail), { draft: true })}
      @color-change=${() => this.engine?.flush()}
    ></st-color-field>`;
  }

  /** The text's bold, italic and color, in a bar centered over its button. */
  private stylePanel(layer: TextLayer) {
    const engine = this.engine;
    if (!engine) return nothing;
    const strings = this.strings;
    const toggle = (what: "bold" | "italic") =>
      html`<button
        type="button"
        class="toggle"
        aria-label=${strings[what]}
        title=${strings[what]}
        aria-pressed=${layer[what] ? "true" : "false"}
        @click=${() => engine.update(layer.id, { [what]: !layer[what] })}
      >
        ${drawIcon(what)}
      </button>`;
    return html`<div
      class="popup bar"
      part="style"
      role="group"
      aria-label=${strings.styleColor}
      style=${styleMap(this.placed(layer))}
      @keydown=${(e: KeyboardEvent) => this.popupKey(e)}
    >
      <span class="toggles">${toggle("bold")}${toggle("italic")}</span>
      ${this.colorField(layer.id, strings.color, layer.color, (color) => ({ color }))}
    </div>`;
  }

  /**
   * The layer's place and size, in a panel centered over its button: its position above its size,
   * and between width and height a chain, locking its proportions or not.
   */
  private placePanel(layer: Layer) {
    const engine = this.engine;
    if (!engine) return nothing;
    const strings = this.strings;
    const display = hostOf(this.instance).displayUnit;
    const { unit } = fieldUnit(engine.state.canvas, display);
    return html`<div
      class="popup bar place"
      part="place"
      role="group"
      aria-label=${fill(strings.placeSizeOf, { unit })}
      style=${styleMap(this.placed(layer))}
      @keydown=${(e: KeyboardEvent) => this.popupKey(e)}
    >
      ${(() => {
        const keep = this.keeps(layer);
        const [x, y, w, h] = boxFields(engine, layer, strings, display, true, keep);
        return html`<div class="row">
            ${x}<span class="chain-space"></span>${y}<span class="unit" aria-hidden="true"
              >${unit}</span
            >
          </div>
          <div class="row">
            ${w}<button
              type="button"
              class="toggle chain"
              aria-label=${strings.keepRatio}
              aria-pressed=${keep ? "true" : "false"}
              title=${strings.keepRatio}
              @click=${() => this.toggleRatio(layer)}
            >
              ${drawIcon(keep ? "chain" : "chainBroken")}</button
            >${h}<span class="unit" aria-hidden="true">${unit}</span>
          </div>`;
      })()}
    </div>`;
  }

  /**
   * The menu's *Document*: straight to the host's picker (the owner, 2026-12-12), but for a
   * document of several pages the bar below, the only place its page is chosen.
   */
  private chooseDocument(layer: ImageLayer): void {
    const pages = layer.asset ? (assetInfo(this.instance, layer.asset)?.pages ?? 1) : 1;
    if (pages > 1) {
      this.openPopup(layer.id, "document");
      return;
    }
    this.closePopup(true);
    void this.engine?.pickAsset(layer.id);
  }

  /**
   * The picture's document, in a bar centered over its button: its name, which for a document of
   * several pages names the page and opens a list of every page, and a pencil to choose another
   * (the host's picker).
   */
  private documentPanel(layer: ImageLayer) {
    const engine = this.engine;
    if (!engine) return nothing;
    const strings = this.strings;
    const info = layer.asset ? assetInfo(this.instance, layer.asset) : null;
    const name = !layer.asset
      ? strings.noPicture
      : info === null
        ? strings.missing
        : (info?.name ?? "…");
    const pages = info?.pages ?? 1;
    const change = layer.asset ? strings.change : strings.choose;
    return html`<div
      class="popup document"
      part="document"
      role="group"
      aria-label=${strings.document}
      style=${styleMap(this.placed(layer))}
      @keydown=${(e: KeyboardEvent) => {
        if (this.pagesOpen) this.menuKey(e);
        this.popupKey(e);
      }}
    >
      ${
        pages > 1
          ? html`<button
              type="button"
              class="name"
              aria-haspopup="menu"
              aria-expanded=${this.pagesOpen ? "true" : "false"}
              @click=${() => this.togglePages()}
            >
              <span>${fill(strings.documentPage, { name, page: layer.assetPage })}</span
              >${drawIcon("caret")}
            </button>`
          : html`<span class="name">${name}</span>`
      }
      <button
        type="button"
        class="pencil"
        aria-label=${change}
        title=${change}
        @click=${() => {
          this.pagesOpen = false;
          void engine.pickAsset(layer.id);
        }}
      >
        ${drawIcon("pencil")}
      </button>
      ${
        this.pagesOpen
          ? html`<div
              class="pages"
              role="menu"
              aria-label=${fill(strings.pagesOf, { name })}
              style=${styleMap({ maxHeight: `min(30rem, ${this.pagesRoom}px)` })}
            >
              ${Array.from({ length: pages }, (_, k) => k + 1).map(
                (page) =>
                  html`<button
                    type="button"
                    role="menuitemradio"
                    tabindex="-1"
                    aria-checked=${page === layer.assetPage ? "true" : "false"}
                    @click=${() => {
                      if (page !== layer.assetPage) engine.update(layer.id, { assetPage: page });
                      this.pagesOpen = false;
                      void this.updateComplete.then(() =>
                        this.renderRoot.querySelector<HTMLElement>(".popup .name")?.focus(),
                      );
                    }}
                  >
                    ${fill(strings.pageItem, { page })}
                  </button>`,
              )}
            </div>`
          : nothing
      }
    </div>`;
  }

  /**
   * Opens or closes the list of pages, under the name (over it when the bar is over the picture):
   * away from the picture. It scrolls past 30rem or the room the window has that way, whichever is
   * smaller; never less than a few pages' worth.
   */
  private togglePages(): void {
    if (this.pagesOpen) {
      this.pagesOpen = false;
      return;
    }
    const page = this.page();
    const bar = this.renderRoot.querySelector<HTMLElement>(".popup.document");
    if (!page || !bar) return;
    const at = bar.getBoundingClientRect();
    const room = bar.dataset["side"] === "above" ? at.top - 8 : window.innerHeight - at.bottom - 8;
    this.pagesRoom = Math.max(Math.round(room), 120);
    this.pagesOpen = true;
    void this.updateComplete.then(() => {
      const items = [
        ...this.renderRoot.querySelectorAll<HTMLElement>(".pages [role='menuitemradio']"),
      ];
      const on = items.find((i) => i.getAttribute("aria-checked") === "true") ?? items[0];
      on?.scrollIntoView({ block: "nearest" });
      on?.focus();
    });
  }
}
