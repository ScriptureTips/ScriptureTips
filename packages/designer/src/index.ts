/**
 * `@scripturetips/designer` core (docs/designer.md): the design format and its checker, the
 * geometry, the engine and the registry. No DOM and no imports.
 */

export { borderSvg } from "./border.ts";
export { type DesignChange, describeChange } from "./describe.ts";
export {
  type AssetChoice,
  type Canvas,
  DesignerEngine,
  type DesignerError,
  type DesignerEventName,
  type DesignerEvents,
  type DesignerOptions,
  type DesignerState,
  type LayerPatch,
  type Unsubscribe,
} from "./engine.ts";
export {
  BORDER_STYLES,
  BORDER_WEIGHT,
  BOX_LIMITS,
  type BorderLayer,
  type BorderStyle,
  type Box,
  checkDesign,
  DEFAULT_LIMITS,
  DESIGN_VERSION,
  type Design,
  type DesignLimits,
  designAssets,
  EMPTY_DESIGN,
  type Focus,
  IMAGE_FITS,
  type ImageFit,
  type ImageLayer,
  isDesign,
  LAYER_TYPES,
  type Layer,
  type LayerType,
  OPTIONAL_PROPERTIES,
  type OptionalProperty,
  type Size,
  STRETCH_LIMITS,
  sameDesign,
  TEXT_ALIGNS,
  TEXT_SIZE,
  type TextAlign,
  type TextLayer,
  ZOOM_LIMITS,
} from "./format.ts";
export {
  CORNERS,
  type Corner,
  drawnPicture,
  GRID_MAX_LINES,
  gridLines,
  gridZones,
  moveBox,
  moveBoxes,
  newLayerId,
  reordered,
  resizeBox,
  resizeTurned,
  type SnapLines,
  snapBy,
  snapResize,
  tidyBox,
  tidyRotation,
  withLayer,
  withoutLayer,
} from "./geometry.ts";
export { historyKey } from "./keys.ts";
export {
  DEFAULT_INSTANCE,
  designerNames,
  getDesigner,
  removeDesigner,
  ScriptureTipsDesigner,
} from "./registry.ts";
