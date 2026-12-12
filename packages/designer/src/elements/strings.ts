/**
 * The elements' words (designer.md §6): New Zealand English, like the rest of the product. A host
 * passes its own (`DesignerHost.strings`), each one replacing the default. `{name}` placeholders
 * are filled by `fill`.
 */
export interface Strings {
  readonly canvas: string;
  readonly deselect: string;
  readonly undo: string;
  readonly redo: string;
  readonly elements: string;
  readonly addPicture: string;
  readonly addText: string;
  readonly full: string;
  readonly empty: string;
  readonly layers: string;
  readonly layersHint: string;
  readonly moveLayer: string;
  readonly moved: string;
  readonly removeLayer: string;
  readonly pictureName: string;
  readonly pictureNumber: string;
  readonly textName: string;
  readonly textNumber: string;
  readonly noPicture: string;
  readonly missing: string;
  readonly waiting: string;
  readonly choose: string;
  readonly change: string;
  readonly openPicture: string;
  readonly openText: string;
  readonly fontSizeAlign: string;
  readonly styleColor: string;
  readonly sizeShort: string;
  readonly placeSize: string;
  readonly placeSizeOf: string;
  readonly keepRatio: string;
  readonly left: string;
  readonly top: string;
  readonly width: string;
  readonly height: string;
  readonly document: string;
  readonly documentPage: string;
  readonly pagesOf: string;
  readonly pageItem: string;
  readonly fit: string;
  readonly fitFill: string;
  readonly fitFit: string;
  readonly fitCover: string;
  readonly fitContain: string;
  readonly text: string;
  readonly sizePt: string;
  readonly sizePx: string;
  readonly align: string;
  readonly alignLeft: string;
  readonly alignCenter: string;
  readonly alignRight: string;
  readonly alignJustify: string;
  readonly bold: string;
  readonly italic: string;
  readonly color: string;
  readonly boxX: string;
  readonly boxY: string;
  readonly boxW: string;
  readonly boxH: string;
  readonly addBorder: string;
  readonly borderName: string;
  readonly borderNumber: string;
  readonly openBorder: string;
  readonly borderStyle: string;
  readonly colors: string;
  readonly borderColor: string;
  readonly thickness: string;
  readonly thicknessShort: string;
  readonly background: string;
  readonly noBackground: string;
  readonly opacity: string;
  readonly opacityShort: string;
  /** The color picker's square, hue slider and code field. */
  readonly shade: string;
  readonly hue: string;
  readonly colorCode: string;
  readonly borderNone: string;
  readonly borderLine: string;
  readonly borderDouble: string;
  readonly borderDashed: string;
  readonly borderDotted: string;
  readonly borderRounded: string;
  readonly borderCertificate: string;
  readonly borderCorners: string;
  readonly borderBeaded: string;
  readonly borderGreek: string;
  readonly alignTab: string;
  readonly alignNone: string;
  readonly alignTo: string;
  readonly alignToPage: string;
  readonly alignToArea: string;
  readonly alignToFirst: string;
  readonly alignToLast: string;
  readonly alignMode: string;
  readonly alignGroup: string;
  readonly alignEach: string;
  readonly lineUpAcross: string;
  readonly lineUpDown: string;
  readonly lineLeft: string;
  readonly lineCenterX: string;
  readonly lineRight: string;
  readonly lineTop: string;
  readonly lineCenterY: string;
  readonly lineBottom: string;
  readonly spreadAcross: string;
  readonly spreadDown: string;
  readonly spreadEvenlyX: string;
  readonly spreadBetweenX: string;
  readonly spreadTouchingX: string;
  readonly spreadEvenlyY: string;
  readonly spreadBetweenY: string;
  readonly spreadTouchingY: string;
  readonly sameSize: string;
  readonly sameWidth: string;
  readonly sameHeight: string;
  readonly sameProportions: string;
  readonly sameStretch: string;
  readonly sameCrop: string;
  readonly sameShape: string;
  readonly invalid: string;
  readonly pickFailed: string;
}

