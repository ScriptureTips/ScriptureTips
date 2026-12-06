import { html, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { DesignerEngine } from "../engine.ts";
import type { Box, Layer } from "../format.ts";
import { CORNERS, type Corner, moveBox, resizeBox, tidyBox } from "../geometry.ts";
import { layerArt, layerStyle, overlays } from "./art.ts";
import { DesignerElement } from "./base.ts";
import { assetInfo, hostOf } from "./host.ts";
import { arrowStep, boxPercent, historyKey, layerNames } from "./model.ts";
import { artStyles, canvasStyles, tokens } from "./styles.ts";

/** A pointer moved less than this (CSS pixels) is a press, not a drag. */
const DRAG_AFTER = 4;

interface Drag {
  readonly pointer: number;
  readonly layer: Layer;
  readonly corner: Corner | null;
  readonly x: number;
  readonly y: number;
  moved: boolean;
}

const unit = (v: number) => Math.min(Math.max(v, 0), 1);

/**
 * `<st-designer-canvas>` (designer.md §7): the design being edited, at the canvas's shape. Layers
 * are chosen, dragged to move them and resized by their corners, by mouse, pen or touch; a drag is
 * shown as a draft and committed when it's let go (Escape gives it up). With the keyboard, the
 * arrows move the chosen layer 1 unit of the canvas (10 with Shift), Delete removes it (asking
 * first), and Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) undo and redo. The host's guides and overlays are
 * drawn over it. It passes the engine's events on as `st-designer-change`, `-commit`, `-select` and
 * `-error`.
 */
export class StDesignerCanvas extends DesignerElement {
  static override styles = [tokens, artStyles, canvasStyles];

  private drag: Drag | null = null;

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
  }

  override disconnectedCallback(): void {
    this.removeEventListener("keydown", this.onHistoryKey);
    super.disconnectedCallback();
  }

  private readonly onHistoryKey = (e: KeyboardEvent) => {
    const which = historyKey(e);
    if (!which || !this.engine) return;
    e.preventDefault();
    if (which === "undo") this.engine.undo();
    else this.engine.redo();
  };

  private page(): DOMRect | null {
    return this.renderRoot.querySelector(".page")?.getBoundingClientRect() ?? null;
  }

  private down(e: PointerEvent, layer: Layer, corner: Corner | null): void {
    if (e.button !== 0 || this.drag || !this.engine) return;
    this.engine.select(layer.id);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    this.drag = { pointer: e.pointerId, layer, corner, x: e.clientX, y: e.clientY, moved: false };
  }

  /** The dragged layer's box where the pointer is now; null before it's a drag. */
  private dragged(e: PointerEvent): Box | null {
    const d = this.drag;
    const size = this.page();
    if (!d || d.pointer !== e.pointerId || !size) return null;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_AFTER) return null;
    d.moved = true;
    return d.corner
      ? resizeBox(d.layer.box, d.corner, dx / size.width, dy / size.height)
      : moveBox(d.layer.box, dx / size.width, dy / size.height);
  }

  private readonly move = (e: PointerEvent) => {
    const box = this.dragged(e);
    if (box && this.drag) this.engine?.update(this.drag.layer.id, { box }, { draft: true });
  };

  private readonly up = (e: PointerEvent) => {
    if (this.drag?.pointer !== e.pointerId) return;
    const box = this.dragged(e);
    const id = this.drag.layer.id;
    this.drag = null;
    if (box) {
      this.engine?.update(id, { box }, { draft: true });
      this.engine?.flush();
    }
  };

  private readonly cancel = (e: PointerEvent) => {
    if (this.drag?.pointer !== e.pointerId) return;
    this.drag = null;
    this.engine?.cancelDraft();
  };

  private key(e: KeyboardEvent, layer: Layer): void {
    const engine = this.engine;
    if (!engine) return;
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

  override render() {
    const engine = this.engine;
    if (!engine) return nothing;
    const { design, canvas, selected } = engine.state;
    const strings = this.strings;
    const names = layerNames(design, strings, (a) => assetInfo(this.instance, a)?.name);
    const chosen = design.layers.find((l) => l.id === selected);
    const guides = hostOf(this.instance).guides?.() ?? [];
    return html`<div
      class="page"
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
              class="layer pick"
              part="layer"
              style=${layerStyle(layer)}
              aria-label=${names[layer.id] ?? ""}
              aria-pressed=${selected === layer.id ? "true" : "false"}
              @click=${() => engine.select(layer.id)}
              @pointerdown=${(e: PointerEvent) => this.down(e, layer, null)}
              @pointermove=${this.move}
              @pointerup=${this.up}
              @pointercancel=${this.cancel}
              @keydown=${(e: KeyboardEvent) => this.key(e, layer)}
            >
              ${layerArt(this.instance, layer, canvas)}
            </button>`,
        )}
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
          ? html`<span
                class="selection"
                part="selection"
                aria-hidden="true"
                style=${layerStyle(chosen)}
              ></span>
              ${CORNERS.map(
                (corner) =>
                  html`<span
                    class="handle"
                    part="handle"
                    data-corner=${corner}
                    aria-hidden="true"
                    style=${styleMap({
                      left: `${unit(chosen.box.x + (corner.endsWith("e") ? chosen.box.w : 0)) * 100}%`,
                      top: `${unit(chosen.box.y + (corner.startsWith("s") ? chosen.box.h : 0)) * 100}%`,
                    })}
                    @pointerdown=${(e: PointerEvent) => {
                      e.preventDefault();
                      this.down(e, chosen, corner);
                    }}
                    @pointermove=${this.move}
                    @pointerup=${this.up}
                    @pointercancel=${this.cancel}
                  ></span>`,
              )}`
          : nothing
      }
    </div>`;
  }
}
