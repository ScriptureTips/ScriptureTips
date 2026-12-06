import { css, html, LitElement } from "lit";
import { DEFAULT_INSTANCE } from "../registry.ts";
import { tokens } from "./styles.ts";

/**
 * `<st-designer>` (designer.md §7): the canvas and the toolbox together, the toolbox beside the
 * canvas where there's room and under it where there isn't, for a host that doesn't place them
 * apart. Content given to it goes in the toolbox's slot.
 */
export class StDesigner extends LitElement {
  static override styles = [
    tokens,
    css`
      :host {
        display: block;
        container-type: inline-size;
      }

      .both > * {
        min-width: 0;
      }

      .both {
        display: grid;
        grid-template-columns: minmax(16rem, 22rem) minmax(0, 1fr);
        gap: 1.5rem;
        align-items: start;
      }

      @container (max-width: 44rem) {
        .both {
          grid-template-columns: minmax(0, 1fr);
        }

        st-designer-toolbox {
          order: 1;
        }
      }
    `,
  ];
  static override properties = { instance: { type: String, reflect: true } };

  declare instance: string;

  constructor() {
    super();
    this.instance = DEFAULT_INSTANCE;
  }

  override render() {
    return html`<div class="both" part="both">
      <st-designer-toolbox instance=${this.instance} part="toolbox"><slot></slot></st-designer-toolbox>
      <st-designer-canvas instance=${this.instance} part="canvas"></st-designer-canvas>
    </div>`;
  }
}
