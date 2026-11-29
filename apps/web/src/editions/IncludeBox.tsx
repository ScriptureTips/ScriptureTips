"use client";

import { useEffect, useState } from "react";
import { useErrorText } from "../compilations/errors.ts";
import { useSave } from "./useSave.ts";

/**
 * A card's round check (a **selectable card**, `.select-card` in globals.css) that puts a
 * collection, or a translation's notes, into the edition, or takes it out. The card is pressed
 * anywhere to toggle it; it's still a checkbox to assistive technology, named by `label`.
 */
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
  const text = useErrorText();
  const { save, error, ready, busy } = useSave();
  // Ticked at once, then as the page says once it's read again; back as it was if not saved.
  const [shown, setShown] = useState(included);
  useEffect(() => setShown(included), [included]);
  return (
    <div className="select-check">
      <label>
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
        <span className="select-check-icon" aria-hidden="true">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
      </label>
      {error ? (
        <p role="alert" className="error">
          {text(error)}
        </p>
      ) : null}
    </div>
  );
}
