import { css } from "lit";

/**
 * The elements' look (designer.md §7). Every color is a custom property with a fallback, as in
 * the search: `--st-accent`, `--st-ink`, `--st-muted`, `--st-rule`, `--st-paper`, `--st-radius`
 * and `--st-font` theme every ScriptureTips widget, `--st-designer-*` this one alone, and
 * ScriptureTips' own apps' `--deep`, `--ink`, `--muted`, `--rule` and `--paper` are followed
 * unless the element is marked `isolated`. The toolbox's fields and buttons look like the web
 * app's forms (its `forms` and `modals` skills). Inner pieces are `part`s.
 */
export const tokens = css`
  :host {
    --_accent: var(--st-designer-accent, var(--st-accent, var(--deep, #0054a5)));
    --_ink: var(--st-designer-ink, var(--st-ink, var(--ink, #1d232a)));
    --_muted: var(--st-designer-muted, var(--st-muted, var(--muted, #5b6672)));
    --_rule: var(--st-designer-rule, var(--st-rule, var(--rule, #dfe3e6)));
    --_paper: var(--st-designer-paper, var(--st-paper, var(--paper, #fff)));
    --_radius: var(--st-designer-radius, var(--st-radius, 0.4rem));
    --_danger: var(--st-designer-danger, #b42318);
    --_field: #9aa5b1;
    color: var(--_ink);
    font: inherit;
    font-family: var(--st-font, inherit);
  }

  :host([isolated]) {
    --_accent: var(--st-designer-accent, var(--st-accent, #0054a5));
    --_ink: var(--st-designer-ink, var(--st-ink, #1d232a));
    --_muted: var(--st-designer-muted, var(--st-muted, #5b6672));
    --_rule: var(--st-designer-rule, var(--st-rule, #dfe3e6));
    --_paper: var(--st-designer-paper, var(--st-paper, #fff));
  }

  [hidden] {
    display: none !important;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
`;

/** A design drawn: layers in a box of the canvas's shape, text sized against its width. */
export const artStyles = css`
  .art {
    position: absolute;
    inset: 0;
    overflow: hidden;
    container-type: inline-size;
  }

  .layer {
    position: absolute;
  }

  .text {
    display: block;
    width: 100%;
    font-family: "st-designer-text", var(--st-designer-text-font, Georgia, serif);
    line-height: 1.2;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    hyphens: none;
  }

  /* Preserved spaces can't stretch: justified text keeps its line breaks only. */
  .text[data-justify] {
    white-space: pre-line;
  }

  .frame {
    position: absolute;
    inset: 0;
    display: block;
    overflow: hidden;
    pointer-events: none;
  }

  .frame img {
    position: absolute;
    max-width: none;
    user-select: none;
  }

  /* A border's SVG, stretched to its box (its view box is the box's own shape). */
  .border-art {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    pointer-events: none;
    user-select: none;
  }

  .frame-note {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    padding: 0.25rem;
    border: 1px dashed var(--_field);
    background: #eef2f7;
    color: var(--_muted);
    font-size: 0.85rem;
    text-align: center;
  }

  .overlay {
    position: absolute;
    transform: translateX(-50%);
    white-space: nowrap;
    padding: 0 0.2em;
    background: #fff;
    color: #000;
    line-height: 1.2;
    font-family: "st-designer-text", var(--st-designer-text-font, Georgia, serif);
    pointer-events: none;
  }
`;

