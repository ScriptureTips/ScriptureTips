/**
 * The face designed text is drawn in, on the document (a shadow root can't declare fonts): the
 * book's font (Gentium) where the device has it, else another serif, given Typst's metrics so
 * lines sit as printed: 1.2 of the size apart, the first baseline 0.9 of it below the box's top.
 */
const FACES = [
  [
    "normal",
    400,
    [
      "Gentium",
      "Gentium Plus",
      "Georgia",
      "Times New Roman",
      "Liberation Serif",
      "Noto Serif",
      "DejaVu Serif",
    ],
  ],
  [
    "normal",
    700,
    [
      "Gentium Bold",
      "Gentium Plus Bold",
      "Georgia Bold",
      "Times New Roman Bold",
      "Liberation Serif Bold",
      "Noto Serif Bold",
      "DejaVu Serif Bold",
    ],
  ],
  [
    "italic",
    400,
    [
      "Gentium Italic",
      "Gentium Plus Italic",
      "Georgia Italic",
      "Times New Roman Italic",
      "Liberation Serif Italic",
      "Noto Serif Italic",
      "DejaVu Serif Italic",
    ],
  ],
  [
    "italic",
    700,
    [
      "Gentium Bold Italic",
      "Gentium Plus Bold Italic",
      "Georgia Bold Italic",
      "Times New Roman Bold Italic",
      "Liberation Serif Bold Italic",
      "Noto Serif Bold Italic",
      "DejaVu Serif Bold Italic",
    ],
  ],
] as const;

const ID = "st-designer-fonts";

/** Declares the face once per document. */
export function ensureFonts(): void {
  if (typeof document === "undefined" || document.getElementById(ID)) return;
  const style = document.createElement("style");
  style.id = ID;
  style.textContent = FACES.map(
    ([style, weight, names]) =>
      `@font-face{font-family:"st-designer-text";font-style:${style};font-weight:${weight};` +
      `src:${names.map((n) => `local("${n}")`).join(",")};` +
      "ascent-override:90%;descent-override:30%;line-gap-override:0%}",
  ).join("\n");
  document.head.append(style);
}
