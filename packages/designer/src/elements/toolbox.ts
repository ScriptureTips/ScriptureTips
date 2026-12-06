import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import type { DesignerEngine } from "../engine.ts";
import { type Layer, TEXT_ALIGNS, TEXT_SIZE, type TextAlign, type TextLayer } from "../format.ts";
import { DesignerElement } from "./base.ts";
import { boxFields, numberField } from "./fields.ts";
import { assetInfo, hostOf, type LayerNote } from "./host.ts";
import { drawIcon, type ElementIcon } from "./icons.ts";
import { historyKey, layerNames } from "./model.ts";
import { fill, type Strings } from "./strings.ts";
import { tokens, toolboxStyles } from "./styles.ts";
import { tabList } from "./tabs.ts";

const ALIGN_WORDS: Record<TextAlign, keyof Strings> = {
  left: "alignLeft",
  center: "alignCenter",
  right: "alignRight",
  justify: "alignJustify",
};

type Tab = "elements" | "layers";

/** A layer being dragged in the list: where it was and is now (front first), and each row's middle. */
interface Drag {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly mids: readonly number[];
}

/** The layers front first, the one being dragged where it's dropped so far. */
function frontFirst(layers: readonly Layer[], drag: Drag | null): Layer[] {
  const order = [...layers].reverse();
  if (!drag) return order;
  const at = order.findIndex((l) => l.id === drag.id);
  if (at < 0) return order;
  const [moving] = order.splice(at, 1);
  if (moving) order.splice(drag.to, 0, moving);
  return order;
}

/**
 * `<st-designer-toolbox>` (designer.md §7): two tabs, with undo and redo as icons at their right: *Elements*, a tile for
 * each kind of picture or text to add, and *Layers*, the layers front first, each dragged by its
 * handle (or moved with the arrow keys on it) to change the order, and deleted at once by its
 * trash button (Undo puts it back). Below them, everything about the chosen layer, so a design can
 * be made without dragging. Typing, sliders and colors are drafts, committed when they're left or
 * let go. It fills its container; a host's own sections go in its slot, below.
 */
export class StDesignerToolbox extends DesignerElement {
  static override styles = [tokens, toolboxStyles];
  static override properties = {
    ...DesignerElement.properties,
    tab: { state: true },
    drag: { state: true },
    status: { state: true },
  };

  declare tab: Tab;
  declare drag: Drag | null;
  /** What the last move did, for a screen reader. */
  declare status: string;
  /** The layer whose handle takes the focus again after a move by the keyboard. */
  private refocus: string | null = null;

  constructor() {
    super();
    this.tab = "elements";
    this.drag = null;
    this.status = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("keydown", this.onHistoryKey);
  }

  override disconnectedCallback(): void {
    this.removeEventListener("keydown", this.onHistoryKey);
    this.endDrag();
    super.disconnectedCallback();
  }

  protected override updated(): void {
    const id = this.refocus;
    if (!id) return;
    this.refocus = null;
    const grip = [...this.renderRoot.querySelectorAll<HTMLElement>(".grip")].find(
      (g) => g.dataset["id"] === id,
    );
    if (grip && this.shadowRoot?.activeElement !== grip) grip.focus();
  }

  private readonly onHistoryKey = (e: KeyboardEvent) => {
    // A field undoes its own typing.
    const target = e.composedPath()[0];
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    const which = historyKey(e);
    if (!which || !this.engine) return;
    e.preventDefault();
    if (which === "undo") this.engine.undo();
    else this.engine.redo();
  };

