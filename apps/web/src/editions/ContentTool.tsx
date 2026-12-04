"use client";

import { parseOsisRef } from "@scripturetips/passage";
import { formatPassage } from "@scripturetips/reference";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import type { ContentChoice, ImportChoices, ReleaseContentView } from "./api.ts";
import { type BookChoice, leftOut, tickOf } from "./buildEditor.ts";

/** The *Content* tool's own tools. */
export type ContentPanel = "books" | "annotations" | "notes";

/** What an import adds, to leave out of the settings shown (`withLeftOut`). */
export type Imported = Pick<ContentChoice, "notes" | "annotations">;

const label = (start: string, end: string) => {
  try {
    return formatPassage(
      { start: parseOsisRef(start), end: parseOsisRef(end) },
      { style: "short" },
    );
  } catch {
    return start;
  }
};

/**
 * The build editor's *Content* tool (book-designer.md §8): what of the release is printed, ticked
 * under each heading (the Old Testament, the New Testament and the Additional writings; each
 * collection; each translation's notes), each heading ticking or unticking all of its own. The
 * ticks are settings: they show after *Regenerate preview*. A draft can import a collection, or
 * another translation's notes.
 */
export function ContentTool({
  panel,
  api,
  sections,
  view,
  value,
  onChange,
  onImported,
  disabled,
  draft,
}: {
  panel: ContentPanel;
  /** The release's API path. */
  api: string;
  sections: BookChoice[];
  view: ReleaseContentView | null;
  value: ContentChoice;
  onChange: (next: ContentChoice) => void;
  /** After an import: the release's content now, and what the import added. */
  onImported: (view: ReleaseContentView, added: Imported) => void;
  disabled: boolean;
  /** Its content can be imported into. */
  draft: boolean;
}) {
  const t = useTranslations("printing");
  const names = new Map(sections.flatMap((s) => s.books.map((b) => [b.osis, b.name] as const)));
  const bookName = (osis: string) => names.get(osis) ?? osis;
  if (!view) return <p className="muted">{t("loadingContent")}</p>;
  if (panel === "books") {
    const held = new Set(view.books.map((b) => b.osis));
    return (
      <div className="content-tool">
        <small>{t("content.help")}</small>
        {sections
          .map((s) => ({ ...s, books: s.books.filter((b) => held.has(b.osis)) }))
          .filter((s) => s.books.length > 0)
          .map((s) => (
            <Group
              key={s.id}
              name={s.label}
              ids={s.books.map((b) => b.osis)}
              out={value.books}
              disabled={disabled}
              onTick={(ids, out) => onChange({ ...value, books: leftOut(value.books, ids, out) })}
              item={(osis) => bookName(osis)}
              toc
            />
          ))}
      </div>
    );
  }
  if (panel === "notes")
    return (
      <div className="content-tool">
        <small>{t("content.help")}</small>
        {view.notes.length === 0 ? <p className="muted">{t("content.noNotes")}</p> : null}
        {view.notes.map((n) => (
          <Group
            key={n.id}
            name={n.id === "own" ? t("content.own") : `${n.abbreviation} · ${n.name}`}
            ids={n.books}
            out={value.notes?.[n.id]}
            disabled={disabled}
            onTick={(ids, out) =>
              onChange({
                ...value,
                notes: { ...value.notes, [n.id]: leftOut(value.notes?.[n.id], ids, out) },
              })
            }
            item={(osis) => bookName(osis)}
            toc
          />
        ))}
        {draft ? (
          <Import
            api={api}
            kind="notes"
            disabled={disabled}
            onImported={(next) => {
              const added = next.notes.find((n) => !view.notes.some((m) => m.id === n.id));
              onImported(next, added ? { notes: { [added.id]: added.books } } : {});
            }}
          />
        ) : null}
      </div>
    );
  return (
    <div className="content-tool">
      <small>{t("content.annotationsLater")}</small>
      {view.collections.length === 0 ? <p className="muted">{t("content.noAnnotations")}</p> : null}
      {view.collections.map((c) => {
        const items = new Map(c.items.map((i) => [i.id, i]));
        return (
          <Group
            key={c.key}
            name={c.title}
            ids={c.items.map((i) => i.id)}
            out={value.annotations?.[c.key]}
            disabled={disabled}
            onTick={(ids, out) =>
              onChange({
                ...value,
                annotations: {
                  ...value.annotations,
                  [c.key]: leftOut(value.annotations?.[c.key], ids, out),
                },
              })
            }
            item={(id) => {
              const i = items.get(id);
              if (!i) return id;
              const text =
                i.kind === "link" && i.target
                  ? (i.text ?? t("content.link", { target: label(i.target.start, i.target.end) }))
                  : i.text;
              return (
                <>
                  <strong>{label(i.source.start, i.source.end)}</strong> {text}
                </>
              );
            }}
          />
        );
      })}
      {draft ? (
        <Import
          api={api}
          kind="collections"
          disabled={disabled}
          onImported={(next) => {
            const added = next.collections.find(
              (c) => !view.collections.some((d) => d.key === c.key),
            );
            onImported(
              next,
              added && added.items.length > 0
                ? { annotations: { [added.key]: added.items.map((i) => i.id) } }
                : {},
            );
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * A heading with its items, folded until opened: a tick for all of them beside its name, and one
 * for each (books as a table of contents: the name, a dotted leader, and the tick at the right).
 */
function Group({
  name,
  ids,
  out,
  disabled,
  onTick,
  item,
  toc = false,
}: {
  name: string;
  ids: readonly string[];
  out: readonly string[] | undefined;
  disabled: boolean;
  /** `ids` left out (`out`) or put back. */
  onTick: (ids: readonly string[], out: boolean) => void;
  item: (id: string) => ReactNode;
  /** Its items are books, laid out as a table of contents. */
  toc?: boolean;
}) {
  const t = useTranslations("printing");
  const [open, setOpen] = useState(false);
  const state = tickOf(ids, out);
  return (
    <div className="content-group">
      <div className="content-group-head">
        <Tick
          checked={state !== "none"}
          mixed={state === "some"}
          label={t("content.all", { name })}
          disabled={disabled || ids.length === 0}
          onChange={(on) => onTick(ids, !on)}
        />
        <button
          type="button"
          className="content-group-name"
          aria-expanded={open}
          aria-label={t("content.open", { name })}
          onClick={() => setOpen((o) => !o)}
        >
          <span>{name}</span>
          <span className="content-group-count">
            {t("content.items", {
              count: ids.length - ids.filter((id) => out?.includes(id)).length,
            })}
            {" / "}
            {ids.length}
          </span>
          <span className="content-group-fold" aria-hidden="true">
            {open ? "▾" : "▸"}
          </span>
        </button>
      </div>
      {open ? (
        <ul className="content-items">
          {ids.map((id) => (
            <li key={id}>
              <Tick
                checked={!out?.includes(id)}
                disabled={disabled}
                onChange={(on) => onTick([id], !on)}
                toc={toc}
              >
                <span className="content-item">{item(id)}</span>
              </Tick>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * A round check, ticked, unticked or (`mixed`) some of a heading's items ticked: before its text,
 * or (`toc`) after it, at the right, a dotted leader between them.
 */
function Tick({
  checked,
  mixed = false,
  label,
  disabled,
  onChange,
  toc = false,
  children,
}: {
  checked: boolean;
  mixed?: boolean;
  /** Its name, when it has no text of its own (`children`). */
  label?: string;
  disabled: boolean;
  onChange: (on: boolean) => void;
  toc?: boolean;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <label className={toc ? "content-tick content-toc" : "content-tick"}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked && !mixed}
        aria-label={children ? undefined : label}
        disabled={disabled}
        onChange={(e) => onChange(mixed ? true : e.currentTarget.checked)}
      />
      <span className="content-tick-icon" aria-hidden="true">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
        >
          {mixed ? <path d="M6 12h12" /> : <path d="M5 12.5l4.5 4.5L19 7.5" />}
        </svg>
      </span>
      {/* Shown after the text and before the check, which `.content-toc` moves to the right. */}
      {toc ? <span className="content-leader" aria-hidden="true" /> : null}
      {children}
    </label>
  );
}

/** Importing one of the user's collections, or another translation's notes, into a draft. */
function Import({
  api,
  kind,
  disabled,
  onImported,
}: {
  api: string;
  kind: "collections" | "notes";
  disabled: boolean;
  onImported: (view: ReleaseContentView) => void;
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const [choices, setChoices] = useState<ImportChoices | null>(null);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!opened) return;
    let gone = false;
    fetch(`${api}/content/imports`)
      .then(async (res) => (res.ok ? ((await res.json()) as ImportChoices) : null))
      .catch(() => null)
      .then((c) => {
        if (!gone) setChoices(c);
      });
    return () => {
      gone = true;
    };
  }, [api, opened]);
  const options =
    kind === "collections"
      ? (choices?.collections ?? []).map((c) => ({
          id: c.id,
          name: `${c.title} (${t("content.items", { count: c.items })})`,
          allowed: true,
        }))
      : (choices?.translations ?? []).map((c) => ({
          id: c.id,
          name: c.allowed
            ? `${c.abbreviation} · ${c.name}`
            : t("content.notAllowed", { name: `${c.abbreviation} · ${c.name}` }),
          allowed: c.allowed,
        }));
  const run = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    const res = await fetch(
      `${api}/content/${kind === "collections" ? "collections" : "translator-notes"}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          kind === "collections" ? { collection: chosen } : { translation: chosen },
        ),
      },
    ).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError(res ? await errorCode(res) : "unavailable");
    setChosen("");
    setChoices(null);
    setOpened(false);
    onImported((await res.json()) as ReleaseContentView);
  };
  const heading = kind === "collections" ? t("content.importCollection") : t("content.importNotes");
  if (!opened)
    return (
      <div className="content-import">
        <button
          type="button"
          className="action-button secondary"
          disabled={disabled}
          onClick={() => setOpened(true)}
        >
          {heading}
        </button>
      </div>
    );
  return (
    <div className="content-import">
      <label>
        <span>{heading}</span>
        <select
          value={chosen}
          disabled={disabled || busy || !choices}
          onChange={(e) => setChosen(e.currentTarget.value)}
        >
          <option value="">
            {kind === "collections" ? t("content.collection") : t("content.translation")}
          </option>
          {options.map((o) => (
            <option key={o.id} value={o.id} disabled={!o.allowed}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      {error ? (
        <p role="alert" className="error">
          {text(error)}
        </p>
      ) : null}
      <div className="actions">
        <button
          type="button"
          className="action-button secondary"
          disabled={busy}
          onClick={() => {
            setOpened(false);
            setError(null);
          }}
        >
          {t("cancel")}
        </button>
        <button
          type="button"
          className="action-button"
          disabled={disabled || busy || !chosen}
          onClick={run}
        >
          {busy ? t("content.importing") : t("content.import")}
        </button>
      </div>
    </div>
  );
}
