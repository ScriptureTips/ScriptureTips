// cspell:words rrggbb
import type { Canvas } from "../engine.ts";
import type { BorderStyle, Box, Design, Layer } from "../format.ts";
import { fill, type Strings } from "./strings.ts";

export { historyKey } from "../keys.ts";

/**
 * The elements' arithmetic, without the DOM, so it's tested on its own: text sizes on the canvas,
 * the keys that move a layer, the units of the place and size fields, and the layers' names.
 */

/** A point in mm. */
export const PT_MM = 25.4 / 72;

/**
 * A text size as a share of the canvas's width, in `cqw` (the canvas is a size container): points
 * on a canvas in mm, pixels on one in px, so text shows at the size it prints at any screen size.
 */
export function textCqw(size: number, canvas: Canvas): number {
  const across = canvas.unit === "mm" ? size * PT_MM : size;
  return (across / canvas.width) * 100;
}

/** A point in the canvas's units: a border's thickness is in points, as a text's size is. */
export const perPoint = (canvas: Canvas): number => (canvas.unit === "mm" ? PT_MM : 1);

/** A box as CSS percentages of the canvas. */
export const boxPercent = (box: Box) => ({
  left: `${box.x * 100}%`,
  top: `${box.y * 100}%`,
  width: `${box.w * 100}%`,
  height: `${box.h * 100}%`,
});

/**
 * How far an arrow key moves a layer, in the canvas's unit: 1 (10 with Shift) on a canvas in mm
 * or px. Null for any other key.
 */
export function arrowStep(key: string, shift: boolean): readonly [number, number] | null {
  const step = shift ? 10 : 1;
  switch (key) {
    case "ArrowLeft":
      return [-step, 0];
    case "ArrowRight":
      return [step, 0];
    case "ArrowUp":
      return [0, -step];
    case "ArrowDown":
      return [0, step];
    default:
      return null;
  }
}

/**
 * How far the R key turns the chosen layer, in degrees: 5 clockwise, with Shift anticlockwise, with
 * Ctrl 1 (Ctrl+Shift+R 1 anticlockwise). Null for any other key, and with Alt or ⌘ (left to the
 * browser).
 */
export function rotateKey(e: {
  readonly key: string;
  readonly code?: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}): number | null {
  if (e.altKey || e.metaKey) return null;
  if (e.code !== "KeyR" && e.key.toLowerCase() !== "r") return null;
  return (e.ctrlKey ? 1 : 5) * (e.shiftKey ? -1 : 1);
}

/**
 * The place and size fields' unit against the canvas: how many canvas units one of them is, and
 * how finely it's rounded.
 */
export function fieldUnit(
  canvas: Canvas,
  display: "mm" | "in" | "px" | undefined,
): { readonly unit: string; readonly perUnit: number; readonly digits: number } {
  if (canvas.unit === "px" || !display || display === "px" || display === "mm")
    return canvas.unit === "px"
      ? { unit: "px", perUnit: 1, digits: 1 }
      : { unit: "mm", perUnit: 1, digits: 10 };
  return { unit: "in", perUnit: 25.4, digits: 1000 };
}

/** A layer's box edge shown in the field's unit, and the fraction a typed value stands for. */
export function boxField(
  canvas: Canvas,
  display: "mm" | "in" | "px" | undefined,
  name: "x" | "y" | "w" | "h",
) {
  const { perUnit, digits } = fieldUnit(canvas, display);
  const across = (name === "x" || name === "w" ? canvas.width : canvas.height) / perUnit;
  return {
    shown: (fraction: number) => Math.round(fraction * across * digits) / digits,
    fraction: (value: number) => value / across,
  };
}

/** A border style's name: "Classic corners". */
export const borderStyleName = (style: BorderStyle, strings: Strings): string =>
  strings[`border${style[0]?.toUpperCase()}${style.slice(1)}` as keyof Strings];

/** A layer's few words: its text, the host's name for its picture, or its border's style. */
const wordsOf = (
  layer: Layer,
  strings: Strings,
  describe: (asset: string) => string | undefined,
): string =>
  layer.type === "text"
    ? layer.text.trim().replace(/\s+/g, " ").slice(0, 40)
    : layer.type === "border"
      ? borderStyleName(layer.style, strings)
      : layer.asset
        ? (describe(layer.asset) ?? "")
        : "";

/** Each layer's name in the list and the canvas, by ID: "Picture 1: Jerusalem", "Text 2". */
export function layerNames(
  design: Design,
  strings: Strings,
  describe: (asset: string) => string | undefined,
): Record<string, string> {
  const names: Record<string, string> = {};
  const counts = { image: 0, text: 0, border: 0 };
  const named = {
    image: [strings.pictureName, strings.pictureNumber],
    text: [strings.textName, strings.textNumber],
    border: [strings.borderName, strings.borderNumber],
  } as const;
  for (const layer of design.layers) {
    const number = ++counts[layer.type];
    const words = wordsOf(layer, strings, describe);
    const [withWords, alone] = named[layer.type];
    names[layer.id] = words ? fill(withWords, { number, words }) : fill(alone, { number });
  }
  return names;
}

/** A color as hue (0 to 360), saturation and brightness (0 to 1), for the color picker. */
export interface Hsv {
  readonly h: number;
  readonly s: number;
  readonly v: number;
}

/** `#rrggbb` (checked by the caller) as hue, saturation and brightness. */
export function hexToHsv(hex: string): Hsv {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map(
    (i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  let h = 0;
  if (d > 0) h = v === r ? (g - b) / d : v === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return { h: (h * 60 + 360) % 360, s: v === 0 ? 0 : d / v, v };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const part = (n: number) => {
    const k = (n + h / 60) % 6;
    const c = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${part(5)}${part(3)}${part(1)}`;
}

/** A typed color code as `#rrggbb` (with or without `#`, three digits or six), or null. */
export function typedColor(text: string): string | null {
  const hex = text.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(hex)) return `#${hex}`;
  return /^[0-9a-f]{3}$/.test(hex) ? `#${[...hex].map((c) => c + c).join("")}` : null;
}
