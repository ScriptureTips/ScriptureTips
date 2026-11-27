"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import type { LayoutOptions, LayoutSettings, PdfBuild } from "../compilations/api.ts";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { useHydrated } from "../hydrated.ts";
import { presetOf } from "./builds.ts";
import { paperName } from "./paperName.ts";

/** The bleed the checkbox asks for, in mm, unless the build already has one of its own. */
const BLEED = 3;
const CUSTOM = "custom";

/**
 * A draft build's layout (book-designer.md §4): the paper, the margins and the type. *Save
 * changes* keeps them; the PDF is then built again to show them.
 * The Hebrew font is kept as it is: the layout doesn't set Hebrew in a font of its own yet.
 */
export function BuildSettingsForm({
  url,
  settings,
  options,
  locked,
  onChange,
  onSaving,
  onSaved,
}: {
  /** The build's API address. */
  url: string;
  /** The settings as saved. */
  settings: LayoutSettings;
  options: LayoutOptions;
  /** Nothing can be changed just now: the PDF is being built. */
  locked: boolean;
  /** Something has been typed that isn't saved. */
  onChange: () => void;
  /** A save started, or failed (the changes are then still unsaved). */
  onSaving: (saving: boolean) => void;
  onSaved: (build: PdfBuild) => void;
}) {
  const t = useTranslations("layout");
  const tb = useTranslations("editionBuild");
  const tp = useTranslations("pdfBuilds");
  const text = useErrorText();
  const hydrated = useHydrated();
  const { format, fonts } = settings;
  const [paper, setPaper] = useState(() => presetOf(options.presets, format) ?? CUSTOM);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const data = new FormData(ev.currentTarget);
    const word = (name: string) => String(data.get(name));
    const number = (name: string) => Number(data.get(name));
    const preset = options.presets.find((p) => p.id === paper);
    const body = {
      settings: {
        format: {
          width: preset?.width ?? number("width"),
          height: preset?.height ?? number("height"),
          binding: word("binding"),
          caliper: number("caliper"),
          color: data.get("color") === "on",
          bleed: data.get("bleed") === "on" ? format.bleed || BLEED : 0,
          margins: {
            top: number("top"),
            bottom: number("bottom"),
            inner: number("inner"),
            outer: number("outer"),
          },
          gutter: number("gutter"),
          fontSize: number("fontSize"),
          leading: number("leading"),
        },
        fonts: { body: word("body"), hebrew: fonts.hebrew },
      },
    };
    setBusy(true);
    setError(null);
    setSaved(false);
    onSaving(true);
    const res = await fetch(url, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (res?.ok) {
      onSaved(((await res.json()) as { build: PdfBuild }).build);
      setSaved(true);
    } else {
      setError(res ? await errorCode(res) : "unavailable");
      onChange();
    }
    setBusy(false);
    onSaving(false);
  };

  /** A measurement: a number between its limits, whole or not. */
  const measure = (
    name: string,
    value: number,
    limit: keyof LayoutOptions["limits"],
    help?: string,
  ) => (
    <label>
      <span>{t(name)}</span>
      <input
        name={name}
        type="number"
        required
        step="any"
        min={options.limits[limit].min}
        max={options.limits[limit].max}
        defaultValue={value}
      />
      {help ? <small>{help}</small> : null}
    </label>
  );

  return (
    <form
      className="account-form build-form"
      aria-labelledby="build-settings-title"
      onSubmit={save}
      onChange={() => {
        setSaved(false);
        onChange();
      }}
    >
      <fieldset className="field-group" disabled={locked}>
        <legend>{t("page")}</legend>
        <label>
          <span>{t("paper")}</span>
          <select
            name="paper"
            value={paper}
            disabled={!hydrated}
            onChange={(e) => setPaper(e.target.value)}
          >
            {options.presets.map((p) => (
              <option key={p.id} value={p.id}>
                {paperName(p.id, t("size", { width: p.width, height: p.height }))}
              </option>
            ))}
            <option value={CUSTOM}>{t("custom")}</option>
          </select>
        </label>
        {paper === CUSTOM ? (
          <>
            {measure("width", format.width, "width")}
            {measure("height", format.height, "height")}
          </>
        ) : null}
        <label>
          <span>{t("binding")}</span>
          <select name="binding" defaultValue={format.binding}>
            {options.bindings.map((b) => (
              <option key={b} value={b}>
                {tp(`bindings.${b}`)}
              </option>
            ))}
          </select>
        </label>
        {measure("caliper", format.caliper, "caliper", t("caliperHelp"))}
        <label className="choice">
          <input type="checkbox" name="color" defaultChecked={format.color} />
          <span>{t("color")}</span>
        </label>
        <label className="choice">
          <input type="checkbox" name="bleed" defaultChecked={format.bleed > 0} />
          <span>
            {t("bleed")} <small>{t("bleedHelp")}</small>
          </span>
        </label>
      </fieldset>
      <fieldset className="field-group" disabled={locked}>
        <legend>{t("margins")}</legend>
        {measure("top", format.margins.top, "margin")}
        {measure("bottom", format.margins.bottom, "margin")}
        {measure("inner", format.margins.inner, "margin", t("innerHelp"))}
        {measure("outer", format.margins.outer, "margin")}
        {measure("gutter", format.gutter, "gutter")}
      </fieldset>
      <fieldset className="field-group" disabled={locked}>
        <legend>{t("type")}</legend>
        <label>
          <span>{t("font")}</span>
          <select name="body" defaultValue={fonts.body}>
            {options.fonts.body.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
        {measure("fontSize", format.fontSize, "fontSize")}
        {measure("leading", format.leading, "leading")}
      </fieldset>
      {error ? (
        <p role="alert" className="error">
          {text(error)}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="saved">
          {tb("saved")}
        </p>
      ) : null}
      <button type="submit" disabled={busy || locked || !hydrated}>
        {tb("save")}
      </button>
    </form>
  );
}
