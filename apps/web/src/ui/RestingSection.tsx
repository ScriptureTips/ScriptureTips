"use client";

import { type ReactNode, useEffect, useId, useRef } from "react";

/** The first field a woken section's focus goes to. */
const FIRST_FIELD =
  "input:not([readonly]):not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled])";

/**
 * A section of settings at rest: its title and a summary of what's set, pressed to wake it into its
 * fields, which open under it with a short animation (the owner's convention for a toolbox tab's
 * settings, 2026-12-08; optional, apps/web/AGENTS.md, UI conventions). The parent holds which is
 * awake, so a change elsewhere doesn't put it to rest, and wakes one at a time. Resting fields stay
 * mounted (what's typed is kept) but are `inert`: out of the tab order and the page's roles.
 */
export function RestingSection({
  title,
  summary,
  help,
  awake,
  onToggle,
  disabled = false,
  children,
}: {
  title: string;
  /** What's set, shown at rest: text, or a picture with its words for screen readers. */
  summary: ReactNode;
  /** A help icon beside the title (a button, so it can't be inside the section's own). */
  help?: ReactNode;
  awake: boolean;
  onToggle: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const fields = useRef<HTMLDivElement>(null);
  const was = useRef(awake);
  useEffect(() => {
    // Woken: on to its first field, as a click on a label would.
    if (awake && !was.current)
      fields.current?.querySelector<HTMLElement>(FIRST_FIELD)?.focus({ preventScroll: true });
    was.current = awake;
  }, [awake]);
  return (
    <section
      className="rest-section"
      data-awake={awake ? "" : undefined}
      aria-labelledby={`${id}-title`}
    >
      <div className="rest-head">
        <button
          type="button"
          className="rest-toggle"
          aria-expanded={awake}
          aria-controls={`${id}-fields`}
          aria-labelledby={`${id}-title`}
          aria-describedby={awake ? undefined : `${id}-summary`}
          disabled={disabled}
          onClick={onToggle}
        >
          <span id={`${id}-title`} className="rest-title">
            {title}
          </span>
          {/* Folds away as the fields open. */}
          <span className="rest-fold">
            <span id={`${id}-summary`} className="rest-summary">
              {summary}
            </span>
          </span>
        </button>
        {help}
      </div>
      <div id={`${id}-fields`} ref={fields} className="rest-fields" inert={!awake}>
        <div className="rest-inner">{children}</div>
      </div>
    </section>
  );
}
