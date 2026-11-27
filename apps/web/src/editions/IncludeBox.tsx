"use client";

import { useTranslations } from "next-intl";
import { useErrorText } from "../compilations/errors.ts";
import { useSave } from "./useSave.ts";

/** A card's box that puts a collection, or a translation's notes, into the edition, or takes it out. */
export function IncludeBox({
  url,
  included,
  disabled = false,
  label,
}: {
  /** Where `{included}` is sent. */
  url: string;
  included: boolean;
  disabled?: boolean;
  label: string;
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const { save, error, ready, busy } = useSave();
  return (
    <div className="include-box">
      <label className="choice">
        <input
          type="checkbox"
          checked={included}
          disabled={disabled || !ready || busy}
          aria-label={label}
          onChange={(e) => save(url, { included: e.currentTarget.checked })}
        />
        <span>{t("include")}</span>
      </label>
      {error ? (
        <p role="alert" className="error">
          {text(error)}
        </p>
      ) : null}
    </div>
  );
}
