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
  full: "A page holds up to {max} pictures and text boxes.",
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
  invalid: "That change couldn't be made.",
  pickFailed: "The picture couldn't be chosen. Try again.",
};

/** Fills `{name}` placeholders. */
export const fill = (text: string, values: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{(\w+)\}/g, (whole, key: string) => String(values[key] ?? whole));
