import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import type { DesignerEngine, LayerPatch } from "../engine.ts";
import {
  BOX_LIMITS,
  type ImageFit,
  type ImageLayer,
  type Layer,
  TEXT_ALIGNS,
  TEXT_SIZE,
  type TextAlign,
  type TextLayer,
  ZOOM_LIMITS,
} from "../format.ts";
import { tidyBox } from "../geometry.ts";
import { DesignerElement } from "./base.ts";
import { assetInfo, hostOf } from "./host.ts";
import { boxField, fieldUnit, historyKey, layerNames } from "./model.ts";
import { fill, type Strings } from "./strings.ts";
import { tokens, toolboxStyles } from "./styles.ts";

const ALIGN_WORDS: Record<TextAlign, keyof Strings> = {
  left: "alignLeft",
  center: "alignCenter",
  right: "alignRight",
  justify: "alignJustify",
};

/** A number field's value, taken when it's left or Enter is pressed: within its limits. */
function numberField(
  label: string,
  value: number,
  limits: { min: number; max: number; step?: number },
  commit: (value: number) => void,
): TemplateResult {
  const take = (input: HTMLInputElement) => {
    const n = Number(input.value);
    if (input.value.trim() === "" || !Number.isFinite(n)) {
      input.value = String(value);
      return;
    }
    const kept = Math.min(Math.max(n, limits.min), limits.max);
    input.value = String(kept);
    if (kept !== value) commit(kept);
  };
  return html`<label
    ><span>${label}</span
    ><input
      type="number"
      min=${limits.min}
      max=${limits.max}
      step=${limits.step ?? "any"}
      .value=${live(String(value))}
      @change=${(e: Event) => take(e.currentTarget as HTMLInputElement)}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        take(e.currentTarget as HTMLInputElement);
      }}
  /></label>`;
}

/**
 * `<st-designer-toolbox>` (designer.md §7): undo and redo, adding pictures and text, the layers
 * (front first), and everything about the chosen one, so a design can be made without dragging.
 * Typing, sliders and colors are drafts, committed when they're left or let go. It fills its
 * container; a host's own sections go in its slot, below.
 */
