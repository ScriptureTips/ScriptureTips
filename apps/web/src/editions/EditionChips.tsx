"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useErrorText } from "../compilations/errors.ts";
import { DropMenu } from "../ui/DropMenu.tsx";
import { useSave } from "./useSave.ts";

/** A collection, or a translation's translator's notes, that an edition has or could have. */
export interface SelectionItem {
  kind: "collection" | "notes";
  /** The collection's ID, or the translation's catalog ID. */
  id: string;
  label: string;
  /** Said beside it in the menu. */
  detail: string;
  selected: boolean;
  /** Its license lets it be added. */
  allowed: boolean;
}

const keyOf = (i: SelectionItem) => `${i.kind}:${i.id}`;

/**
 * The edition's selection as labels, each with a × that removes it, and after them a + dropping a
 * menu of what can be added. Each change is saved at once.
 */
export function EditionChips({
  slug,
  id,
  items,
  hasCollections,
}: {
  slug: string;
  id: string;
  /** In the order they're shown. */
  items: SelectionItem[];
  hasCollections: boolean;
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const { save, error, ready, busy } = useSave();
  const toggle = useRef<HTMLButtonElement>(null);
  // What's been changed since the page was read; the rest is as the server has it.
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const has = (i: SelectionItem) => changed[keyOf(i)] ?? i.selected;

  const choose = async (item: SelectionItem, on: boolean) => {
    const key = keyOf(item);
    const next = { ...changed, [key]: on };
    setChanged(next);
    const edition = `/api/compilations/${slug}/editions/${id}`;
    const saved =
      item.kind === "collection"
        ? await save(`${edition}/collections`, {
            collections: items
              .filter((i) => i.kind === "collection" && (next[keyOf(i)] ?? i.selected))
              .map((i) => i.id),
          })
        : await save(`${edition}/translator-notes/${item.id}`, { included: on });
    if (!saved) setChanged((was) => ({ ...was, [key]: !on }));
  };

  return (
    <section className="edition-selection" aria-label={t("selection")} aria-busy={busy}>
      <ul>
        {items.filter(has).map((i) => (
          <li key={keyOf(i)} className="edition-chip">
            <span>{i.label}</span>
            <button
              type="button"
              aria-label={t("removeItem", { name: i.label })}
              disabled={!ready}
              onClick={() => {
                // The label goes, so the focus moves to the +.
                toggle.current?.focus();
                void choose(i, false);
              }}
            >
              ×
            </button>
          </li>
        ))}
        <li>
          <DropMenu
            label={t("addItem")}
            toggle={toggle}
            className="edition-add"
            toggleClassName="edition-add-toggle"
            icon={<span aria-hidden="true">+</span>}
            items={items
              .filter((i) => !has(i))
              .map((i) => ({
                key: keyOf(i),
                label: i.label,
                detail: i.detail,
                disabled: !ready || !i.allowed,
                onChoose: () => void choose(i, true),
              }))}
            footer={
              hasCollections ? null : (
                <a className="edition-add-note" href="/annotations">
                  {t("noCollections")}
                </a>
              )
            }
          />
        </li>
      </ul>
      {error ? (
        <p role="alert" className="error">
          {text(error)}
        </p>
      ) : null}
    </section>
  );
}
