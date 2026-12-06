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
  readonly add: string;
  readonly addPicture: string;
  readonly addText: string;
  readonly full: string;
  readonly empty: string;
  readonly layers: string;
  readonly pictureName: string;
  readonly pictureNumber: string;
  readonly textName: string;
  readonly textNumber: string;
  readonly noPicture: string;
  readonly missing: string;
  readonly waiting: string;
  readonly choose: string;
  readonly change: string;
  readonly assetPage: string;
  readonly fit: string;
  readonly fitFill: string;
  readonly fitFit: string;
  readonly zoom: string;
  readonly panAcross: string;
  readonly panDown: string;
  readonly text: string;
  readonly sizePt: string;
  readonly sizePx: string;
  readonly align: string;
  readonly alignLeft: string;
  readonly alignCenter: string;
  readonly alignRight: string;
  readonly alignJustify: string;
  readonly style: string;
  readonly bold: string;
  readonly italic: string;
  readonly color: string;
  readonly rotation: string;
  readonly boxX: string;
  readonly boxY: string;
  readonly boxW: string;
  readonly boxH: string;
  readonly forward: string;
  readonly backward: string;
  readonly remove: string;
  readonly removeTitle: string;
  readonly removeMessage: string;
  readonly cancel: string;
  readonly invalid: string;
  readonly pickFailed: string;
}

export const DEFAULT_STRINGS: Strings = {
  canvas: "The page being designed",
  deselect: "Choose nothing",
  undo: "Undo",
  redo: "Redo",
  add: "Add",
  addPicture: "Picture",
  addText: "Text",
  full: "A page holds up to {max} pictures and text boxes.",
  empty: "Nothing on this page yet: it prints blank.",
  layers: "On this page, front first",
  pictureName: "Picture {number}: {words}",
  pictureNumber: "Picture {number}",
  textName: "Text {number}: {words}",
  textNumber: "Text {number}",
  noPicture: "No picture",
  missing: "This picture can't be found.",
  waiting: "Getting the picture ready…",
  choose: "Choose a picture",
  change: "Change the picture",
  assetPage: "Page of the document (1 to {pages})",
  fit: "Fit",
  fitFill: "Fill the frame (cropped)",
  fitFit: "Whole picture inside",
  zoom: "Zoom: {percent}%",
  panAcross: "Part shown, left to right",
  panDown: "Part shown, top to bottom",
  text: "Text",
  sizePt: "Font size (pt)",
  sizePx: "Font size (px)",
  align: "Alignment",
  alignLeft: "Left",
  alignCenter: "Centre",
  alignRight: "Right",
  alignJustify: "Justified",
  style: "Style",
  bold: "Bold",
  italic: "Italic",
  color: "Colour",
  rotation: "Rotation (degrees)",
  boxX: "From the left ({unit})",
  boxY: "From the top ({unit})",
  boxW: "Width ({unit})",
  boxH: "Height ({unit})",
  forward: "Bring forward",
  backward: "Send back",
  remove: "Delete",
  removeTitle: "Delete this from the page?",
  removeMessage: "“{name}” will be removed from the page. Undo puts it back.",
  cancel: "Cancel",
  invalid: "That change couldn't be made.",
  pickFailed: "The picture couldn't be chosen. Try again.",
};

/** Fills `{name}` placeholders. */
export const fill = (text: string, values: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{(\w+)\}/g, (whole, key: string) => String(values[key] ?? whole));
