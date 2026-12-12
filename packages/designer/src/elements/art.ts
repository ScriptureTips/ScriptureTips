import { html, nothing, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { borderSvg } from "../border.ts";
import type { Canvas } from "../engine.ts";
import type { BorderLayer, Design, ImageLayer, Layer, TextLayer } from "../format.ts";
import { drawnPicture } from "../geometry.ts";
import { assetImage, hostOf, stringsOf } from "./host.ts";
import { boxPercent, perPoint, textCqw } from "./model.ts";

/** A layer's place on the canvas, turned about its center. */
export const layerStyle = (layer: Layer) =>
  styleMap({
    ...boxPercent(layer.box),
    ...(layer.rotation ? { transform: `rotate(${layer.rotation}deg)` } : {}),
  });

function textArt(layer: TextLayer, canvas: Canvas): TemplateResult {
  return html`<span
    class="text"
    part="text"
    ?data-justify=${layer.align === "justify"}
    style=${styleMap({
      fontSize: `${textCqw(layer.size, canvas)}cqw`,
      textAlign: layer.align,
      fontWeight: layer.bold ? "700" : "400",
      fontStyle: layer.italic ? "italic" : "normal",
      color: layer.color,
    })}
    >${layer.text}</span
  >`;
}

function pictureArt(name: string, layer: ImageLayer, canvas: Canvas): TemplateResult {
  const strings = stringsOf(name);
  if (!layer.asset) return html`<span class="frame-note" part="empty">${strings.noPicture}</span>`;
  const state = assetImage(name, layer.asset, layer.assetPage);
  if (state === "missing")
    return html`<span class="frame-note" part="empty">${strings.missing}</span>`;
  if (state === "waiting" || state === "loading")
    return html`<span class="frame-note" part="empty">${strings.waiting}</span>`;
  // The box as it is: one at the canvas's edge is carried into the bleed only in print.
  const frame = { width: layer.box.w * canvas.width, height: layer.box.h * canvas.height };
  const drawn = drawnPicture(frame, state, layer);
  return html`<span class="frame" part="frame"
    ><img
      src=${state.url}
      alt=""
      draggable="false"
      style=${styleMap({
        left: `${(drawn.x / frame.width) * 100}%`,
        top: `${(drawn.y / frame.height) * 100}%`,
        width: `${(drawn.width / frame.width) * 100}%`,
        height: `${(drawn.height / frame.height) * 100}%`,
      })}
  /></span>`;
}

/** A border: its SVG (the one the PDF prints), filling its box. */
function borderArt(layer: BorderLayer, canvas: Canvas): TemplateResult {
  const svg = borderSvg(
    layer,
    layer.box.w * canvas.width,
    layer.box.h * canvas.height,
    perPoint(canvas),
  );
  return html`<img
    class="border-art"
    part="border"
    src=${`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
    alt=""
    draggable="false"
  />`;
}

/** What one layer shows, filling its box. */
export const layerArt = (name: string, layer: Layer, canvas: Canvas): TemplateResult =>
  layer.type === "text"
    ? textArt(layer, canvas)
    : layer.type === "border"
      ? borderArt(layer, canvas)
      : pictureArt(name, layer, canvas);

/** The host's overlays (a picture's credit), drawn over the design. */
export function overlays(name: string, design: Design, canvas: Canvas) {
  const all = hostOf(name).overlays?.(design) ?? [];
  if (all.length === 0) return nothing;
  return all.map(
    (o) =>
      html`<span
        class="overlay"
        part="overlay"
        style=${styleMap({
          left: `${o.x * 100}%`,
          bottom: `${o.bottom * 100}%`,
          fontSize: `${textCqw(o.size, canvas)}cqw`,
        })}
        >${o.text}</span
      >`,
  );
}
