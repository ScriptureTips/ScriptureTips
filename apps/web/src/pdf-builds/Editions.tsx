"use client";

import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import type { Edition } from "../compilations/api.ts";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { useHydrated } from "../hydrated.ts";

const PRESETS = [
  { id: "152x229", width: 152, height: 229, label: "152 × 229 mm (6 × 9 in)" },
  { id: "140x216", width: 140, height: 216, label: "140 × 216 mm" },
  { id: "127x203", width: 127, height: 203, label: "127 × 203 mm (5 × 8 in)" },
  { id: "a5", width: 148, height: 210, label: "A5 (148 × 210 mm)" },
  { id: "a4", width: 210, height: 297, label: "A4 (210 × 297 mm)" },
] as const;
const BINDINGS = ["perfect", "case", "coil", "saddle"] as const;

/**
 * The compilation's editions (book-designer.md §4, §8): the page size, binding and paper its PDFs
 * are built in. Add one, change one, or delete one with its builds.
 */
export function Editions({
  slug,
  editions,
  onChange,
}: {
  slug: string;
  editions: Edition[];
  onChange: (editions: Edition[]) => void;
}) {
  const t = useTranslations("pdfBuilds");
  const text = useErrorText();
  const hydrated = useHydrated();
  const [editing, setEditing] = useState<Edition | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `/api/compilations/${slug}/editions`;

  const remove = async (e: Edition) => {
    const sure = await confirmDialog({
      title: t("deleteEditionTitle"),
      message: t("deleteEditionMessage", { title: e.title }),
      confirmLabel: t("deleteEdition"),
      cancelLabel: t("cancel"),
      danger: true,
    });
    if (!sure) return;
    setError(null);
    const res = await fetch(`${url}/${e.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setError(res ? await errorCode(res) : "unavailable");
    onChange(editions.filter((x) => x.id !== e.id));
  };

  const save = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const data = new FormData(ev.currentTarget);
    const trim = String(data.get("trim"));
    const preset = PRESETS.find((p) => p.id === trim);
    const body = {
      title: String(data.get("title")).trim(),
      width: preset?.width ?? Number(data.get("width")),
      height: preset?.height ?? Number(data.get("height")),
      binding: String(data.get("binding")),
      caliper: Number(data.get("caliper")),
      color: data.get("color") === "on",
      bleed: data.get("bleed") === "on" ? 3 : 0,
    };
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(editing === "new" || !editing ? url : `${url}/${editing.id}`, {
        method: editing === "new" || !editing ? "POST" : "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) setError(await errorCode(res));
      else {
        const { edition } = (await res.json()) as { edition: Edition };
        onChange(
          editing === "new"
            ? [...editions, edition]
            : editions.map((x) => (x.id === edition.id ? edition : x)),
        );
        setEditing(null);
      }
    } catch {
      setError("unavailable");
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="editions-heading">
      <h3 id="editions-heading">{t("editionsHeading")}</h3>
      <ul className="editions">
        {editions.map((e) => (
          <li key={e.id}>
            <strong>{e.title}</strong>{" "}
            <small>
              {t("editionLine", {
                width: e.width,
                height: e.height,
                binding: t(`bindings.${e.binding}`),
                caliper: e.caliper,
                color: String(e.color),
                bleed: String(e.bleed),
              })}
            </small>{" "}
            <button type="button" className="action-button secondary" onClick={() => setEditing(e)}>
              {t("editEdition")}
            </button>{" "}
            <button type="button" className="action-button danger" onClick={() => remove(e)}>
              {t("deleteEdition")}
            </button>
          </li>
        ))}
      </ul>
      {editing === null ? (
        <button type="button" className="action-button" onClick={() => setEditing("new")}>
          {t("addEdition")}
        </button>
      ) : (
        <EditionForm
          key={editing === "new" ? "new" : editing.id}
          edition={editing === "new" ? null : editing}
          busy={busy || !hydrated}
          error={error ? text(error) : null}
          onSubmit={save}
          onCancel={() => {
            setEditing(null);
            setError(null);
          }}
        />
      )}
      {editing === null && error ? (
        <p role="alert" className="error">
          {text(error)}
        </p>
      ) : null}
    </section>
  );
}

function EditionForm({
  edition,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  edition: Edition | null;
  busy: boolean;
  error: string | null;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("pdfBuilds");
  const [trim, setTrim] = useState(edition ? (edition.preset ?? "custom") : "152x229");
  return (
    <form className="account-form" onSubmit={onSubmit}>
      <label>
        <span>{t("editionTitle")}</span>
        <input name="title" required maxLength={80} defaultValue={edition?.title ?? ""} />
      </label>
      <label>
        <span>{t("trim")}</span>
        <select name="trim" value={trim} onChange={(e) => setTrim(e.target.value)}>
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          <option value="custom">{t("custom")}</option>
        </select>
      </label>
      {trim === "custom" ? (
        <>
          <label>
            <span>{t("width")}</span>
            <input
              name="width"
              type="number"
              required
              min={80}
              max={300}
              step="any"
              defaultValue={edition?.width ?? 152}
            />
          </label>
          <label>
            <span>{t("height")}</span>
            <input
              name="height"
              type="number"
              required
              min={120}
              max={400}
              step="any"
              defaultValue={edition?.height ?? 229}
            />
          </label>
        </>
      ) : null}
      <label>
        <span>{t("binding")}</span>
        <select name="binding" defaultValue={edition?.binding ?? "perfect"}>
          {BINDINGS.map((b) => (
            <option key={b} value={b}>
              {t(`bindings.${b}`)}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>{t("caliper")}</span>
        <input
          name="caliper"
          type="number"
          required
          min={0.02}
          max={0.3}
          step="any"
          defaultValue={edition?.caliper ?? 0.0399}
          aria-describedby="caliper-help"
        />
        <small id="caliper-help">{t("caliperHelp")}</small>
      </label>
      <fieldset className="choices">
        <label className="choice">
          <input type="checkbox" name="color" defaultChecked={edition?.color ?? false} />
          <span>{t("color")}</span>
        </label>
        <label className="choice">
          <input type="checkbox" name="bleed" defaultChecked={(edition?.bleed ?? 0) > 0} />
          <span>
            {t("bleed")} <small>{t("bleedHelp")}</small>
          </span>
        </label>
      </fieldset>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      <div className="actions">
        <button type="button" className="action-button secondary" onClick={onCancel}>
          {t("cancel")}
        </button>
        <button type="submit" disabled={busy}>
          {t("saveEdition")}
        </button>
      </div>
    </form>
  );
}
