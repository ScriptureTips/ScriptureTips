// cspell:words valuetext valuenow
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { styleMap } from "lit/directives/style-map.js";
import { type Hsv, hexToHsv, hsvToHex, typedColor } from "./model.ts";
import type { Strings } from "./strings.ts";
import { tokens } from "./styles.ts";

/** The ready colors: black to white, then the common hues. */
const SWATCHES = [
  "#000000",
  "#404040",
  "#808080",
  "#bfbfbf",
  "#ffffff",
  "#7f1d1d",
  "#b3261e",
  "#e0662e",
  "#e0a82e",
  "#f5d90a",
  "#2e7d32",
  "#0f766e",
  "#0054a5",
  "#44c8f5",
  "#5b3fa0",
  "#b0417a",
];

/**
 * `<st-color-field>`: a color's swatch which opens a picker (the owner, 2026-12-11: the browser's
 * own is bare on a phone, with no black), the same on every device: ready colors, a square of
 * saturation and brightness, a hue slider and the color's code. `color-input` is sent while
 * dragging, `color-change` when a color is settled on, `color-open` when the picker opens.
 */
export class StColorField extends LitElement {
  static override shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };
  static override properties = {
    label: { type: String },
    value: { type: String },
    strings: { attribute: false },
    open: { state: true },
    hsv: { state: true },
  };

  declare label: string;
  declare value: string;
  declare strings: Strings;
  declare open: boolean;
  declare hsv: Hsv;

  constructor() {
    super();
    this.label = "";
    this.value = "#000000";
    this.open = false;
    this.hsv = hexToHsv(this.value);
  }

  static override styles = [
    tokens,
    css`
      :host {
        display: inline-flex;
        flex-direction: column;
        gap: 0.25rem;
        font-size: 0.9rem;
        color: var(--_muted);
      }

      button {
        font: inherit;
        cursor: pointer;
      }

      .current {
        width: 3rem;
        height: 2rem;
        padding: 0.15rem;
        background: #fff;
        border: 1px solid var(--_field);
        border-radius: var(--_radius);
      }

      .current span {
        display: block;
        width: 100%;
        height: 100%;
        border-radius: 2px;
        box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.15);
      }

      .picker {
        position: fixed;
        inset: auto;
        box-sizing: border-box;
        width: min(17rem, calc(100vw - 0.5rem));
        margin: 0;
        padding: 0.6rem;
        flex-direction: column;
        gap: 0.6rem;
        color: var(--_ink);
        background: #fff;
        border: 1px solid var(--_rule);
        border-radius: var(--_radius);
        box-shadow: 0 8px 24px rgb(0 0 0 / 0.25);
      }

      .picker:popover-open {
        display: flex;
      }

      .swatches {
        display: grid;
        grid-template-columns: repeat(8, 1fr);
        gap: 0.3rem;
      }

      .swatches button {
        aspect-ratio: 1;
        padding: 0;
        border: 1px solid rgb(0 0 0 / 0.2);
        border-radius: 4px;
      }

      .swatches button[aria-pressed="true"] {
        outline: 2px solid var(--_accent);
        outline-offset: 1px;
      }

      .area {
        position: relative;
        height: 9rem;
        border-radius: 4px;
        touch-action: none;
        cursor: crosshair;
      }

      .dot {
        position: absolute;
        width: 0.9rem;
        height: 0.9rem;
        margin: -0.45rem 0 0 -0.45rem;
        border: 2px solid #fff;
        border-radius: 50%;
        box-shadow: 0 0 0 1px #000;
        pointer-events: none;
        box-sizing: border-box;
      }

      .hue {
        appearance: none;
        width: 100%;
        height: 0.9rem;
        margin: 0;
        border-radius: 0.45rem;
        background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
        touch-action: none;
      }

      .hue::-webkit-slider-thumb {
        appearance: none;
        width: 1.3rem;
        height: 1.3rem;
        border: 2px solid #fff;
        border-radius: 50%;
        background: transparent;
        box-shadow: 0 0 0 1px #000;
      }

      .hue::-moz-range-thumb {
        width: 1.1rem;
        height: 1.1rem;
        border: 2px solid #fff;
        border-radius: 50%;
        background: transparent;
        box-shadow: 0 0 0 1px #000;
      }

      .code {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        color: var(--_muted);
      }

      .code input {
        width: 7rem;
        padding: 0.35rem 0.5rem;
        font: inherit;
        font-size: 1rem;
        color: var(--_ink);
        border: 1px solid var(--_field);
        border-radius: var(--_radius);
      }
    `,
  ];

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("keydown", this.onKey);
    document.addEventListener("pointerdown", this.onOutside, true);
  }

  override disconnectedCallback(): void {
    this.removeEventListener("keydown", this.onKey);
    document.removeEventListener("pointerdown", this.onOutside, true);
    this.open = false;
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // A color set from outside; our own keeps its hue where the color can't say it (a grey).
    if (changed.has("value") && this.value.toLowerCase() !== hsvToHex(this.hsv))
      this.hsv = hexToHsv(this.value);
  }

  protected override updated(): void {
    const picker = this.renderRoot.querySelector<HTMLElement>(".picker");
    if (!picker || picker.matches(":popover-open")) return;
    // In the top layer, so no ancestor clips or moves it; by the swatch, within the window.
    picker.showPopover();
    const at = this.getBoundingClientRect();
    const { width, height } = picker.getBoundingClientRect();
    const room = document.documentElement;
    const left = Math.min(at.left, room.clientWidth - width - 4);
    const below = at.bottom + 4;
    const top = below + height <= room.clientHeight - 4 ? below : at.top - height - 4;
    picker.style.left = `${Math.max(4, left)}px`;
    picker.style.top = `${Math.max(4, top)}px`;
  }

  private readonly onKey = (e: KeyboardEvent) => {
    // Escape closes the picker alone, not what holds the field.
    if (e.key !== "Escape" || !this.open) return;
    e.preventDefault();
    e.stopPropagation();
    this.open = false;
    this.renderRoot.querySelector<HTMLElement>(".current")?.focus();
  };

  private readonly onOutside = (e: Event) => {
    if (this.open && !e.composedPath().includes(this)) this.open = false;
  };

  private send(type: "color-input" | "color-change" | "color-open", color: string) {
    this.dispatchEvent(new CustomEvent(type, { detail: color }));
  }

  /** A color settled on at once: a swatch, or a typed code. */
  private choose(color: string) {
    this.hsv = hexToHsv(color);
    this.send("color-input", color);
    this.send("color-change", color);
  }

  private drag(next: Partial<Hsv>) {
    this.hsv = { ...this.hsv, ...next };
    this.send("color-input", hsvToHex(this.hsv));
  }

  private settle() {
    this.send("color-change", hsvToHex(this.hsv));
  }

  private readonly onArea = (e: PointerEvent) => {
    const area = e.currentTarget as HTMLElement;
    if (e.type === "pointerdown") area.setPointerCapture(e.pointerId);
    else if (!area.hasPointerCapture(e.pointerId)) return;
    e.preventDefault();
    const { left, top, width, height } = area.getBoundingClientRect();
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    this.drag({ s: clamp((e.clientX - left) / width), v: clamp(1 - (e.clientY - top) / height) });
  };

  private readonly onAreaKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[
      e.key
    ];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const by = e.shiftKey ? 0.1 : 0.02;
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    const [x = 0, y = 0] = step;
    this.drag({ s: clamp(this.hsv.s + x * by), v: clamp(this.hsv.v + y * by) });
    this.settle();
  };

  private picker() {
    const { h, s, v } = this.hsv;
    const color = hsvToHex(this.hsv);
    const strings = this.strings;
    return html`<div class="picker" popover="manual" role="dialog" aria-label=${this.label}>
      <div class="swatches">
        ${SWATCHES.map(
          (c) =>
            html`<button
              type="button"
              style=${styleMap({ background: c })}
              aria-label=${c}
              title=${c}
              aria-pressed=${c === color ? "true" : "false"}
              @click=${() => this.choose(c)}
            ></button>`,
        )}
      </div>
      <div
        class="area"
        role="slider"
        tabindex="0"
        aria-label=${strings.shade}
        aria-valuetext=${color}
        aria-valuenow=${Math.round(v * 100)}
        style=${styleMap({
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h} 100% 50%))`,
        })}
        @pointerdown=${this.onArea}
        @pointermove=${this.onArea}
        @pointerup=${() => this.settle()}
        @keydown=${this.onAreaKey}
      >
        <span class="dot" style=${styleMap({ left: `${s * 100}%`, top: `${(1 - v) * 100}%` })}></span>
      </div>
      <input
        class="hue"
        type="range"
        min="0"
        max="359"
        aria-label=${strings.hue}
        .value=${live(String(Math.round(h)))}
        @input=${(e: Event) => this.drag({ h: Number((e.currentTarget as HTMLInputElement).value) })}
        @change=${() => this.settle()}
      />
      <label class="code"
        ><span>${strings.colorCode}</span
        ><input
          type="text"
          spellcheck="false"
          autocapitalize="off"
          maxlength="7"
          .value=${live(color)}
          @change=${(e: Event) => {
            const field = e.currentTarget as HTMLInputElement;
            const typed = typedColor(field.value);
            if (typed) this.choose(typed);
            else field.value = color;
          }}
      /></label>
    </div>`;
  }

  override render() {
    return html`<span>${this.label}</span>
      <button
        type="button"
        class="current"
        aria-label=${this.label}
        title=${this.label}
        aria-haspopup="dialog"
        aria-expanded=${this.open ? "true" : "false"}
        @click=${() => {
          this.open = !this.open;
          if (this.open) this.send("color-open", this.value);
        }}
      >
        <span style=${styleMap({ background: this.value })}></span>
      </button>
      ${this.open ? this.picker() : nothing}`;
  }
}