export const canvasStyles = css`
  :host {
    display: flex;
    justify-content: center;
    outline: none;
  }

  /* The canvas: as wide as there's room for, its height within the screen's. */
  .page {
    position: relative;
    width: min(
      calc(100% - 1.5rem),
      var(--st-designer-max-width, 36rem),
      calc(75vh * var(--_ratio))
    );
    background: #fff;
    /* The paper's trimmed edge, clear to see on a white background (the owner, 2026-12-10). */
    box-shadow:
      0 0 0 1px var(--st-designer-edge, #5c6670),
      0 1px 6px rgb(0 30 60 / 0.2);
    /* Room for the corners at the edges. */
    margin: 0.75rem;
  }

  .paper {
    position: absolute;
    inset: 0;
    padding: 0;
    border: 0;
    background: transparent;
  }

  .pick {
    /* A button centers its content: text starts at the top of its box, as printed. */
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    align-items: stretch;
    padding: 0;
    border: 0;
    background: transparent;
    font: inherit;
    color: inherit;
    cursor: move;
    /* A finger scrolls over a layer not chosen. */
    touch-action: manipulation;
    user-select: none;
  }

  /* A finger drags the chosen layer rather than scrolling. */
  .pick[aria-pressed="true"] {
    touch-action: none;
  }

  /* A picture is moved with its frame; with Shift held, it's dragged within its frame. */
  .pick.picture {
    cursor: move;
  }

  .page.shift .pick.picture {
    cursor: grab;
  }

  .page.shift .pick.picture:active {
    cursor: grabbing;
  }

  .pick:hover,
  .pick:focus-visible {
    outline: 2px dashed var(--_accent);
    outline-offset: -2px;
  }

  /* A text being typed in place: the text under it hidden, the box over it drawn as it prints. */
  .pick.typing .text {
    visibility: hidden;
  }

  .text-edit {
    z-index: 1;
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    border: 0;
    outline: 2px solid var(--_accent);
    outline-offset: 0;
    background: rgb(255 255 255 / 0.55);
    font-family: "st-designer-text", var(--st-designer-text-font, Georgia, serif);
    line-height: 1.2;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    overflow: hidden;
    resize: none;
    cursor: text;
  }

  .text-edit[data-justify] {
    white-space: pre-line;
  }

  .guide {
    position: absolute;
    box-sizing: border-box;
    pointer-events: none;
  }

  /* The print area: a solid line, over the grid, so it stands out from it. */
  .guide[data-kind="margin"] {
    border: 1.5px solid rgb(0 84 165 / 0.85);
  }

  /* A host showing the page against its neighbor hides the bleed's line, and clips the grid. */
  .guide[data-kind="bleed"] {
    border: 1px solid var(--st-designer-bleed-line, rgb(180 35 24 / 0.5));
  }

  /* The grid (setGrid): faint dotted lines under the guides, never in the way. */
  .grid {
    position: absolute;
    inset: 0;
    pointer-events: none;
    clip-path: var(--st-designer-grid-clip, none);
  }

  .grid-line {
    position: absolute;
    box-sizing: border-box;
  }

  .grid-line[data-axis="x"] {
    width: 0;
    border-left: 1px dotted rgb(200 30 30 / 0.35);
  }

  .grid-line[data-axis="y"] {
    height: 0;
    border-top: 1px dotted rgb(200 30 30 / 0.35);
  }

  .guide[data-kind="fold"] {
    background: rgb(0 84 165 / 0.08);
    border-inline: 1px dashed rgb(0 84 165 / 0.45);
  }

  /*
   * The chosen layer's button (a picture's, a text's pencil), just inside its top right corner
   * (placed by the canvas): opens its menu, and dragged moves a picture within its frame.
   */
  .open-layer {
    position: absolute;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2.75rem;
    height: 2.75rem;
    padding: 0;
    transform: translate(-50%, -50%);
    color: var(--_accent);
    background: rgb(255 255 255 / 0.95);
    border: 1px solid var(--_rule);
    border-radius: 50%;
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.25);
    cursor: pointer;
    touch-action: none;
  }

  .open-layer[hidden] {
    display: none;
  }

  .open-layer:hover {
    background: #eef2f5;
  }

  .open-layer:focus-visible {
    outline: 2px solid var(--_accent);
    outline-offset: 2px;
  }

  .open-layer .icon {
    width: 1.5rem;
    height: 1.5rem;
  }

  /*
   * What the layer's button opens: a menu, or a bar, under the button, as a flyout menu (moved by
   * the canvas where the window hasn't room).
   */
  .popup {
    position: absolute;
    z-index: 3;
    box-sizing: border-box;
    background: #fff;
    border: 1px solid var(--_rule);
    border-radius: var(--_radius);
    box-shadow: 0 4px 14px rgb(0 0 0 / 0.22);
    color: var(--_ink);
    font-size: 0.9rem;
    /* Never wider than the window: a bar wraps on a phone (the owner, 2026-12-12). */
    max-width: calc(100vw - 8px);
  }

  .popup .icon {
    width: 1.25rem;
    height: 1.25rem;
    flex: none;
  }

  .layer-menu,
  .submenu,
  .pages {
    display: flex;
    flex-direction: column;
    padding: 0.25rem;
  }

  .layer-menu {
    min-width: 12rem;
  }

  .layer-menu button,
  .submenu button,
  .pages button {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.45rem 0.6rem;
    font: inherit;
    text-align: left;
    white-space: nowrap;
    color: var(--_ink);
    background: transparent;
    border: 0;
    border-radius: var(--_radius);
    cursor: pointer;
  }

  .layer-menu button:hover,
  .layer-menu button:focus-visible,
  .layer-menu button[aria-expanded="true"],
  .submenu button:hover,
  .submenu button:focus-visible,
  .pages button:hover,
  .pages button:focus-visible {
    background: #eef2f5;
    outline: none;
  }

  .layer-menu .icon,
  .submenu .icon {
    color: var(--_accent);
  }

  .layer-menu .has-sub span {
    flex: 1;
  }

  .layer-menu .has-sub .icon:last-child {
    color: var(--_muted);
  }

  .sub {
    position: relative;
    display: flex;
    flex-direction: column;
  }

  /* Cover or contain, beside *Fit*: the one in use marked. */
  .submenu {
    top: 0;
    left: 100%;
    margin-left: 0.25rem;
    min-width: 9rem;
  }

  .submenu[data-place="left"] {
    left: auto;
    right: 100%;
    margin-left: 0;
    margin-right: 0.25rem;
  }

  /* No room beside the menu: the choices go inside it, under *Fit*. */
  .submenu[data-place="under"] {
    position: static;
    margin: 0;
    padding: 0 0 0 1.5rem;
    border: 0;
    box-shadow: none;
  }

  .submenu [aria-checked="true"],
  .pages [aria-checked="true"] {
    color: var(--_accent);
    font-weight: 600;
  }

  /*
   * A bar over the button: a word over each field (the place and size, the unit after them; a
   * text's size), and buttons for a text's alignment, bold and italic.
   */
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.4rem;
    padding: 0.35rem 0.5rem;
    color: var(--_muted);
    font-size: 0.8rem;
    white-space: nowrap;
  }

  .bar label {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .bar input {
    width: 4.75rem;
    padding: 0.25rem 0.35rem;
    font: inherit;
    font-size: 0.9rem;
    color: var(--_ink);
    background: #fff;
    border: 1px solid var(--_field);
    border-radius: var(--_radius);
    box-sizing: border-box;
  }

  .bar .unit {
    padding-bottom: 0.35rem;
  }

  /* The border style bar: a swatch of each style, five to a row, then the thickness. */
  .border-bar .swatches {
    display: grid;
    grid-template-columns: repeat(5, auto);
    gap: 0.2rem;
  }

  .swatch {
    display: inline-flex;
    padding: 0.15rem;
    background: #fff;
    border: 1px solid var(--_field);
    border-radius: var(--_radius);
    cursor: pointer;
  }

  .swatch img {
    display: block;
    width: 2.75rem;
    height: 2rem;
  }

  .swatch:hover {
    background: #eef2f5;
  }

  .swatch:focus-visible {
    outline: 2px solid var(--_accent);
    outline-offset: 1px;
  }

  .swatch[aria-pressed="true"] {
    background: #e3edf7;
    border-color: var(--_accent);
    box-shadow: 0 0 0 1px var(--_accent);
  }

  /* The place and size panel: position above size, a row each. */
  .bar.place {
    flex-direction: column;
    align-items: stretch;
  }

  .bar.place .row {
    display: flex;
    align-items: flex-end;
    gap: 0.4rem;
  }

  /* The chain between width and height, and room the same size between left and top, so the
     columns line up. */
  .bar.place .chain,
  .bar.place .chain-space {
    flex: none;
    width: 2rem;
  }

  .toggles {
    display: flex;
    gap: 0.15rem;
  }

  .toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
    padding: 0;
    color: var(--_ink);
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--_radius);
    cursor: pointer;
  }

  .toggle:hover {
    background: #eef2f5;
  }

  .toggle:focus-visible {
    outline: 2px solid var(--_accent);
    outline-offset: 1px;
  }

  .toggle[aria-pressed="true"] {
    color: var(--_accent);
    background: #e3edf7;
    border-color: var(--_accent);
  }

  /* The document bar: its name (opening its pages) and the pencil. */
  .document {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    max-width: 24rem;
    padding: 0.25rem 0.4rem;
  }

  .document .name {
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
    min-width: 0;
    padding: 0.15rem 0.3rem;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .document .name span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .document > button {
    font: inherit;
    color: var(--_ink);
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--_radius);
    cursor: pointer;
  }

  .document > button:hover,
  .document > button[aria-expanded="true"] {
    border-color: var(--_rule);
    background: #eef2f5;
  }

  .document .pencil {
    display: inline-flex;
    padding: 0.2rem;
    color: var(--_accent);
  }

  /* Every page of the document, under the name: scrolls past the room the picture has (or 30rem). */
  .pages {
    position: absolute;
    top: 100%;
    left: 0;
    min-width: 8rem;
    margin-top: 0.25rem;
    overflow-y: auto;
    background: #fff;
    border: 1px solid var(--_rule);
    border-radius: var(--_radius);
    box-shadow: 0 4px 14px rgb(0 0 0 / 0.22);
  }

  /* Over the layer, the list of pages opens upward: away from it. */
  .popup[data-side="above"] .pages {
    top: auto;
    bottom: 100%;
    margin-top: 0;
    margin-bottom: 0.25rem;
  }

    /* The chosen layer's outline and corners, turned with it. */
  .chosen {
    position: absolute;
    pointer-events: none;
  }

  /*
   * The chosen layer's outline takes the presses inside it, over any layer in front of it: a
   * layer chosen in the list is dragged where it's covered. Not while its text is typed in.
   */
  .selection {
    position: absolute;
    inset: 0;
    border: 2px solid var(--_accent);
    pointer-events: auto;
    cursor: move;
    touch-action: none;
  }

  .selection.picture {
    cursor: move;
  }

  .page.shift .selection.picture {
    cursor: grab;
  }

  .page.shift .selection.picture:active {
    cursor: grabbing;
  }

  .selection.typing {
    pointer-events: none;
  }

  /* A corner to resize by: a finger's width to press, a small square to see. */
  .handle {
    position: absolute;
    z-index: 1;
    pointer-events: auto;
    width: 2rem;
    height: 2rem;
    transform: translate(-50%, -50%);
    touch-action: none;
  }

  .handle::after {
    content: "";
    position: absolute;
    inset: 0.6rem;
    border: 2px solid var(--_accent);
    background: #fff;
  }

  .handle[data-corner="nw"],
  .handle[data-corner="se"] {
    cursor: nwse-resize;
  }

  .handle[data-corner="ne"],
  .handle[data-corner="sw"] {
    cursor: nesw-resize;
  }
`;

