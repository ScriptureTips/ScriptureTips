import { html, LitElement, nothing } from "lit";
import type { Canvas } from "../engine.ts";
import { checkDesign, type Design } from "../format.ts";
import { DEFAULT_INSTANCE } from "../registry.ts";
import { layerArt, layerStyle, overlays } from "./art.ts";
import { ensureFonts } from "./fonts.ts";
import { onHost } from "./host.ts";
import { artStyles, tokens, viewStyles } from "./styles.ts";

/**
 * `<st-designer-view>` (designer.md §7): a design drawn, read-only, filling its box (a preview,
 * the flip view's page). It takes the design and canvas as properties (`.design`, `.canvas`), and
 * its pictures from the host of the instance it names, without an engine of its own.
 */
export class StDesignerView extends LitElement {
  static override styles = [tokens, artStyles, viewStyles];
  static override properties = {
    instance: { type: String, reflect: true },
    design: { attribute: false },
    canvas: { attribute: false },
  };

  declare instance: string;
  declare design: Design | null;
  declare canvas: Canvas | null;
  private end: (() => void) | null = null;

  constructor() {
    super();
    this.instance = DEFAULT_INSTANCE;
    this.design = null;
    this.canvas = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    ensureFonts();
    this.end = onHost(this.instance, () => this.requestUpdate());
  }

  override disconnectedCallback(): void {
    this.end?.();
    this.end = null;
    super.disconnectedCallback();
  }

  override updated(changed: Map<string, unknown>): void {
    if (changed.has("instance") && this.isConnected) {
      this.end?.();
      this.end = onHost(this.instance, () => this.requestUpdate());
    }
  }

  override render() {
    // Anything that isn't a design of this format draws nothing.
    const design = this.design ? checkDesign(this.design) : null;
    const canvas = this.canvas;
    if (!design || !canvas) return nothing;
    return html`<div class="art" part="art">
      ${design.layers.map(
        (layer) =>
          html`<div class="layer" part="layer" style=${layerStyle(layer)}>
            ${layerArt(this.instance, layer, canvas)}
          </div>`,
      )}
      ${overlays(this.instance, design, canvas)}
    </div>`;
  }
}
