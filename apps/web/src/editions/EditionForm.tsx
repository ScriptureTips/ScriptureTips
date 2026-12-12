"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { useHydrated } from "../hydrated.ts";
import { HelpTip } from "../ui/HelpTip.tsx";
import type { LayoutOptions } from "./api.ts";
import { presetOf } from "./buildEditor.ts";
import { releaseHref } from "./hrefs.ts";
import { MeasureInput, type MeasureUnit, usePresetLabel } from "./measure.tsx";

type PageSize = { width: string; height: string };

/**
 * *New edition* (book-designer.md §8), from a compilation card's *Select*: its name and paper
 * size. *Create* makes the edition with its first release, a copy of the compilation now, saying
 * so while it copies, then opens the build editor; a refusal (a license doesn't allow a text, the
 * size can't hold a book) is said in the modal, and nothing is made.
 */
export function NewEditionForm({
  compilation,
  title,
  options,
  unit,
  cancel,
}: {
  /** The compilation's slug. */
  compilation: string;
  /** Its title. */
  title: string;
  options: LayoutOptions;
  unit: MeasureUnit;
  cancel: () => void;
}) {
  const t = useTranslations("printing");
  const [size, setSize] = useState<PageSize>(() => sizeOf(options));
  return (
    <PageForm
      intro={t("newEditionOf", { title })}
      size={size}
      setSize={setSize}
      options={options}
      unit={unit}
      submitLabel={t("create")}
      cancel={cancel}
      send={(form) =>
        fetch("/api/editions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            compilation,
            title: String(form.get("title") ?? "").trim(),
            binding: String(form.get("binding") ?? ""),
            page: pageOf(size),
          }),
        })
      }
      done={async (res) => {
        const { edition, release } = (await res.json()) as {
          edition: { id: string };
          release: { id: string };
        };
        window.location.assign(releaseHref(edition.id, release.id));
      }}
    >
      {/* The binding first (the owner's design, 2026-12-11): it decides how the book is worked on. */}
      <fieldset className="choices">
        <legend>{t("binding")}</legend>
        {options.bindings.map((b) => (
          <label key={b} className="choice">
            <input type="radio" name="binding" value={b} required />
            <span>{t(`bindings.${b}`)}</span>
          </label>
        ))}
        <small>{t("bindingFixedHelp")}</small>
      </fieldset>
      <label>
        <span>{t("editionName")}</span>
        <input name="title" required maxLength={80} />
      </label>
    </PageForm>
  );
}

const sizeOf = (options: LayoutOptions): PageSize => ({
  width: String(options.defaults.format.width),
  height: String(options.defaults.format.height),
});

const pageOf = (size: PageSize) => ({ width: Number(size.width), height: Number(size.height) });

/**
 * A form that makes an edition's first release on a paper size: its own fields (`children`)
 * first, then the paper size (a common one, or a custom width and height), the wait while the
 * text is copied, and the refusal if it isn't made.
 */
function PageForm({
  intro,
  size,
  setSize,
  options,
  unit,
  submitLabel,
  send,
  done,
  cancel,
  children,
}: {
  intro: string;
  size: PageSize;
  setSize: (next: PageSize | ((s: PageSize) => PageSize)) => void;
  options: LayoutOptions;
  unit: MeasureUnit;
  submitLabel: string;
  send: (form: FormData) => Promise<Response>;
  done: (res: Response) => Promise<void>;
  cancel: () => void;
  children?: ReactNode;
}) {
  const presetLabel = usePresetLabel(unit);
  const t = useTranslations("printing");
  const text = useErrorText();
  const hydrated = useHydrated();
  const sizeId = useId();
  const { presets, limits } = options;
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
        setBusy(true);
        setError(null);
        const res = await send(new FormData(e.currentTarget)).catch(() => null);
        if (res?.ok) return done(res);
        setError(text(res ? await errorCode(res) : "unavailable"));
        setBusy(false);
      }}
    >
      <p className="modal-intro">{intro}</p>
      {children}
      <div className="field">
        <span className="field-label">
          <label htmlFor={sizeId}>{t("paperSize")}</label>
          <HelpTip label={t("paperSizeHelpLabel")}>{t("paperSizeHelp")}</HelpTip>
        </span>
        <select
          id={sizeId}
          value={preset}
          disabled={!hydrated}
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
      <p>{t("newEditionText")}</p>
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
        <button type="submit" className="action-button" disabled={busy || !hydrated}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
