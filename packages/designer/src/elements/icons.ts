import { svg, type TemplateResult } from "lit";

/** The element tiles' icons: a picture, and the kinds of text a host's presets name. */
export const ELEMENT_ICONS = ["picture", "text", "heading", "caption", "border"] as const;
export type ElementIcon = (typeof ELEMENT_ICONS)[number];

/** Drawn in the text color, 24 units square, hidden from assistive technology (the tile is named). */
const icon = (body: TemplateResult | readonly TemplateResult[]): TemplateResult =>
  svg`<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"
    fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

/**
 * The *Align* tab's icons, drawn across (`x`) and turned a quarter for down (`y`): a line for what
 * they line up with, and two bars or three blocks, light, for the layers.
 */
const rect = (axis: "x" | "y", x: number, y: number, w: number, h: number) =>
  axis === "x"
    ? svg`<rect x=${x} y=${y} width=${w} height=${h} rx="0.6" fill="currentColor" fill-opacity="0.25" />`
    : svg`<rect x=${y} y=${x} width=${h} height=${w} rx="0.6" fill="currentColor" fill-opacity="0.25" />`;
const rule = (axis: "x" | "y", at: number) =>
  axis === "x" ? svg`<path d=${`M${at} 3v18`} />` : svg`<path d=${`M3 ${at}h18`} />`;
const lined = (axis: "x" | "y", at: number, left: [number, number]) => [
  rule(axis, at),
  rect(axis, left[0], 6, 13, 4),
  rect(axis, left[1], 14, 8, 4),
];
const spread = (axis: "x" | "y", starts: readonly number[], walls: readonly number[]) => [
  ...walls.map((at) => rule(axis, at)),
  ...starts.map((at) => rect(axis, at, 7, 3.4, 10)),
];
const ALIGN_BODIES = {
  lineLeft: lined("x", 4, [4, 4]),
  lineCenterX: lined("x", 12, [5.5, 8]),
  lineRight: lined("x", 20, [7, 12]),
  lineTop: lined("y", 4, [4, 4]),
  lineCenterY: lined("y", 12, [5.5, 8]),
  lineBottom: lined("y", 20, [7, 12]),
  spreadEvenlyX: spread("x", [5.85, 10.3, 14.75], [3, 21]),
  spreadBetweenX: spread("x", [3.9, 10.3, 16.7], [3, 21]),
  spreadTouchingX: spread("x", [3.9, 7.3, 10.7], [3]),
  spreadEvenlyY: spread("y", [5.85, 10.3, 14.75], [3, 21]),
  spreadBetweenY: spread("y", [3.9, 10.3, 16.7], [3, 21]),
  spreadTouchingY: spread("y", [3.9, 7.3, 10.7], [3]),
  sameWidth: [
    svg`<path d="M4 3v18M20 3v18" stroke-dasharray="2 2" stroke-width="1.2" />`,
    rect("x", 4, 5, 16, 5),
    rect("x", 4, 14, 16, 5),
  ],
  sameHeight: [
    svg`<path d="M3 4h18M3 20h18" stroke-dasharray="2 2" stroke-width="1.2" />`,
    rect("y", 4, 5, 16, 5),
    rect("y", 4, 14, 16, 5),
  ],
} as const;
export type AlignIcon = keyof typeof ALIGN_BODIES;

const BODIES: Record<
  | ElementIcon
  | "grip"
  | "trash"
  | "undo"
  | "redo"
  | "pencil"
  | "caret"
  | "chevron"
  | "cover"
  | "contain"
  | "move"
  | "document"
  | "fontSize"
  | "palette"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "alignJustify"
  | "bold"
  | "italic"
  | "chain"
  | "chainBroken"
  | "noFill",
  TemplateResult
> = {
  picture: svg`<rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="15.5" cy="9" r="1.8" />
    <path d="M3 17l5-5 4 4 3-3 6 6" />`,
  text: svg`<path d="M5 5h14M12 5v14M9 19h6" />`,
  heading: svg`<path d="M5 4v16M19 4v16M5 12h14" stroke-width="2.6" />`,
  caption: svg`<rect x="4" y="3" width="16" height="10" rx="1.5" /><path d="M5 17h14M7 21h10" />`,
  grip: svg`<g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" />
    <circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" />
    <circle cx="15" cy="18" r="1.6" /></g>`,
  undo: svg`<path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />`,
  redo: svg`<path d="M15 14l5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />`,
  pencil: svg`<path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" />`,
  caret: svg`<path d="M7 10l5 5 5-5" />`,
  chevron: svg`<path d="M10 7l5 5-5 5" />`,
  /* Arrows four ways: where it goes and how big. */
  move: svg`<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />`,
  /* A page with its corner turned. */
  document: svg`<path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h6" />`,
  /* The frame, and the picture filling it, cropped at the sides. */
  cover: svg`<rect x="1.5" y="5" width="21" height="14" rx="1" fill="currentColor" opacity="0.3" stroke="none" />
    <rect x="1.5" y="5" width="21" height="14" rx="1" stroke-dasharray="2 2" stroke-width="1.2" />
    <rect x="5" y="5" width="14" height="14" rx="1.5" />`,
  /* The frame, and the whole picture inside it. */
  contain: svg`<rect x="5" y="9" width="14" height="6" fill="currentColor" opacity="0.3" stroke="none" />
    <rect x="5" y="9" width="14" height="6" stroke-width="1.2" />
    <rect x="5" y="5" width="14" height="14" rx="1.5" />`,
  /* A large T and a small one. */
  fontSize: svg`<path d="M3 6h11M8.5 6v13M14 11h7M17.5 11v8" />`,
  /* A drop of color. */
  palette: svg`<path d="M12 3.5s6 6.4 6 10.6a6 6 0 0 1-12 0c0-4.2 6-10.6 6-10.6z" />`,
  alignLeft: svg`<path d="M4 6h16M4 10h10M4 14h16M4 18h10" />`,
  alignCenter: svg`<path d="M4 6h16M7 10h10M4 14h16M7 18h10" />`,
  alignRight: svg`<path d="M4 6h16M10 10h10M4 14h16M10 18h10" />`,
  alignJustify: svg`<path d="M4 6h16M4 10h16M4 14h16M4 18h16" />`,
  bold: svg`<path d="M7 4.5h5.5a3.75 3.75 0 0 1 0 7.5H7zM7 12h6.5a3.75 3.75 0 0 1 0 7.5H7z" stroke-width="2.4" />`,
  italic: svg`<path d="M10 4.5h8M6 19.5h8M14 4.5l-4 15" />`,
  border: svg`<rect x="3.5" y="3.5" width="17" height="17" rx="1" /><rect x="7" y="7" width="10" height="10" stroke-width="1.2" />`,
  noFill: svg`<rect x="4" y="4" width="16" height="16" rx="1" /><path d="M4 20L20 4" />`,
  chain: svg`<path d="M9 15l6-6M11 6l.46-.54a5 5 0 0 1 7.08 7.08l-.54.46M13 18l-.4.53a5.07 5.07 0 0 1-7.12 0 4.97 4.97 0 0 1 0-7.07l.52-.46" />`,
  chainBroken: svg`<path d="M11 6l.46-.54a5 5 0 0 1 7.08 7.08l-.54.46M13 18l-.4.53a5.07 5.07 0 0 1-7.12 0 4.97 4.97 0 0 1 0-7.07l.52-.46M16 21v-2M3 8h2M8 3v2M21 16h-2" />`,
  trash: svg`<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />`,
};

export const drawIcon = (name: keyof typeof BODIES | AlignIcon): TemplateResult =>
  icon(
    name in ALIGN_BODIES ? ALIGN_BODIES[name as AlignIcon] : BODIES[name as keyof typeof BODIES],
  );
