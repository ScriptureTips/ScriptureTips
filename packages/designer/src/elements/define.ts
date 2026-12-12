import { ScriptureTipsDesigner } from "../registry.ts";
import { StDesignerCanvas } from "./canvas.ts";
import { StColorField } from "./color.ts";
import { StDesigner } from "./designer.ts";
import { StDesignerToolbox } from "./toolbox.ts";
import { StDesignerView } from "./view.ts";

const ELEMENTS: readonly (readonly [string, CustomElementConstructor])[] = [
  ["st-color-field", StColorField],
  ["st-designer-canvas", StDesignerCanvas],
  ["st-designer-toolbox", StDesignerToolbox],
  ["st-designer-view", StDesignerView],
  ["st-designer", StDesigner],
];

/** Registers the designer elements (once: asking again does nothing). */
export function defineDesignerElements(): void {
  for (const [name, element] of ELEMENTS)
    if (!customElements.get(name)) customElements.define(name, element);
}

defineDesignerElements();
// The page script's handle on the designers: `ScriptureTipsDesigner.get("page")`.
const page = globalThis as { ScriptureTipsDesigner?: typeof ScriptureTipsDesigner };
page.ScriptureTipsDesigner ??= ScriptureTipsDesigner;
