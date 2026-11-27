"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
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
  // Ticked at once, then as the page says once it's read again; back as it was if not saved.
  const [shown, setShown] = useState(included);
  useEffect(() => setShown(included), [included]);
  return (
    <div className="include-box">
      <label className="choice">
        <input
          type="checkbox"
          checked={shown}
          disabled={disabled || !ready || busy}
          aria-label={label}
          onChange={async (e) => {
            const next = e.currentTarget.checked;
            setShown(next);
            if (!(await save(url, { included: next }))) setShown(!next);
          }}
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
