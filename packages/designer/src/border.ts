/**
 * A border layer drawn as SVG (designer.md §3): the canvas shows it as an image, and the PDF
 * worker hands the same SVG to Typst, so screen and print match. Lines and ornaments lie just
 * inside the box, over its background. Pure and without imports beyond the format's types.
 */

import type { BorderLayer, BorderStyle } from "./format.ts";

/** How many times its thickness a style needs across the box's shorter side, at the least. */
const ROOM: Readonly<Record<BorderStyle, number>> = {
  none: 1,
  line: 4,
  double: 10,
  dashed: 4,
  dotted: 4,
  rounded: 8,
  certificate: 14,
  corners: 26,
  beaded: 10,
  greek: 16,
};

const n = (v: number) => String(Math.round(v * 1000) / 1000);

/** A rectangle `inset` inside a box `w` × `h`, stroked, with corners rounded by `r`. */
function frame(w: number, h: number, inset: number, stroke: string, width: number, r = 0) {
  const rx = r > 0 ? ` rx="${n(r)}"` : "";
  return `<rect x="${n(inset)}" y="${n(inset)}" width="${n(w - 2 * inset)}" height="${n(h - 2 * inset)}"${rx} fill="none" stroke="${stroke}" stroke-width="${n(width)}"/>`;
}

/**
 * Something drawn along each side, in the side's own terms: `x` along it from `start` to its
 * length less `start`, `y` inward from the edge. The top side as given, the others turned to it.
 */
function sides(w: number, h: number, start: number, draw: (length: number) => string): string {
  return [
    `<g transform="translate(${n(start)} 0)">${draw(w - 2 * start)}</g>`,
    `<g transform="translate(${n(w)} ${n(start)}) rotate(90)">${draw(h - 2 * start)}</g>`,
    `<g transform="translate(${n(w - start)} ${n(h)}) rotate(180)">${draw(w - 2 * start)}</g>`,
    `<g transform="translate(0 ${n(h - start)}) rotate(270)">${draw(h - 2 * start)}</g>`,
  ].join("");
}

/** Something drawn at the top left corner, and turned to each other corner (it must be the same mirrored across the diagonal). */
function corners(w: number, h: number, body: string): string {
  return [
    `<g>${body}</g>`,
    `<g transform="translate(${n(w)} 0) rotate(90)">${body}</g>`,
    `<g transform="translate(${n(w)} ${n(h)}) rotate(180)">${body}</g>`,
    `<g transform="translate(0 ${n(h)}) rotate(270)">${body}</g>`,
  ].join("");
}

/** Dots of radius `r` about `gap` apart along each side, `inset` in, one at each corner. */
function beads(w: number, h: number, inset: number, r: number, gap: number, color: string) {
  const along = (length: number) => {
    const count = Math.max(1, Math.round(length / gap));
    const step = length / count;
    let out = "";
    // Each side's first bead is a corner's; its last is the next side's first.
    for (let i = 0; i < count; i++)
      out += `<circle cx="${n(i * step)}" cy="${n(inset)}" r="${n(r)}" fill="${color}"/>`;
    return out;
  };
  return sides(w, h, inset, along);
}

/** A Greek key along a side: hooks between two rails, `u` its line, each about 6 `u` long. */
function greekSide(length: number, u: number, color: string): string {
  const count = Math.max(1, Math.floor(length / (6 * u)));
  const p = length / count;
  const x = (at: number) => n((at * p) / 6);
  let d = "";
  for (let i = 0; i < count; i++) {
    const o = i * 6;
    d += `M${x(o + 0.5)} ${n(6.5 * u)}V${n(2.5 * u)}H${x(o + 4.5)}V${n(4.5 * u)}H${x(o + 2.5)}`;
  }
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${n(u)}" stroke-linejoin="miter" stroke-linecap="square"/>`;
}

/**
 * The SVG of a border `width` × `height` (in the canvas's units), `perPoint` of them a point: its
 * background, then its lines or ornaments. Its thickness is held down where the box is too small
 * for the style. The colors are checked hex (`checkDesign`), so the markup holds nothing of the
 * user's but numbers and colors.
 */
