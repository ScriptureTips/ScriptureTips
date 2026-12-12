/**
 * The designer elements (Lit web components, designer.md §7): `<st-designer-canvas>`,
 * `<st-designer-toolbox>`, `<st-designer-view>` and `<st-designer>`. Importing this registers
 * them, and puts `ScriptureTipsDesigner` on the page for scripts. Needs a browser: the core,
 * without the DOM, is `@scripturetips/designer`.
 */

export { DesignerElement } from "./base.ts";
export { StDesignerCanvas } from "./canvas.ts";
export { defineDesignerElements } from "./define.ts";
export { StDesigner } from "./designer.ts";
export {
  type AssetImage,
  type AssetInfo,
  type AssetState,
  assetInfo,
  type DesignerHost,
  type Guide,
  gridOf,
  hostOf,
  type LayerNote,
  type Overlay,
  removeHost,
  setGrid,
  setHost,
  setSnap,
  snapOf,
  type TextPreset,
} from "./host.ts";
export { ELEMENT_ICONS, type ElementIcon } from "./icons.ts";
export { DEFAULT_STRINGS, fill, type Strings } from "./strings.ts";
export { StDesignerToolbox } from "./toolbox.ts";
export { StDesignerView } from "./view.ts";
