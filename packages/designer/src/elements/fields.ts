import { html, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { live } from "lit/directives/live.js";
import type { DesignerEngine } from "../engine.ts";
import { BOX_LIMITS, type Layer } from "../format.ts";
import { tidyBox } from "../geometry.ts";
import { boxField, fieldUnit } from "./model.ts";
import { fill, type Strings } from "./strings.ts";

/**
 * A number field, its value taken when it's left or Enter is pressed: within its limits. With
 * `short`, that word is shown over it and `label` is only its accessible name (the canvas's place
 * and size bar, where there's room for a word each).
 */
export function numberField(
  label: string,
  value: number,
  limits: { min: number; max: number; step?: number },
  commit: (value: number) => void,
  short?: string,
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
    ><span aria-hidden=${ifDefined(short ? "true" : undefined)}>${short ?? label}</span
    ><input
      type="number"
      aria-label=${ifDefined(short ? label : undefined)}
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
 * A layer's place and size, in the host's unit, from the canvas's top left: four fields, named in
 * full ("From the left (mm)"), and with `short` shown by a word each ("Left"). With `keep`, a
 * new width scales the height alike, and a new height the width: its proportions kept.
 */
export function boxFields(
  engine: DesignerEngine,
  layer: Layer,
  strings: Strings,
  display: "mm" | "in" | "px" | undefined,
  short = false,
  keep = false,
): TemplateResult[] {
  const { canvas } = engine.state;
  const { unit } = fieldUnit(canvas, display);
  const words = { x: strings.boxX, y: strings.boxY, w: strings.boxW, h: strings.boxH };
  const shortWords = { x: strings.left, y: strings.top, w: strings.width, h: strings.height };
  return (["x", "y", "w", "h"] as const).map((name) => {
    const f = boxField(canvas, display, name);
    const limits = name === "x" || name === "y" ? BOX_LIMITS.position : BOX_LIMITS.size;
    return numberField(
      fill(words[name], { unit }),
      f.shown(layer.box[name]),
      { min: f.shown(limits.min), max: f.shown(limits.max) },
      (v) => {
        const now = engine.layer(layer.id)?.box ?? layer.box;
        const to = f.fraction(v);
        if (keep && (name === "w" || name === "h") && now.w > 0 && now.h > 0) {
          // Both scaled alike, as far as both stay within their limits.
          const { min, max } = BOX_LIMITS.size;
          const k = Math.min(
            Math.max(to / now[name], Math.max(min / now.w, min / now.h)),
            Math.min(max / now.w, max / now.h),
          );
          engine.update(layer.id, { box: tidyBox({ ...now, w: now.w * k, h: now.h * k }) });
          return;
        }
        engine.update(layer.id, { box: tidyBox({ ...now, [name]: to }) });
      },
      short ? shortWords[name] : undefined,
    );
  });
}