export function borderSvg(
  layer: Pick<BorderLayer, "style" | "color" | "weight" | "background" | "opacity">,
  width: number,
  height: number,
  perPoint: number,
): string {
  const w = Math.max(width, 1e-6);
  const h = Math.max(height, 1e-6);
  const u = Math.min(layer.weight * perPoint, Math.min(w, h) / ROOM[layer.style]);
  const c = layer.color;
  const radius = Math.max(3 * u, Math.min(w, h) * 0.06);
  const parts: string[] = [];
  if (layer.background && layer.opacity > 0) {
    const r = layer.style === "rounded" ? ` rx="${n(radius + u / 2)}"` : "";
    parts.push(
      `<rect x="0" y="0" width="${n(w)}" height="${n(h)}"${r} fill="${layer.background}" fill-opacity="${n(layer.opacity)}"/>`,
    );
  }
  switch (layer.style) {
    case "none":
      break;
    case "line":
      parts.push(frame(w, h, u / 2, c, u));
      break;
    case "double":
      parts.push(frame(w, h, u / 2, c, u), frame(w, h, 3.5 * u, c, u));
      break;
    case "dashed":
      parts.push(
        frame(w, h, u / 2, c, u).replace("/>", ` stroke-dasharray="${n(4 * u)} ${n(2.5 * u)}"/>`),
      );
      break;
    case "dotted":
      parts.push(beads(w, h, u, u / 2, 2.5 * u, c));
      break;
    case "rounded":
      parts.push(frame(w, h, u / 2, c, u, radius));
      break;
    case "certificate": {
      // A heavy outer rule; a fine inner one, its corners cut by quarter circles, a diamond in each.
      const i = 5 * u;
      const r = 4 * u;
      const fine = 0.6 * u;
      parts.push(frame(w, h, 0.75 * u, c, 1.5 * u));
      parts.push(
        `<path d="M${n(i + r)} ${n(i)}H${n(w - i - r)}A${n(r)} ${n(r)} 0 0 0 ${n(w - i)} ${n(i + r)}V${n(h - i - r)}A${n(r)} ${n(r)} 0 0 0 ${n(w - i - r)} ${n(h - i)}H${n(i + r)}A${n(r)} ${n(r)} 0 0 0 ${n(i)} ${n(h - i - r)}V${n(i + r)}A${n(r)} ${n(r)} 0 0 0 ${n(i + r)} ${n(i)}Z" fill="none" stroke="${c}" stroke-width="${n(fine)}"/>`,
      );
      const d = 1.6 * u;
      parts.push(
        corners(
          w,
          h,
          `<path d="M${n(i - d)} ${n(i)}L${n(i)} ${n(i - d)}L${n(i + d)} ${n(i)}L${n(i)} ${n(i + d)}Z" fill="${c}"/>`,
        ),
      );
      break;
    }
    case "corners": {
      // A fine line, and at each corner a bracket outside it with a curl and a dot inside.
      parts.push(frame(w, h, 3.5 * u, c, 0.7 * u));
      parts.push(
        corners(
          w,
          h,
          `<path d="M${n(u)} ${n(12 * u)}V${n(u)}H${n(12 * u)}" fill="none" stroke="${c}" stroke-width="${n(1.2 * u)}"/>` +
            `<path d="M${n(6 * u)} ${n(11 * u)}Q${n(6 * u)} ${n(6 * u)} ${n(11 * u)} ${n(6 * u)}" fill="none" stroke="${c}" stroke-width="${n(0.8 * u)}" stroke-linecap="round"/>` +
            `<circle cx="${n(5.6 * u)}" cy="${n(5.6 * u)}" r="${n(0.9 * u)}" fill="${c}"/>`,
        ),
      );
      break;
    }
    case "beaded":
      parts.push(beads(w, h, 1.2 * u, 1.1 * u, 3.4 * u, c), frame(w, h, 3.6 * u, c, 0.4 * u));
      break;
    case "greek": {
      // Two rails, a key between them along each side, and a square in each corner.
      const m = 7 * u;
      parts.push(frame(w, h, u / 2, c, u), frame(w, h, m - u / 2, c, u));
      parts.push(sides(w, h, m, (length) => greekSide(length, u, c)));
      parts.push(
        corners(
          w,
          h,
          `<rect x="${n(2.5 * u)}" y="${n(2.5 * u)}" width="${n(2 * u)}" height="${n(2 * u)}" fill="none" stroke="${c}" stroke-width="${n(u)}"/>`,
        ),
      );
      break;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(w)} ${n(h)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="none">${parts.join("")}</svg>`;
}