export class StDesignerToolbox extends DesignerElement {
  static override styles = [tokens, toolboxStyles];

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("keydown", this.onHistoryKey);
  }

  override disconnectedCallback(): void {
    this.removeEventListener("keydown", this.onHistoryKey);
    super.disconnectedCallback();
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
    return html`<div class="tools" part="tools">
      <div class="actions history" part="history">
        <button type="button" ?disabled=${!canUndo} @click=${() => engine.undo()}>
          ${strings.undo}
        </button>
        <button type="button" ?disabled=${!canRedo} @click=${() => engine.redo()}>
          ${strings.redo}
        </button>
      </div>
      <fieldset part="add">
        <legend>${strings.add}</legend>
        <div class="actions">
          ${
            limits.types.includes("image")
              ? html`<button
                  type="button"
                  ?disabled=${full}
                  @click=${() => void engine.addImage()}
                >
                  ${strings.addPicture}
                </button>`
              : nothing
          }
          ${
            limits.types.includes("text")
              ? presets.map(
                  (p) =>
                    html`<button
                      type="button"
                      ?disabled=${full}
                      @click=${() => engine.add("text", p.init)}
                    >
                      ${p.label}
                    </button>`,
                )
              : nothing
          }
        </div>
        ${full ? html`<small>${fill(strings.full, { max: limits.maxLayers })}</small>` : nothing}
      </fieldset>
      ${
        design.layers.length === 0
          ? html`<p class="hint">${strings.empty}</p>`
          : html`<fieldset class="list" part="layers">
              <legend>${strings.layers}</legend>
              ${[...design.layers].reverse().map((l) => {
                const warned = (host.notes?.(l, design) ?? []).some((n) => n.warning);
                return html`<button
                  type="button"
                  class="item"
                  aria-pressed=${selected === l.id ? "true" : "false"}
                  @click=${() => engine.select(l.id)}
                >
                  ${names[l.id]}${warned ? html`<span class="warning"> ⚠</span>` : nothing}
                </button>`;
              })}
            </fieldset>`
      }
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

  private properties(engine: DesignerEngine, layer: Layer, name: string): TemplateResult {
    const strings = this.strings;
    const { design, limits } = engine.state;
    const index = design.layers.indexOf(layer);
    const notes = hostOf(this.instance).notes?.(layer, design) ?? [];
    return html`<fieldset part="properties">
      <legend class="name">${name}</legend>
      ${layer.type === "image" ? this.pictureFields(engine, layer) : this.textFields(engine, layer)}
      ${notes.map(
        (n) =>
          html`<p class=${n.warning ? "hint warning" : "hint"} role=${n.warning ? "alert" : "note"}>
            ${n.text}
          </p>`,
      )}
      ${this.boxFields(engine, layer)}
      ${
        limits.properties.includes("rotation")
          ? numberField(strings.rotation, layer.rotation ?? 0, { min: 0, max: 359.99 }, (v) =>
              engine.update(layer.id, { rotation: v }),
            )
          : nothing
      }
      <div class="actions">
        <button
          type="button"
          ?disabled=${index === design.layers.length - 1}
          @click=${() => engine.reorder(layer.id, index + 1)}
        >
          ${strings.forward}
        </button>
        <button
          type="button"
          ?disabled=${index === 0}
          @click=${() => engine.reorder(layer.id, index - 1)}
        >
          ${strings.backward}
        </button>
        <button type="button" class="danger" @click=${() => void engine.remove(layer.id)}>
          ${strings.remove}
        </button>
      </div>
    </fieldset>`;
  }

  private pictureFields(engine: DesignerEngine, layer: ImageLayer): TemplateResult {
    const strings = this.strings;
    const info = layer.asset ? assetInfo(this.instance, layer.asset) : null;
    const pages = info?.pages ?? 1;
    const percent = (v: number) => Math.round(v * 100);
    const draft = (patch: LayerPatch) => engine.update(layer.id, patch, { draft: true });
    const flush = () => engine.flush();
    return html`<div class="asset" part="asset">
        ${info?.thumbnail ? html`<img src=${info.thumbnail} alt="" />` : nothing}
        <span>${!layer.asset ? strings.noPicture : info === null ? strings.missing : (info?.name ?? "…")}</span>
      </div>
      <div class="actions">
        <button type="button" @click=${() => void engine.pickAsset(layer.id)}>
          ${layer.asset ? strings.change : strings.choose}
        </button>
      </div>
      ${
        pages > 1
          ? numberField(
              fill(strings.assetPage, { pages }),
              layer.assetPage,
              { min: 1, max: pages, step: 1 },
              (n) => engine.update(layer.id, { assetPage: Math.round(n) }),
            )
          : nothing
      }
      <label
        ><span>${strings.fit}</span
        ><select
          .value=${live(layer.fit)}
          @change=${(e: Event) =>
            engine.update(layer.id, {
              fit: (e.currentTarget as HTMLSelectElement).value as ImageFit,
            })}
        >
          <option value="fill" ?selected=${layer.fit === "fill"}>${strings.fitFill}</option>
          <option value="fit" ?selected=${layer.fit === "fit"}>${strings.fitFit}</option>
        </select></label
      >
      <label
        ><span>${fill(strings.zoom, { percent: percent(layer.zoom) })}</span
        ><input
          type="range"
          min=${ZOOM_LIMITS.min}
          max=${ZOOM_LIMITS.max}
          step="0.05"
          .value=${live(String(layer.zoom))}
          @input=${(e: Event) => draft({ zoom: Number((e.currentTarget as HTMLInputElement).value) })}
          @change=${flush}
      /></label>
      <label
        ><span>${strings.panAcross}</span
        ><input
          type="range"
          min="0"
          max="100"
          step="1"
          .value=${live(String(percent(layer.focus.x)))}
          @input=${(e: Event) =>
            draft({
              focus: {
                ...layer.focus,
                x: Number((e.currentTarget as HTMLInputElement).value) / 100,
              },
            })}
          @change=${flush}
      /></label>
      <label
        ><span>${strings.panDown}</span
        ><input
          type="range"
          min="0"
          max="100"
          step="1"
          .value=${live(String(percent(layer.focus.y)))}
          @input=${(e: Event) =>
            draft({
              focus: {
                ...layer.focus,
                y: Number((e.currentTarget as HTMLInputElement).value) / 100,
              },
            })}
          @change=${flush}
      /></label>`;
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

  /** The layer's place and size, in the host's unit, from the canvas's top left. */
  private boxFields(engine: DesignerEngine, layer: Layer): TemplateResult {
    const strings = this.strings;
    const { canvas } = engine.state;
    const display = hostOf(this.instance).displayUnit;
    const { unit } = fieldUnit(canvas, display);
    const words = { x: strings.boxX, y: strings.boxY, w: strings.boxW, h: strings.boxH };
    const field = (name: "x" | "y" | "w" | "h") => {
      const f = boxField(canvas, display, name);
      const limits = name === "x" || name === "y" ? BOX_LIMITS.position : BOX_LIMITS.size;
      return numberField(
        fill(words[name], { unit }),
        f.shown(layer.box[name]),
        { min: f.shown(limits.min), max: f.shown(limits.max) },
        (v) => {
          const now = engine.layer(layer.id)?.box ?? layer.box;
          engine.update(layer.id, { box: tidyBox({ ...now, [name]: f.fraction(v) }) });
        },
      );
    };
    return html`<div class="boxes">${field("x")}${field("y")}${field("w")}${field("h")}</div>`;
  }
}