  override render() {
    const engine = this.engine;
    if (!engine) return nothing;
    const { design, selected, limits, canUndo, canRedo, error } = engine.state;
    const strings = this.strings;
    const host = hostOf(this.instance);
    const names = layerNames(design, strings, (a) => assetInfo(this.instance, a)?.name);
    const full = design.layers.length >= limits.maxLayers;
    const layer = design.layers.find((l) => l.id === selected);
    const presets = host.textPresets ?? [{ label: strings.addText, init: {} }];
    const order = frontFirst(design.layers, this.drag);
    return html`<div class="tools" part="tools">
      <div class="tabbar">
        ${tabList(
          [
            { id: "elements", label: strings.elements },
            { id: "layers", label: strings.layers },
          ] as const,
          this.tab,
          (tab: Tab) => {
            this.tab = tab;
            return this.updateComplete;
          },
        )}
        <div class="history" part="history">
          <button
            type="button"
            class="icon-button"
            aria-label=${strings.undo}
            title=${strings.undo}
            ?disabled=${!canUndo}
            @click=${() => engine.undo()}
          >
            ${drawIcon("undo")}
          </button>
          <button
            type="button"
            class="icon-button"
            aria-label=${strings.redo}
            title=${strings.redo}
            ?disabled=${!canRedo}
            @click=${() => engine.redo()}
          >
            ${drawIcon("redo")}
          </button>
        </div>
      </div>
      <div
        class="panel"
        role="tabpanel"
        id="panel-elements"
        aria-labelledby="tab-elements"
        part="elements"
        ?hidden=${this.tab !== "elements"}
      >
        <div class="tiles">
          ${
            limits.types.includes("image")
              ? this.tile(strings.addPicture, "picture", full, () => void engine.addImage())
              : nothing
          }
          ${
            limits.types.includes("text")
              ? presets.map((p) =>
                  this.tile(p.label, p.icon ?? "text", full, () => engine.add("text", p.init)),
                )
              : nothing
          }
        </div>
        ${full ? html`<small>${fill(strings.full, { max: limits.maxLayers })}</small>` : nothing}
      </div>
      <div
        class="panel"
        role="tabpanel"
        id="panel-layers"
        aria-labelledby="tab-layers"
        part="layers"
        ?hidden=${this.tab !== "layers"}
      >
        ${
          design.layers.length === 0
            ? html`<p class="hint">${strings.empty}</p>`
            : html`<p class="hint" id="layers-hint">${strings.layersHint}</p>
                <ol class="list">
                  ${repeat(
                    order,
                    (l) => l.id,
                    (l) => {
                      const name = names[l.id] ?? "";
                      const warned = (host.notes?.(l, design) ?? []).some((n) => n.warning);
                      return html`<li class=${this.drag?.id === l.id ? "row dragging" : "row"}>
                        <button
                          type="button"
                          class="grip"
                          data-id=${l.id}
                          aria-label=${fill(strings.moveLayer, { name })}
                          aria-describedby="layers-hint"
                          title=${fill(strings.moveLayer, { name })}
                          @pointerdown=${(e: PointerEvent) => this.startDrag(e, l.id)}
                          @keydown=${(e: KeyboardEvent) => this.onGripKey(e, l.id)}
                        >
                          ${drawIcon("grip")}
                        </button>
                        <button
                          type="button"
                          class="item"
                          aria-pressed=${selected === l.id ? "true" : "false"}
                          @click=${() => engine.select(l.id)}
                        >
                          ${name}${warned ? html`<span class="warning"> ⚠</span>` : nothing}
                        </button>
                        <button
                          type="button"
                          class="icon-button trash"
                          aria-label=${fill(strings.removeLayer, { name })}
                          title=${fill(strings.removeLayer, { name })}
                          @click=${() => void engine.remove(l.id)}
                        >
                          ${drawIcon("trash")}
                        </button>
                      </li>`;
                    },
                  )}
                </ol>`
        }
        <p class="visually-hidden" role="status">${this.status}</p>
      </div>
      ${layer ? this.properties(engine, layer, names[layer.id] ?? "") : nothing}
      ${
        error
          ? html`<p role="alert" class="error">
              ${error.code === "host" ? error.message : error.code === "pick-failed" ? strings.pickFailed : strings.invalid}
            </p>`
          : nothing
      }
      <slot></slot>
    </div>`;
  }

  private tile(
    label: string,
    icon: ElementIcon,
    disabled: boolean,
    add: () => void,
  ): TemplateResult {
    return html`<button type="button" class="tile" ?disabled=${disabled} @click=${add}>
      ${drawIcon(icon)}<span>${label}</span>
    </button>`;
  }

  /** Moves a layer to a place in the list (front first), and says where it went. */
  private moveTo(id: string, position: number): void {
    const engine = this.engine;
    if (!engine) return;
    const count = engine.state.design.layers.length;
    const at = Math.min(Math.max(position, 0), count - 1);
    engine.reorder(id, count - 1 - at);
    const names = layerNames(
      engine.state.design,
      this.strings,
      (a) => assetInfo(this.instance, a)?.name,
    );
    this.status = fill(this.strings.moved, { name: names[id] ?? "", position: at + 1, count });
  }

  /** Up and down move it one place, Home and End to the front and the back. */
  private onGripKey(e: KeyboardEvent, id: string): void {
    const engine = this.engine;
    if (!engine) return;
    const order = frontFirst(engine.state.design.layers, null);
    const at = order.findIndex((l) => l.id === id);
    const to =
      e.key === "ArrowUp"
        ? at - 1
        : e.key === "ArrowDown"
          ? at + 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? order.length - 1
              : null;
    if (to === null) return;
    e.preventDefault();
    if (to < 0 || to >= order.length || to === at) return;
    this.refocus = id;
    this.moveTo(id, to);
  }