export const viewStyles = css`
  :host {
    display: block;
    position: relative;
    width: 100%;
    height: 100%;
  }
`;

/** The toolbox: the web app's form look (labels above full-width fields, its buttons). */
export const toolboxStyles = css`
  :host {
    display: block;
  }

  /* A bar of tabs, what's under them opening over what follows. */
  :host([flyout]) {
    position: relative;
    z-index: 20;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
  }

  .body[hidden] {
    display: none;
  }

  :host([flyout]) .tabs [role="tab"] {
    white-space: nowrap;
  }

  /* A phone: narrower tabs, leaving room for the host's buttons beside them. */
  @media (max-width: 48rem) {
    :host([flyout]) .tabs [role="tab"] {
      padding-inline: clamp(0.3rem, 2vw, 1rem);
    }
  }

  @media (max-width: 23rem) {
    :host([flyout]) .tabs [role="tab"] {
      font-size: 0.85rem;
    }
  }

  /* The bar's rule is the host page's, across its whole width. */
  :host([flyout]) .tabbar {
    border-bottom: 0;
  }

  :host([flyout]) .body {
    position: absolute;
    top: 100%;
    left: 0;
    box-sizing: border-box;
    /* A fixed width, and no scrollbar: the panels' content is laid out to fit it. */
    width: min(27.5rem, 100%);
    padding: 0.75rem;
    background: #fff;
    border: 1px solid var(--_field);
    border-radius: 0 0 var(--_radius) var(--_radius);
    box-shadow: 0 8px 24px rgb(0 0 0 / 18%);
  }

  .tools {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
  }

  fieldset {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    padding: 0;
    margin-bottom: 0.5rem;
    font-size: 0.9rem;
    color: var(--_muted);
  }

  legend.name {
    color: var(--_ink);
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.9rem;
    color: var(--_muted);
  }

  input,
  select,
  textarea {
    font: inherit;
    font-size: 1rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--_field);
    border-radius: var(--_radius);
    color: var(--_ink);
    background: #fff;
    min-width: 0;
    box-sizing: border-box;
  }

  textarea {
    resize: vertical;
  }

  input[type="range"] {
    padding: 0;
    border: 0;
    background: transparent;
    accent-color: var(--_accent);
  }

  .choice {
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    color: var(--_ink);
    font-size: 1rem;
  }

  .choice input {
    accent-color: var(--_accent);
  }

  small,
  .hint {
    font-size: 0.85rem;
    color: var(--_muted);
  }

  .hint {
    margin: 0;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.5rem;
  }

  button {
    font: inherit;
    font-size: 0.95rem;
    padding: 0.35rem 0.9rem;
    border-radius: 0.3rem;
    cursor: pointer;
    color: var(--_accent);
    background: transparent;
    border: 1px solid #c9d0d6;
  }

  button:hover:not(:disabled) {
    background: #eef2f5;
  }

  button:disabled {
    opacity: 0.6;
    cursor: default;
  }

  button.danger {
    color: #fff;
    background: var(--_danger);
    border-color: var(--_danger);
  }

  button.danger:hover:not(:disabled) {
    background: #8f1c13;
  }

  /* The tabs, and undo and redo at their far right, on one rule. */
  .tabbar {
    display: flex;
    align-items: flex-end;
    border-bottom: 1px solid var(--_rule);
  }

  .tabs {
    display: flex;
  }

  .tabbar .history {
    display: flex;
    gap: 0.15rem;
    margin-left: auto;
    padding-bottom: 0.2rem;
  }

  .history .icon-button {
    padding: 0.25rem;
    color: var(--_accent);
  }

  .history .icon-button:hover:not(:disabled) {
    color: var(--_accent);
  }

  .tabs [role="tab"] {
    margin-bottom: -1px;
    padding: 0.45rem 1rem;
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    color: var(--_muted);
  }

  .tabs [role="tab"][aria-selected="true"] {
    color: var(--_accent);
    border-bottom-color: var(--_accent);
    font-weight: 600;
  }

  .panel {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  /* The *Align* tab: a row of choices that look like buttons, then rows of icon buttons. */
  .segments,
  .align-buttons {
    gap: 0;
  }

  .segment-row {
    display: flex;
    flex-wrap: wrap;
  }

  .segment {
    position: relative;
    display: inline-flex;
    flex-direction: row;
  }

  .segment input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }

  .segment span {
    padding: 0.35rem 0.75rem;
    border: 1px solid #c9d0d6;
    margin-left: -1px;
    background: #fff;
    color: var(--_accent);
    font-size: 0.9rem;
  }

  .segment:first-child span {
    margin-left: 0;
    border-radius: 0.3rem 0 0 0.3rem;
  }

  .segment:last-child span {
    border-radius: 0 0.3rem 0.3rem 0;
  }

  .segment input:checked + span {
    position: relative;
    background: #e3edf7;
    border-color: var(--_accent);
    font-weight: 600;
  }

  .segment input:focus-visible + span {
    outline: 2px solid var(--_accent);
    outline-offset: 1px;
  }

  .segment input:disabled + span {
    opacity: 0.5;
  }

  .segment input:disabled {
    cursor: default;
  }

  .align-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .align-button {
    display: inline-flex;
    padding: 0.35rem;
    color: var(--_accent);
    background: #fff;
  }

  .align-button .icon {
    width: 1.5rem;
    height: 1.5rem;
  }

  /* The elements to add: square tiles, an icon over the name. */
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(5rem, 1fr));
    gap: 0.5rem;
  }

  .tile {
    aspect-ratio: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    padding: 0.4rem;
    color: var(--_ink);
    background: #fff;
    border: 1px solid var(--_rule);
    border-radius: var(--_radius);
    font-size: 0.85rem;
    text-align: center;
    overflow-wrap: anywhere;
  }

  .tile .icon {
    width: 1.9rem;
    height: 1.9rem;
    color: var(--_accent);
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* A layer: its handle, its name (choosing it), and its trash button. */
  .row {
    display: flex;
    align-items: stretch;
    gap: 0.2rem;
  }

  .row .item {
    flex: 1;
    min-width: 0;
  }

  .row.dragging .item {
    border-color: var(--_accent);
    box-shadow: 0 3px 10px rgb(0 0 0 / 0.18);
  }

  .grip,
  .icon-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 0.15rem;
    border-color: transparent;
    color: var(--_muted);
  }

  .grip {
    cursor: grab;
    touch-action: none;
  }

  .row.dragging .grip {
    cursor: grabbing;
  }

  .icon-button:hover:not(:disabled) {
    color: var(--_danger);
  }

  .grip .icon,
  .icon-button .icon {
    width: 1.25rem;
    height: 1.25rem;
  }

  .item {
    padding: 0.35rem 0.6rem;
    border: 1px solid var(--_rule);
    border-radius: 6px;
    background: #fff;
    color: var(--_ink);
    font-size: 0.9rem;
    text-align: left;
    overflow-wrap: anywhere;
  }

  .item[aria-pressed="true"] {
    border-color: var(--_accent);
    box-shadow: inset 0 0 0 1px var(--_accent);
  }

  .warning {
    color: #8a4b00;
  }

  .error {
    margin: 0;
    color: var(--_danger);
  }

  .asset {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    overflow-wrap: anywhere;
  }

  .asset img {
    width: 3rem;
    height: 3rem;
    object-fit: contain;
    border: 1px solid var(--_rule);
    background: #fff;
  }

  .boxes {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 0.5rem;
  }

  .boxes input {
    width: 100%;
  }
`;
