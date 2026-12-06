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
    box-shadow:
      0 0 0 1px var(--_rule),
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
    /* A finger drags the layer rather than scrolling. */
    touch-action: none;
    user-select: none;
  }

  .pick:hover,
  .pick:focus-visible {
    outline: 2px dashed var(--_accent);
    outline-offset: -2px;
  }

  .guide {
    position: absolute;
    box-sizing: border-box;
    pointer-events: none;
  }

  .guide[data-kind="margin"] {
    border: 1px dashed rgb(0 84 165 / 0.45);
  }

  .guide[data-kind="bleed"] {
    border: 1px solid rgb(180 35 24 / 0.5);
  }

  .guide[data-kind="fold"] {
    background: rgb(0 84 165 / 0.08);
    border-inline: 1px dashed rgb(0 84 165 / 0.45);
  }

  /* The chosen layer's outline and corners, turned with it. */
  .chosen {
    position: absolute;
    pointer-events: none;
  }

  .selection {
    position: absolute;
    inset: 0;
    border: 2px solid var(--_accent);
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

  input[type="color"] {
    width: 100%;
    height: 2.5rem;
    padding: 0.2rem;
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

  .history {
    justify-content: flex-start;
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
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