export const DEFAULT_STRINGS: Strings = {
  canvas: "The page being designed",
  deselect: "Choose nothing",
  undo: "Undo",
  redo: "Redo",
  elements: "Elements",
  addPicture: "Picture",
  addText: "Text",
  full: "A page holds up to {max} pictures, text boxes and borders.",
  empty: "Nothing on this page yet: it prints blank.",
  layers: "Layers",
  layersHint:
    "Front first. Drag one by its handle to change the order, or press the arrow keys on the handle.",
  moveLayer: "Move {name}",
  moved: "{name}: {position} of {count}",
  removeLayer: "Delete {name}",
  pictureName: "Picture {number}: {words}",
  pictureNumber: "Picture {number}",
  textName: "Text {number}: {words}",
  textNumber: "Text {number}",
  noPicture: "No picture",
  missing: "This picture can't be found.",
  waiting: "Getting the picture ready…",
  choose: "Choose a picture",
  change: "Change the picture",
  openPicture: "Picture options: {name}",
  openText: "Text options: {name}",
  fontSizeAlign: "Font size and alignment",
  styleColor: "Style and colour",
  sizeShort: "Size",
  placeSize: "Size and position",
  placeSizeOf: "Size and position ({unit})",
  keepRatio: "Keep width and height in proportion",
  left: "Left",
  top: "Top",
  width: "Width",
  height: "Height",
  document: "Document",
  documentPage: "{name} · page {page}",
  pagesOf: "Pages of {name}",
  pageItem: "Page {page}",
  fit: "Fit",
  fitFill: "Fill the frame (cropped)",
  fitFit: "Whole picture inside",
  fitCover: "Cover",
  fitContain: "Contain",
  text: "Text",
  sizePt: "Font size (pt)",
  sizePx: "Font size (px)",
  align: "Alignment",
  alignLeft: "Left",
  alignCenter: "Centre",
  alignRight: "Right",
  alignJustify: "Justified",
  bold: "Bold",
  italic: "Italic",
  color: "Colour",
  boxX: "From the left ({unit})",
  boxY: "From the top ({unit})",
  boxW: "Width ({unit})",
  boxH: "Height ({unit})",
  addBorder: "Border",
  borderName: "Border {number}: {words}",
  borderNumber: "Border {number}",
  openBorder: "Border options: {name}",
  borderStyle: "Border style",
  colors: "Colours",
  borderColor: "Border colour",
  thickness: "Thickness (pt)",
  thicknessShort: "Thickness",
  background: "Background",
  noBackground: "No background",
  opacity: "Background opacity (%)",
  opacityShort: "Opacity %",
  shade: "Shade",
  hue: "Hue",
  colorCode: "Colour code",
  borderNone: "None",
  borderLine: "Line",
  borderDouble: "Double",
  borderDashed: "Dashed",
  borderDotted: "Dotted",
  borderRounded: "Rounded",
  borderCertificate: "Certificate",
  borderCorners: "Classic corners",
  borderBeaded: "Beaded",
  borderGreek: "Greek key",
  alignTab: "Align",
  alignNone: "Choose one or more elements to line them up.",
  alignTo: "Relative to",
  alignToPage: "Page",
  alignToArea: "Print area",
  alignToFirst: "First chosen",
  alignToLast: "Last chosen",
  alignMode: "Move them",
  alignGroup: "As a group",
  alignEach: "Individually",
  lineUpAcross: "Line up across",
  lineUpDown: "Line up down",
  lineLeft: "Left edges",
  lineCenterX: "Centres, across",
  lineRight: "Right edges",
  lineTop: "Top edges",
  lineCenterY: "Centres, down",
  lineBottom: "Bottom edges",
  spreadAcross: "Spread across",
  spreadDown: "Spread down",
  spreadEvenlyX: "Evenly across, with space at the ends",
  spreadBetweenX: "Across, from edge to edge",
  spreadTouchingX: "Across, touching",
  spreadEvenlyY: "Evenly down, with space at the ends",
  spreadBetweenY: "Down, from edge to edge",
  spreadTouchingY: "Down, touching",
  sameSize: "Same size",
  sameWidth: "Same width",
  sameHeight: "Same height",
  sameProportions: "Keep proportions",
  sameStretch: "Stretch",
  sameCrop: "Crop",
  sameShape: "Shape",
  invalid: "That change couldn't be made.",
  pickFailed: "The picture couldn't be chosen. Try again.",
};

/** Fills `{name}` placeholders. */
export const fill = (text: string, values: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{(\w+)\}/g, (whole, key: string) => String(values[key] ?? whole));
