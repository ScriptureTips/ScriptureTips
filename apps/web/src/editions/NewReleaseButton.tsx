"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { useHydrated } from "../hydrated.ts";
import { HelpTip } from "../ui/HelpTip.tsx";
import type { LayoutOptions } from "./api.ts";
import { presetOf } from "./buildEditor.ts";
import { MeasureInput, type MeasureUnit, usePresetLabel } from "./measure.tsx";

/**
 * *New release* (book-designer.md §8): a **+** card, like *Bible printing*'s new edition card,
 * that opens a modal which names it, with a name no other release of the
 * edition has, and chooses its paper size. *Create* copies the edition, saying so while it does,
 * then opens the build editor; a refusal (the name's taken, or a license doesn't allow a text) is
 * said in the modal.
 */
export function NewReleaseButton({
  edition,
  back,
  options,
  unit,
}: {
  edition: string;
  /** *Releases*, under which the build editor is. */
  back: string;
  options: LayoutOptions;
  /** The account's preferred unit, for the paper size. */
  unit: MeasureUnit;
}) {
  const t = useTranslations("printing");
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="edition-card edition-card-new"
        aria-haspopup="dialog"
        aria-label={t("newRelease")}
        title={t("newRelease")}
        disabled={!hydrated}
        onClick={() => setOpen(true)}
      >
        +
      </button>
      {open ? (
        <Modal title={t("newRelease")} closeLabel={t("close")} onClose={() => setOpen(false)}>
          <ReleaseForm
            edition={edition}
            back={back}
            options={options}
            unit={unit}
            cancel={() => setOpen(false)}
          />
        </Modal>
      ) : null}
    </>
  );
}

function ReleaseForm({
  edition,
  back,
  options,
  unit,
  cancel,
}: {
  edition: string;
  back: string;
  options: LayoutOptions;
  unit: MeasureUnit;
  cancel: () => void;
}) {
  const presetLabel = usePresetLabel(unit);
  const t = useTranslations("printing");
  const text = useErrorText();
  const nameId = useId();
  const sizeId = useId();
  const { presets, limits, defaults } = options;
  const [size, setSize] = useState({
    width: String(defaults.format.width),
    height: String(defaults.format.height),
  });
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preset = custom ? "custom" : presetOf(size, presets);
  // Typed in only for a custom size; a common size fills them in.
  const dimension = (name: "width" | "height") => (
    <MeasureInput
      label={t(name, { unit })}
      mm={size[name]}
      unit={unit}
      onMm={(mm) => setSize((s) => ({ ...s, [name]: mm }))}
      min={limits[name]?.min}
      max={limits[name]?.max}
      readOnly={preset !== "custom"}
      required
    />
  );
  return (
    <form
      className="account-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
        setBusy(true);
        setError(null);
        const res = await fetch(`/api/editions/${edition}/releases`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name,
            page: { width: Number(size.width), height: Number(size.height) },
          }),
        }).catch(() => null);
        if (res?.ok) {
          const { release } = (await res.json()) as { release: { id: string } };
          return window.location.assign(`${back}/${release.id}`);
        }
        setError(text(res ? await errorCode(res) : "unavailable"));
        setBusy(false);
      }}
    >
      <div className="field">
        <span className="field-label">
          <label htmlFor={nameId}>{t("releaseName")}</label>
          <HelpTip label={t("releaseNameHelpLabel")}>{t("releaseNameHelp")}</HelpTip>
        </span>
        <input id={nameId} name="name" required maxLength={80} />
      </div>
      <div className="field">
        <span className="field-label">
          <label htmlFor={sizeId}>{t("paperSize")}</label>
          <HelpTip label={t("paperSizeHelpLabel")}>{t("paperSizeHelp")}</HelpTip>
        </span>
        <select
          id={sizeId}
          value={preset}
          onChange={(e) => {
            const p = presets.find((x) => x.id === e.currentTarget.value);
            setCustom(!p);
            if (p) setSize({ width: String(p.width), height: String(p.height) });
          }}
        >
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {presetLabel(p)}
            </option>
          ))}
          <option value="custom">{t("custom")}</option>
        </select>
      </div>
      <div className="field-pair">
        {dimension("width")}
        {dimension("height")}
      </div>
      <p>{t("newReleaseText")}</p>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      {busy ? (
        <div role="status" className="build-wait">
          <span className="spinner" aria-hidden="true" />
          <p>{t("copying")}</p>
        </div>
      ) : null}
      <div className="actions">
        <button type="button" className="action-button secondary" disabled={busy} onClick={cancel}>
          {t("cancel")}
        </button>
        <button type="submit" className="action-button" disabled={busy}>
          {t("create")}
        </button>
      </div>
    </form>
  );
}
