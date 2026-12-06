import { html, type TemplateResult } from "lit";

export interface TabItem<T extends string> {
  readonly id: T;
  readonly label: string;
}

/**
 * A tab list (the toolbox's and the picture modal's): each tab a button controlling the panel
 * `panel-{id}`, the chosen one the only stop on Tab. Left and right (Home, End) move between them,
 * the focus following once `choose` has drawn the new one (it answers when that's done).
 */
export function tabList<T extends string>(
  tabs: readonly TabItem<T>[],
  current: T,
  choose: (id: T) => Promise<unknown> | undefined,
): TemplateResult {
  const onKey = (e: KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.id === current);
    const last = tabs.length - 1;
    const to =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? last
          : e.key === "ArrowLeft"
            ? (at + last) % tabs.length
            : e.key === "ArrowRight"
              ? (at + 1) % tabs.length
              : null;
    const tab = to === null ? undefined : tabs[to];
    if (!tab) return;
    e.preventDefault();
    const list = e.currentTarget as HTMLElement;
    void Promise.resolve(choose(tab.id)).then(() =>
      list.querySelector<HTMLElement>(`#tab-${tab.id}`)?.focus(),
    );
  };
  return html`<div class="tabs" role="tablist" part="tabs" @keydown=${onKey}>
    ${tabs.map(
      (t) =>
        html`<button
          type="button"
          role="tab"
          id=${`tab-${t.id}`}
          aria-selected=${t.id === current ? "true" : "false"}
          aria-controls=${`panel-${t.id}`}
          tabindex=${t.id === current ? "0" : "-1"}
          @click=${() => choose(t.id)}
        >
          ${t.label}
        </button>`,
    )}
  </div>`;
}
