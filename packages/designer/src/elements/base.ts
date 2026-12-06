import { LitElement, type PropertyValues } from "lit";
import type { DesignerEngine } from "../engine.ts";
import { DEFAULT_INSTANCE, getDesigner } from "../registry.ts";
import { ensureFonts } from "./fonts.ts";
import { onHost, stringsOf } from "./host.ts";
import type { Strings } from "./strings.ts";

/**
 * What every designer element is: bound to a named instance (the `instance` attribute, "default"
 * without one), whose engine and host it draws, so a canvas in one column and a toolbox in
 * another edit one design.
 */
export abstract class DesignerElement extends LitElement {
  static override properties = {
    instance: { type: String, reflect: true },
  };

  declare instance: string;

  /** The instance this element draws; set while it's connected. */
  protected engine: DesignerEngine | null = null;
  private ends: (() => void)[] = [];

  constructor() {
    super();
    this.instance = DEFAULT_INSTANCE;
  }

  protected get strings(): Strings {
    return stringsOf(this.instance);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    ensureFonts();
    this.attach();
  }

  override disconnectedCallback(): void {
    this.detach();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (this.isConnected && changed.has("instance") && this.engine?.name !== this.instance)
      this.attach();
  }

  /** The engine's events this element passes on as DOM events (`st-designer-…`). */
  protected wire(_engine: DesignerEngine): (() => void)[] {
    return [];
  }

  protected fire(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private attach(): void {
    this.detach();
    const engine = getDesigner(this.instance);
    this.engine = engine;
    this.ends = [
      engine.subscribe(() => this.requestUpdate()),
      onHost(this.instance, () => this.requestUpdate()),
      ...this.wire(engine),
    ];
    this.requestUpdate();
  }

  private detach(): void {
    for (const end of this.ends) end();
    this.ends = [];
    this.engine = null;
  }
}
