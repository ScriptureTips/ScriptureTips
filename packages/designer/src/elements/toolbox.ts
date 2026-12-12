import { html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import {
  type AlignEdge,
  type AlignMode,
  type AlignTo,
  type Axis,
  alignLayers,
  matchSize,
  printArea,
  type Shape,
  type Spread,
  spreadLayers,
} from "../align.ts";
import type { DesignerEngine } from "../engine.ts";
import type { Layer } from "../format.ts";
import { DesignerElement } from "./base.ts";
import { alignSettings, assetInfo, hostOf, type LayerNote, openTabs } from "./host.ts";
import { type AlignIcon, drawIcon, type ElementIcon } from "./icons.ts";
import { historyKey, layerNames } from "./model.ts";
import { fill } from "./strings.ts";
import { tokens, toolboxStyles } from "./styles.ts";
import { tabList } from "./tabs.ts";

type Tab = "elements" | "layers" | "align";

/** A layer being dragged in the list: where it was and is now (front first), and each row's middle. */
interface Drag {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly mids: readonly number[];
}

/** The layers front first, the one being dragged where it's dropped so far. */
function frontFirst(layers: readonly Layer[], drag: Drag | null): Layer[] {
  const order = [...layers].reverse();
  if (!drag) return order;
  const at = order.findIndex((l) => l.id === drag.id);
  if (at < 0) return order;
  const [moving] = order.splice(at, 1);
  if (moving) order.splice(drag.to, 0, moving);
  return order;
}

/**
 * `<st-designer-toolbox>` (designer.md §7): two tabs, with undo and redo as icons at their right (unless the host leaves them out): *Elements*, a tile for
 * each kind of picture or text to add, and *Layers*, the layers front first, each dragged by its
 * handle (or moved with the arrow keys on it) to change the order, and deleted at once by its
 * trash button (Undo puts it back). Below them, the host's notes on the chosen layer (its fields
 * are on the canvas). It fills its container. A host's own sections go in its slots: the
 * `elements` slot, in the *Elements* tab below the tiles (shown only with that tab), and the
 * default slot, below the tabs (shown with either).
 *
 * With the `flyout` attribute only the tabs take room, as a bar: what's under them opens over the
 * page, on tapping a tab (again to close it) or hovering one with a mouse, and closes on tapping
 * elsewhere, Escape, the mouse leaving, or choosing something to add.
 */
export class StDesignerToolbox extends DesignerElement {
  static override styles = [tokens, toolboxStyles];
  static override properties = {
    ...DesignerElement.properties,
    tab: { state: true },
    drag: { state: true },
    status: { state: true },
    flyout: { type: Boolean, reflect: true },
    open: { state: true },
  };

  declare flyout: boolean;
  declare open: boolean;
  /** What last pressed a tab: a mouse's click keeps open what its hover opened. */
  private pressed: string | null = null;
  private closing: ReturnType<typeof setTimeout> | undefined;

  declare tab: Tab;
  declare drag: Drag | null;
  /** What the last move did, for a screen reader. */
  declare status: string;
  /** The layer whose handle takes the focus again after a move by the keyboard. */
  private refocus: string | null = null;

  constructor() {
    super();
    this.tab = "elements";
    this.drag = null;
    this.status = "";
    this.flyout = false;
    this.open = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.tab = (openTabs.get(this.instance) as Tab | undefined) ?? this.tab;
    this.addEventListener("keydown", this.onHistoryKey);
    this.addEventListener("keydown", this.onEscape);
    this.addEventListener("pointerenter", this.onEnter);
    this.addEventListener("pointerleave", this.onLeave);
    document.addEventListener("pointerdown", this.onOutside, true);
  }

  override disconnectedCallback(): void {
    this.removeEventListener("keydown", this.onHistoryKey);
    this.removeEventListener("keydown", this.onEscape);
    this.removeEventListener("pointerenter", this.onEnter);
    this.removeEventListener("pointerleave", this.onLeave);
    document.removeEventListener("pointerdown", this.onOutside, true);
    clearTimeout(this.closing);
    this.endDrag();
    super.disconnectedCallback();
  }

  private readonly onEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.flyout || !this.open) return;
    e.preventDefault();
    e.stopPropagation();
    this.open = false;
    this.renderRoot.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  };

  private readonly onOutside = (e: Event) => {
    if (this.open && !e.composedPath().includes(this)) this.open = false;
  };

  private readonly onEnter = () => clearTimeout(this.closing);

  private readonly onLeave = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || this.drag) return;
    // A moment to come back, over the edge.
    this.closing = setTimeout(() => {
      this.open = false;
    }, 300);
  };

  private show(tab: Tab) {
    this.tab = tab;
    openTabs.set(this.instance, tab);
  }

  /** A mouse over a tab opens it. */
  private readonly onOverTab = (e: PointerEvent) => {
    if (!this.flyout || e.pointerType !== "mouse") return;
    const over = (e.target as Element).closest<HTMLButtonElement>('[role="tab"]');
    if (!over || over.disabled) return;
    this.show(over.id.slice("tab-".length) as Tab);
    this.open = true;
  };

  /** Something to add was chosen: the page is what's looked at next. */
  private readonly onPick = (e: Event) => {
    if (this.flyout && e.composedPath().some((n) => n instanceof HTMLButtonElement))
      this.open = false;
  };

  protected override updated(): void {
    const id = this.refocus;
    if (!id) return;
    this.refocus = null;
    const grip = [...this.renderRoot.querySelectorAll<HTMLElement>(".grip")].find(
      (g) => g.dataset["id"] === id,
    );
    if (grip && this.shadowRoot?.activeElement !== grip) grip.focus();
  }

  private readonly onHistoryKey = (e: KeyboardEvent) => {
    // A field undoes its own typing.
    const target = e.composedPath()[0];
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    const which = historyKey(e);
    if (!which || !this.engine || hostOf(this.instance).history === "host") return;
    e.preventDefault();
    if (which === "undo") this.engine.undo();
    else this.engine.redo();
  };

  override render() {
    const engine = this.engine;
    if (!engine) return nothing;
    const { design, selected, selection, limits, canUndo, canRedo, error } = engine.state;
    const strings = this.strings;
    const host = hostOf(this.instance);
    const names = layerNames(design, strings, (a) => assetInfo(this.instance, a)?.name);
    const full = design.layers.length >= limits.maxLayers;
    const layer = design.layers.find((l) => l.id === selected);
    const presets = host.textPresets ?? [{ label: strings.addText, init: {} }];
    const order = frontFirst(design.layers, this.drag);
    return html`<div class="tools" part="tools">
      <div
        class="tabbar"
        @pointerover=${this.onOverTab}
        @pointerdown=${(e: PointerEvent) => {
          this.pressed = e.pointerType;
        }}
      >
        ${tabList(
          // *Layers* first in the flyout's bar (the owner, 2026-12-11).
          (this.flyout
            ? (["layers", "elements", "align"] as const)
            : (["elements", "layers", "align"] as const)
          ).map((id) => ({
            id,
            label: id === "align" ? strings.alignTab : strings[id],
            disabled: id === "align" && selection.length === 0,
          })),
          this.tab,
          (tab: Tab) => {
            this.open = this.pressed === "mouse" || !this.open || tab !== this.tab;
            this.pressed = null;
            this.show(tab);
            return this.updateComplete;
          },
        )}
        ${
          host.history === "host"
            ? nothing
            : html`<div class="history" part="history">
          <button
            type="button"
            class="icon-button"
            aria-label=${strings.undo}
            title=${strings.undo}
            ?disabled=${!canUndo}
            @click=${() => engine.undo()}
          >
            ${drawIcon("undo")}
          </button>
          <button
            type="button"
            class="icon-button"
            aria-label=${strings.redo}
            title=${strings.redo}
            ?disabled=${!canRedo}
            @click=${() => engine.redo()}
          >
            ${drawIcon("redo")}
          </button>
        </div>`
        }
      </div>
      <div class="body" part="body" ?hidden=${this.flyout && !this.open}>
      <div
        class="panel"
        role="tabpanel"
        id="panel-elements"
        @click=${this.onPick}
        aria-labelledby="tab-elements"
        part="elements"
        ?hidden=${this.tab !== "elements"}
      >
        <div class="tiles">
          ${
            limits.types.includes("image")
              ? this.tile(strings.addPicture, "picture", full, () => void engine.addImage())
              : nothing
          }
          ${
            limits.types.includes("text")
              ? presets.map((p) =>
                  this.tile(p.label, p.icon ?? "text", full, () => engine.add("text", p.init)),
                )
              : nothing
          }
          ${
            limits.types.includes("border")
              ? this.tile(strings.addBorder, "border", full, () => engine.add("border"))
              : nothing
          }
        </div>
        ${full ? html`<small>${fill(strings.full, { max: limits.maxLayers })}</small>` : nothing}
        <!-- The host's sections for this tab (Bible printing's templates), shown with it. -->
        <slot name="elements"></slot>
      </div>
      <div
        class="panel"
        role="tabpanel"
        id="panel-layers"
        aria-labelledby="tab-layers"
        part="layers"
        ?hidden=${this.tab !== "layers"}
      >
        ${
          design.layers.length === 0
            ? html`<p class="hint">${strings.empty}</p>`
            : html`<p class="hint" id="layers-hint">${strings.layersHint}</p>
                <ol class="list">
                  ${repeat(
                    order,
                    (l) => l.id,
                    (l) => {
                      const name = names[l.id] ?? "";
                      const warned = (host.notes?.(l, design) ?? []).some((n) => n.warning);
                      return html`<li class=${this.drag?.id === l.id ? "row dragging" : "row"}>
                        <button
                          type="button"
                          class="grip"
                          data-id=${l.id}
                          aria-label=${fill(strings.moveLayer, { name })}
                          aria-describedby="layers-hint"
                          title=${fill(strings.moveLayer, { name })}
                          @pointerdown=${(e: PointerEvent) => this.startDrag(e, l.id)}
                          @keydown=${(e: KeyboardEvent) => this.onGripKey(e, l.id)}
                        >
                          ${drawIcon("grip")}
                        </button>
                        <button
                          type="button"
                          class="item"
                          aria-pressed=${selection.includes(l.id) ? "true" : "false"}
                          @click=${(e: MouseEvent) =>
                            e.ctrlKey || e.metaKey ? engine.toggle(l.id) : engine.select(l.id)}
                        >
                          ${name}${warned ? html`<span class="warning"> ⚠</span>` : nothing}
                        </button>
                        <button
                          type="button"
                          class="icon-button trash"
                          aria-label=${fill(strings.removeLayer, { name })}
                          title=${fill(strings.removeLayer, { name })}
                          @click=${() => void engine.remove(l.id)}
                        >
                          ${drawIcon("trash")}
                        </button>
                      </li>`;
                    },
                  )}
                </ol>`
        }
        <p class="visually-hidden" role="status">${this.status}</p>
      </div>
      <div
        class="panel"
        role="tabpanel"
        id="panel-align"
        aria-labelledby="tab-align"
        part="align"
        ?hidden=${this.tab !== "align"}
      >
        ${this.tab === "align" ? this.alignPanel(engine) : nothing}
      </div>
      ${layer ? this.properties(engine, layer, names[layer.id] ?? "") : nothing}
      ${
        error
          ? html`<p role="alert" class="error">
              ${error.code === "host" ? error.message : error.code === "pick-failed" ? strings.pickFailed : strings.invalid}
            </p>`
          : nothing
      }
      <slot></slot>
      </div>
    </div>`;
  }

  /**
   * The *Align* tab (designer.md §7): what the chosen layers line up with and whether they move as
   * one, then buttons that line them up across and down, spread them across and down, and make them
   * the same width or height (keeping their proportions, stretched, or cropped). Nothing
   * chosen, it says so and its buttons wait; with one, it lines up with the page.
   */
  private alignPanel(engine: DesignerEngine): TemplateResult {
    const strings = this.strings;
    const { selection, canvas } = engine.state;
    const settings = alignSettings.get(this.instance) ?? {
      to: "area",
      mode: "group",
      shape: "keep",
    };
    const set = (next: Partial<typeof settings>) => {
      alignSettings.set(this.instance, { ...settings, ...next });
      this.requestUpdate();
    };
    const none = selection.length === 0;
    // One chosen lines up with the page or its area: first or last is kept for when there are more.
    const to: AlignTo =
      selection.length < 2 && (settings.to === "first" || settings.to === "last")
        ? "area"
        : settings.to;
    const layers = selection.flatMap((id) => engine.layer(id) ?? []);
    const commit = (moves: [string, { x: number; y: number; w: number; h: number }][]) =>
      engine.updateAll(moves.map(([id, box]) => [id, { box }]));
    const choice = <T extends string>(
      name: string,
      legend: string,
      options: readonly [T, string, boolean][],
      value: T,
      pick: (v: T) => void,
    ) =>
      html`<fieldset class="segments">
        <legend>${legend}</legend>
        <div class="segment-row">
          ${options.map(
            ([v, label, disabled]) =>
              html`<label class="segment"
                ><input
                  type="radio"
                  name=${name}
                  .checked=${v === value}
                  ?disabled=${disabled}
                  @change=${() => pick(v)}
                /><span>${label}</span></label
              >`,
          )}
        </div>
      </fieldset>`;
    const buttons = (legend: string, items: readonly [AlignIcon, () => void][]) =>
      html`<fieldset class="align-buttons">
        <legend>${legend}</legend>
        <div class="align-row">
          ${items.map(
            ([icon, run]) =>
              html`<button
                type="button"
                class="align-button"
                aria-label=${strings[icon]}
                title=${strings[icon]}
                ?disabled=${none}
                @click=${run}
              >
                ${drawIcon(icon)}
              </button>`,
          )}
        </div>
      </fieldset>`;
    // The print area, inside the host's margins (`printArea`).
    const page = () =>
      printArea(
        (hostOf(this.instance).guides?.() ?? [])
          .filter((g) => g.kind === "margin")
          .map((g) => g.box),
      );
    const line = (axis: Axis, edge: AlignEdge) => () =>
      commit(alignLayers(layers, canvas, axis, edge, to, settings.mode, page()));
    const spread = (axis: Axis, how: Spread) => () =>
      engine.updateAll(
        spreadLayers(layers, canvas, axis, how, to, settings.mode, settings.shape, page()),
      );
    return html`${none ? html`<p class="hint">${strings.alignNone}</p>` : nothing}
      ${choice<AlignTo>(
        "align-to",
        strings.alignTo,
        [
          ["page", strings.alignToPage, none],
          ["area", strings.alignToArea, none],
          ["first", strings.alignToFirst, selection.length < 2],
          ["last", strings.alignToLast, selection.length < 2],
        ],
        to,
        (v) => set({ to: v }),
      )}
      ${choice<AlignMode>(
        "align-mode",
        strings.alignMode,
        [
          ["group", strings.alignGroup, none],
          ["each", strings.alignEach, none],
        ],
        settings.mode,
        (v) => set({ mode: v }),
      )}
      ${buttons(strings.lineUpAcross, [
        ["lineLeft", line("x", "start")],
        ["lineCenterX", line("x", "center")],
        ["lineRight", line("x", "end")],
      ])}
      ${buttons(strings.lineUpDown, [
        ["lineTop", line("y", "start")],
        ["lineCenterY", line("y", "center")],
        ["lineBottom", line("y", "end")],
      ])}
      ${buttons(strings.spreadAcross, [
        ["spreadEvenlyX", spread("x", "evenly")],
        ["spreadBetweenX", spread("x", "between")],
        ["spreadTouchingX", spread("x", "touching")],
      ])}
      ${buttons(strings.spreadDown, [
        ["spreadEvenlyY", spread("y", "evenly")],
        ["spreadBetweenY", spread("y", "between")],
        ["spreadTouchingY", spread("y", "touching")],
      ])}
      ${buttons(strings.sameSize, [
        ["sameWidth", () => engine.updateAll(matchSize(layers, "w", to, settings.shape, page()))],
        ["sameHeight", () => engine.updateAll(matchSize(layers, "h", to, settings.shape, page()))],
      ])}
      ${choice<Shape>(
        "align-shape",
        strings.sameShape,
        [
          ["keep", strings.sameProportions, none],
          ["stretch", strings.sameStretch, none],
          ["crop", strings.sameCrop, none],
        ],
        settings.shape,
        (v) => set({ shape: v }),
      )}`;
  }

  private tile(
    label: string,
    icon: ElementIcon,
    disabled: boolean,
    add: () => void,
  ): TemplateResult {
    return html`<button type="button" class="tile" ?disabled=${disabled} @click=${add}>
      ${drawIcon(icon)}<span>${label}</span>
    </button>`;
  }

  /** Moves a layer to a place in the list (front first), and says where it went. */
  private moveTo(id: string, position: number): void {
    const engine = this.engine;
    if (!engine) return;
    const count = engine.state.design.layers.length;
    const at = Math.min(Math.max(position, 0), count - 1);
    engine.reorder(id, count - 1 - at);
    const names = layerNames(
      engine.state.design,
      this.strings,
      (a) => assetInfo(this.instance, a)?.name,
    );
    this.status = fill(this.strings.moved, { name: names[id] ?? "", position: at + 1, count });
  }

  /** Up and down move it one place, Home and End to the front and the back. */
  private onGripKey(e: KeyboardEvent, id: string): void {
    const engine = this.engine;
    if (!engine) return;
    const order = frontFirst(engine.state.design.layers, null);
    const at = order.findIndex((l) => l.id === id);
    const to =
      e.key === "ArrowUp"
        ? at - 1
        : e.key === "ArrowDown"
          ? at + 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? order.length - 1
              : null;
    if (to === null) return;
    e.preventDefault();
    if (to < 0 || to >= order.length || to === at) return;
    this.refocus = id;
    this.moveTo(id, to);
  }

  private startDrag(e: PointerEvent, id: string): void {
    const engine = this.engine;
    if (!engine || e.button !== 0 || this.drag) return;
    const from = frontFirst(engine.state.design.layers, null).findIndex((l) => l.id === id);
    if (from < 0) return;
    // No text selected, and the page doesn't scroll under a finger.
    e.preventDefault();
    const mids = [...this.renderRoot.querySelectorAll<HTMLElement>(".row")].map((row) => {
      const r = row.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    this.drag = { id, from, to: from, mids };
    // On the window, not captured: the row moves in the list while it's dragged.
    window.addEventListener("pointermove", this.onDragMove);
    window.addEventListener("pointerup", this.onDragEnd);
    window.addEventListener("pointercancel", this.onDragCancel);
    window.addEventListener("keydown", this.onDragKey, true);
  }

  private readonly onDragMove = (e: PointerEvent) => {
    const drag = this.drag;
    if (!drag) return;
    // Its place: after every other row whose middle it has passed.
    const to = drag.mids.filter((mid, k) => k !== drag.from && mid < e.clientY).length;
    if (to !== drag.to) this.drag = { ...drag, to };
  };

  private readonly onDragEnd = () => {
    const drag = this.drag;
    this.endDrag();
    if (drag && drag.to !== drag.from) this.moveTo(drag.id, drag.to);
  };

  private readonly onDragCancel = () => this.endDrag();

  /** Escape puts it back where it was. */
  private readonly onDragKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    this.endDrag();
  };

  private endDrag(): void {
    window.removeEventListener("pointermove", this.onDragMove);
    window.removeEventListener("pointerup", this.onDragEnd);
    window.removeEventListener("pointercancel", this.onDragCancel);
    window.removeEventListener("keydown", this.onDragKey, true);
    if (this.drag) this.drag = null;
  }

  /** The host's notes on a layer (a picture printing at a low resolution), warnings marked. */
  private notes(notes: readonly LayerNote[]): TemplateResult[] {
    return notes.map(
      (n) =>
        html`<p class=${n.warning ? "hint warning" : "hint"} role=${n.warning ? "alert" : "note"}>
          ${n.text}
        </p>`,
    );
  }

  /**
   * A layer's fields are all on the canvas (its button's menu, dragging it, Shift and the wheel, R,
   * typing a text in place): here it has only the host's notes, if any.
   */
  private properties(
    engine: DesignerEngine,
    layer: Layer,
    name: string,
  ): TemplateResult | typeof nothing {
    const notes = hostOf(this.instance).notes?.(layer, engine.state.design) ?? [];
    return notes.length
      ? html`<fieldset part="properties" aria-label=${name}>${this.notes(notes)}</fieldset>`
      : nothing;
  }
}