  private startDrag(e: PointerEvent, id: string): void {
    const engine = this.engine;
    if (!engine || e.button !== 0 || this.drag) return;
    const from = frontFirst(engine.state.design.layers, null).findIndex((l) => l.id === id);
    if (from < 0) return;
    // No text selected, and the page doesn't scroll under a finger.
    e.preventDefault();
    const mids = [...this.renderRoot.querySelectorAll<HTMLElement>(".row")].map((row) => {
      const r = row.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    this.drag = { id, from, to: from, mids };
    // On the window, not captured: the row moves in the list while it's dragged.
    window.addEventListener("pointermove", this.onDragMove);
    window.addEventListener("pointerup", this.onDragEnd);
    window.addEventListener("pointercancel", this.onDragCancel);
    window.addEventListener("keydown", this.onDragKey, true);
  }

  private readonly onDragMove = (e: PointerEvent) => {
    const drag = this.drag;
    if (!drag) return;
    // Its place: after every other row whose middle it has passed.
    const to = drag.mids.filter((mid, k) => k !== drag.from && mid < e.clientY).length;
    if (to !== drag.to) this.drag = { ...drag, to };
  };

  private readonly onDragEnd = () => {
    const drag = this.drag;
    this.endDrag();
    if (drag && drag.to !== drag.from) this.moveTo(drag.id, drag.to);
  };

  private readonly onDragCancel = () => this.endDrag();

  /** Escape puts it back where it was. */
  private readonly onDragKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    this.endDrag();
  };

  private endDrag(): void {
    window.removeEventListener("pointermove", this.onDragMove);
    window.removeEventListener("pointerup", this.onDragEnd);
    window.removeEventListener("pointercancel", this.onDragCancel);
    window.removeEventListener("keydown", this.onDragKey, true);
    if (this.drag) this.drag = null;
  }

  /** The host's notes on a layer (a picture printing at a low resolution), warnings marked. */
  private notes(notes: readonly LayerNote[]): TemplateResult[] {
    return notes.map(
      (n) =>
        html`<p class=${n.warning ? "hint warning" : "hint"} role=${n.warning ? "alert" : "note"}>
          ${n.text}
        </p>`,
    );
  }

  private properties(
    engine: DesignerEngine,
    layer: Layer,
    name: string,
  ): TemplateResult | typeof nothing {
    const strings = this.strings;
    const { design, limits } = engine.state;
    const notes = hostOf(this.instance).notes?.(layer, design) ?? [];
    // A picture's fields are all on the canvas (its button's menu, dragging it, Shift and the
    // wheel, R): here it has only the host's notes, if any.
    if (layer.type === "image")
      return notes.length
        ? html`<fieldset part="properties" aria-label=${name}>${this.notes(notes)}</fieldset>`
        : nothing;
    return html`<fieldset part="properties">
      <legend class="name">${name}</legend>
      ${this.textFields(engine, layer)} ${this.notes(notes)}
      <div class="boxes">
        ${boxFields(engine, layer, strings, hostOf(this.instance).displayUnit)}
      </div>
      ${
        // Turned with the R key on the canvas (canvas.ts).
        limits.properties.includes("rotation")
          ? html`<p class="hint">${strings.rotateHint}</p>`
          : nothing
      }
    </fieldset>`;
  }

  private textFields(engine: DesignerEngine, layer: TextLayer): TemplateResult {
    const strings = this.strings;
    const { canvas, limits } = engine.state;
    return html`<label
        ><span>${strings.text}</span
        ><textarea
          rows="3"
          maxlength=${limits.maxText}
          .value=${live(layer.text)}
          @input=${(e: Event) =>
            engine.update(
              layer.id,
              { text: (e.currentTarget as HTMLTextAreaElement).value.replaceAll("\0", "") },
              { draft: true },
            )}
          @change=${() => engine.flush()}
        ></textarea
      ></label>
      ${numberField(
        canvas.unit === "mm" ? strings.sizePt : strings.sizePx,
        layer.size,
        TEXT_SIZE,
        (size) => engine.update(layer.id, { size }),
      )}
      <label
        ><span>${strings.align}</span
        ><select
          .value=${live(layer.align)}
          @change=${(e: Event) =>
            engine.update(layer.id, {
              align: (e.currentTarget as HTMLSelectElement).value as TextAlign,
            })}
        >
          ${TEXT_ALIGNS.map(
            (a) =>
              html`<option value=${a} ?selected=${layer.align === a}>
                ${strings[ALIGN_WORDS[a]]}
              </option>`,
          )}
        </select></label
      >
      <fieldset>
        <legend>${strings.style}</legend>
        <label class="choice"
          ><input
            type="checkbox"
            .checked=${live(layer.bold)}
            @change=${(e: Event) =>
              engine.update(layer.id, { bold: (e.currentTarget as HTMLInputElement).checked })}
          /><span>${strings.bold}</span></label
        >
        <label class="choice"
          ><input
            type="checkbox"
            .checked=${live(layer.italic)}
            @change=${(e: Event) =>
              engine.update(layer.id, { italic: (e.currentTarget as HTMLInputElement).checked })}
          /><span>${strings.italic}</span></label
        >
      </fieldset>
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
      /></label>`;
  }
}
