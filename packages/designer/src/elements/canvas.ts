import { html, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { styleMap } from "lit/directives/style-map.js";
import type { DesignerEngine, LayerPatch } from "../engine.ts";
import {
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
  moveBox,
  panFocus,
  resizeTurned,
  tidyBox,
  wheelZoom,
} from "../geometry.ts";
import { layerArt, layerStyle, overlays } from "./art.ts";
import { DesignerElement } from "./base.ts";
import { boxFields, numberField } from "./fields.ts";
import { assetImage, assetInfo, hostOf, ratioLocks } from "./host.ts";
import { drawIcon } from "./icons.ts";
import {
  arrowStep,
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
} & (
  | { readonly mode: "move" }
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
  readonly what: "menu" | "place" | "document" | "type" | "style";
}

/**
 * After the wheel or the R key rests this long (ms), what it changed is one step to undo, however
 * many clicks or presses (a held key repeats) made it.
 */
const SETTLES = 400;

/**
 * `<st-designer-canvas>` (designer.md §7): the design being edited, at the canvas's shape. Layers
 * are chosen and resized by their corners, by mouse, pen or touch. A drag moves a text, and a
 * picture within its frame; Shift and a drag (or a drag from the layer's middle button) move a
 * layer's frame, and Shift and the wheel zoom a picture. A drag is shown as a draft and committed
 * when it's let go (Escape gives it up). A text is typed in place: pressed twice (a double click
 * or tap), or Enter on the chosen one, opens it; leaving it or Escape closes it. With the
 * keyboard, the arrows move the chosen layer 1 unit of the canvas (10 with Shift), R turns it 5°
 * (Shift+R back, with Ctrl 1°), Delete removes it (at once: Undo puts it back), and Ctrl+Z /
 * Ctrl+Shift+Z (or Ctrl+Y) undo and redo. The host's guides and overlays are drawn over it. The
 * chosen layer has a button at its middle (a picture's, a text's pencil), shown while the mouse is
 * over it, the keyboard is on it, or after a touch (with no mouse to hover), whose menu opens a
 * picture's size and position, fit and document, or a text's font size and alignment, style and
 * color, and size and position. It passes the engine's events on as `st-designer-change`,
 * `-commit`, `-select` and `-error`.
 */
export class StDesignerCanvas extends DesignerElement {
  static override styles = [tokens, artStyles, canvasStyles];
  static override properties = {
    ...DesignerElement.properties,
    hovered: { state: true },
    overIcon: { state: true },
    inIcon: { state: true },
    popup: { state: true },
    fitOpen: { state: true },
    pagesOpen: { state: true },
    keyed: { state: true },
    touched: { state: true },
    shift: { state: true },
    editing: { state: true },
  };

  /** The layer the mouse is over. */
  declare hovered: string | null;
  /** The layer whose picture button the mouse is over, or the keyboard is on. */
  declare overIcon: string | null;
  declare inIcon: string | null;
  /** What the picture's button has open: its menu, or a panel. */
  declare popup: Popup | null;
  /** The menu's *Fit* submenu is open. */
  declare fitOpen: boolean;
  /** The document panel's list of pages is open. */
  declare pagesOpen: boolean;
  /** How tall the list of pages may be before it scrolls, in CSS pixels. */
  private pagesRoom = 0;
  /** The layer the keyboard's focus is on. */
  declare keyed: string | null;
  /** The last pointer was a finger or a pen, which can't hover. */
  declare touched: boolean;
  declare shift: boolean;
  /** The text being typed in place. */
  declare editing: string | null;

  private drag: Drag | null = null;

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
  private settleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.hovered = null;
    this.overIcon = null;
    this.inIcon = null;
    this.popup = null;
    this.fitOpen = false;
    this.pagesOpen = false;
    this.keyed = null;
    this.touched = false;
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
  }

  override disconnectedCallback(): void {
    this.removeEventListener("keydown", this.onHistoryKey);
    window.removeEventListener("keydown", this.onShift);
    window.removeEventListener("keyup", this.onShift);
    window.removeEventListener("blur", this.onShift);
    window.removeEventListener("pointerdown", this.onOutside, true);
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
    if (!which || !this.engine) return;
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
   * A press on a layer. A corner resizes it. On a picture, a drag moves the picture within its frame,
   * and with Shift held (or from the picture's middle button: `frame`) moves the frame on the page;
   * a text, or a frame with no picture in it yet, moves with or without Shift.
   */
  private down(e: PointerEvent, layer: Layer, corner: Corner | null, frame = false): void {
    this.touched = e.pointerType !== "mouse";
    const engine = this.engine;
    const page = this.page();
    if (e.button !== 0 || this.drag || !engine || !page) return;
    engine.select(layer.id);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const at = { pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    const image =
      layer.type === "image" && layer.asset
        ? assetImage(this.instance, layer.asset, layer.assetPage)
        : null;
    if (corner) this.drag = { ...at, layer, mode: "resize", corner };
    else if (!frame && !e.shiftKey && layer.type === "image" && image && typeof image === "object")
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
    if (!d || d.pointer !== e.pointerId || !size) return null;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_AFTER) return null;
    d.moved = true;
    const turned = d.layer.rotation ?? 0;
    if (d.mode === "pan") return { focus: panFocus(d.frame, d.source, d.layer, dx, dy, turned) };
    // Ctrl held does the other: a picture stretched, a text kept in proportion.
    if (d.mode === "resize")
      return {
        box: resizeTurned(
          d.layer.box,
          d.corner,
          dx,
          dy,
          turned,
          size,
          this.keeps(d.layer) !== e.ctrlKey,
        ),
      };
    return { box: moveBox(d.layer.box, dx / size.width, dy / size.height) };
  }

  private readonly move = (e: PointerEvent) => {
    const patch = this.dragged(e);
    if (patch && this.drag) this.engine?.update(this.drag.layer.id, patch, { draft: true });
  };

  private readonly up = (e: PointerEvent) => {
    if (this.drag?.pointer !== e.pointerId) return;
    const patch = this.dragged(e);
    const { layer, moved } = this.drag;
    this.dragMoved = moved;
    this.drag = null;
    if (patch) {
      this.engine?.update(layer.id, patch, { draft: true });
      this.engine?.flush();
    }
    // Pressed twice, by mouse, pen or finger, a text opens for typing: on it or its pencil (which
    // shows at its middle once it's chosen, under the second press), not a corner.
    if (
      moved ||
      layer.type !== "text" ||
      !(e.currentTarget as Element).matches(".pick, .open-layer")
    ) {
      this.lastPress = null;
      return;
    }
    const now = e.timeStamp;
    const again = this.lastPress?.id === layer.id && now - this.lastPress.at < DOUBLE_PRESS;
    this.lastPress = again ? null : { id: layer.id, at: now };
    if (again) this.startEdit(layer.id);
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
    if (this.drag?.pointer !== e.pointerId) return;
    this.drag = null;
    this.engine?.cancelDraft();
  };

  private key(e: KeyboardEvent, layer: Layer): void {
    const engine = this.engine;
    if (!engine) return;
    this.keyed = layer.id;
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
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      void engine.remove(layer.id);
      return;
    }
    const by = arrowStep(e.key, e.shiftKey);
    if (!by) return;
    e.preventDefault();
    engine.select(layer.id);
    const { canvas } = engine.state;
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
    const { design, canvas, selected } = engine.state;
    const strings = this.strings;
    const names = layerNames(design, strings, (a) => assetInfo(this.instance, a)?.name);
    const chosen = design.layers.find((l) => l.id === selected);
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
              aria-pressed=${selected === layer.id ? "true" : "false"}
              @click=${() => engine.select(layer.id)}
              @pointerdown=${(e: PointerEvent) => this.down(e, layer, null)}
              @pointermove=${this.move}
              @pointerup=${this.up}
              @pointercancel=${this.cancel}
              @keydown=${(e: KeyboardEvent) => this.key(e, layer)}
              @wheel=${(e: WheelEvent) => this.wheel(e, layer)}
              @pointerenter=${(e: PointerEvent) => {
                if (e.pointerType !== "mouse") return;
                this.hovered = layer.id;
                this.touched = false;
              }}
              @pointerleave=${() => {
                if (this.hovered === layer.id) this.hovered = null;
              }}
              @focus=${(e: FocusEvent) => {
                if ((e.currentTarget as Element).matches(":focus-visible")) this.keyed = layer.id;
              }}
              @blur=${() => {
                if (this.keyed === layer.id) this.keyed = null;
              }}
            >
              ${layerArt(this.instance, layer, canvas)}
            </button>`,
        )}
        ${typing ? this.textEdit(typing) : nothing}
        ${overlays(this.instance, design, canvas)}
      </div>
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
      ${
        chosen
          ? html`<span class="chosen" style=${layerStyle(chosen)}
              ><span class="selection" part="selection" aria-hidden="true"></span>
              ${CORNERS.map(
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
              )}</span
            >`
          : nothing
      }
      ${
        // Kept in the page while the layer is chosen, hidden rather than removed: taking it out
        // from under the pointer sets Firefox off redrawing it every frame (leave, enter, again).
        chosen ? this.layerButton(chosen, names[chosen.id] ?? "") : nothing
      }
    </div>`;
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
   * The chosen layer's button, at its middle (where it stays inside it however it's turned): a
   * picture's, or a text's pencil. Shown while the mouse is over the layer or the button, while the
   * keyboard is on either, after a touch, and while what it opened is open; not while the text is
   * being typed. It opens a menu: for a picture, *Size and position* and *Document* open a bar over
   * it, and *Fit* a submenu that sets the fit at once; for a text, *Font size and alignment*,
   * *Style and color* and *Size and position* open a bar. A drag that starts on it moves the
   * layer's frame.
   */
  private layerButton(layer: Layer, name: string) {
    const id = layer.id;
    const open = this.popup?.layer === id ? this.popup.what : null;
    const shown =
      this.editing !== id &&
      (this.hovered === id ||
        this.overIcon === id ||
        this.keyed === id ||
        this.inIcon === id ||
        this.touched ||
        open !== null);
    const picture = layer.type === "image";
    const label = fill(picture ? this.strings.openPicture : this.strings.openText, { name });
    return html`<button
        type="button"
        class="open-layer"
        part=${picture ? "open-picture" : "open-text"}
        ?hidden=${!shown}
        aria-label=${label}
        title=${label}
        aria-haspopup="menu"
        aria-expanded=${open === "menu" ? "true" : "false"}
        style=${styleMap(this.middle(layer))}
        @pointerenter=${() => {
          this.overIcon = id;
        }}
        @pointerleave=${() => {
          this.overIcon = null;
        }}
        @focus=${() => {
          this.inIcon = id;
        }}
        @blur=${() => {
          this.inIcon = null;
        }}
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
        ${drawIcon(picture ? "picture" : "pencil")}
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
                  : nothing
      }`;
  }

  /** The middle of a layer, where its button is and what it opens is centered. */
  private middle(layer: Layer) {
    return {
      left: `${(layer.box.x + layer.box.w / 2) * 100}%`,
      top: `${(layer.box.y + layer.box.h / 2) * 100}%`,
    };
  }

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
          what === "menu" ? ".layer-menu [role='menuitem']" : ".popup input, .popup button",
        )
        ?.focus(),
    );
  }

  /** Closes what the button opened; with `back`, the keyboard goes back to the button. */
  private closePopup(back = true): void {
    if (!this.popup) return;
    this.lastPress = null;
    // Shown for the focus to land on it (the pointer may be still, over the bar that's closing).
    if (back) this.inIcon = this.popup.layer;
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
      style=${styleMap(this.middle(layer))}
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
            this.fitOpen = !this.fitOpen;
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
        @click=${() => this.openPopup(layer.id, "document")}
      >
        ${drawIcon("document")}<span>${strings.document}</span>
      </button>
    </div>`;
  }

  /**
   * The text's button's menu, under it: *Font size and alignment*, *Style and color*, and *Size
   * and position*, each a bar over the button.
   */
  private textMenu(layer: TextLayer, label: string) {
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
      style=${styleMap(this.middle(layer))}
      @keydown=${(e: KeyboardEvent) => {
        this.menuKey(e);
        this.popupKey(e);
      }}
    >
      ${item("fontSize", strings.fontSizeAlign, "type")}
      ${item("palette", strings.styleColor, "style")} ${item("move", strings.placeSize, "place")}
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
      style=${styleMap(this.middle(layer))}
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
      style=${styleMap(this.middle(layer))}
      @keydown=${(e: KeyboardEvent) => this.popupKey(e)}
    >
      <span class="toggles">${toggle("bold")}${toggle("italic")}</span>
      <label
        ><span>${strings.color}</span
        ><input
          type="color"
          .value=${live(layer.color)}
          @input=${(e: Event) =>
            engine.update(
              layer.id,
              { color: (e.currentTarget as HTMLInputElement).value },
              { draft: true },
            )}
          @change=${() => engine.flush()}
      /></label>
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
      style=${styleMap(this.middle(layer))}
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
      style=${styleMap(this.middle(layer))}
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
              @click=${() => this.togglePages(layer)}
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
   * Opens or closes the list of pages, under the name. It scrolls past the picture's lower half (the
   * room from its middle, where the bar is, to its foot) or 30rem, whichever is smaller; never
   * less than a few pages' worth.
   */
  private togglePages(layer: ImageLayer): void {
    if (this.pagesOpen) {
      this.pagesOpen = false;
      return;
    }
    const page = this.page();
    const bar = this.renderRoot.querySelector<HTMLElement>(".popup.document");
    if (!page || !bar) return;
    const room = (layer.box.h * page.height) / 2 - bar.getBoundingClientRect().height / 2 - 8;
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
