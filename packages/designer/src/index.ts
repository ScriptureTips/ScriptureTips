/**
 * `@scripturetips/designer` core (docs/designer.md): the design format and its checker, the
 * geometry, the engine and the registry. No DOM and no imports.
 */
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
  BOX_LIMITS,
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
  moveBox,
  newLayerId,
  reordered,
  resizeBox,
  tidyBox,
  tidyRotation,
  withLayer,
  withoutLayer,
} from "./geometry.ts";
export {
  DEFAULT_INSTANCE,
  designerNames,
  getDesigner,
  removeDesigner,
  ScriptureTipsDesigner,
} from "./registry.ts";
