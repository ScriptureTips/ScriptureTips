"use client";

import { useTranslations } from "next-intl";
import type { Phase } from "./buildEditor.ts";

/**
 * Whether the preview shows the settings (the owner's design, 2026-12-08): nothing when it does;
 * a deep blue refresh when a change needs it made again, pressed to make it (the preview
 * stays uncovered until then); turning while it's made, the preview covered. In quick mode a
 * change is previewed by itself, so it turns at once. At the right of the toolbox's tabs, or
 * before quick mode under 72rem.
 */
export function PreviewStatus({
  phase,
  boost,
  disabled,
  onRun,
  build,
}: {
  phase: Phase;
  boost: boolean;
  disabled: boolean;
  onRun: () => void;
  /**
   * The whole book's pages, which the same icon generates once the preview is up to date (the
   * owner's design, 2026-12-08, in place of a *Generate pages* button): on every tool whenever a
   * build is pending (2026-12-10).
   */
  build?: { needed: boolean; disabled: boolean; onBuild: () => void } | undefined;
}) {
  const t = useTranslations("printing");
  if (phase === "current" && build?.needed)
    return (
      <button
        type="button"
        className="preview-status stale"
        aria-label={t("buildPdf")}
        aria-haspopup="dialog"
        title={t("buildStale")}
        disabled={disabled || build.disabled}
        onClick={build.onBuild}
      >
        <RefreshIcon />
      </button>
    );
  if ((phase === "stale" && !boost) || phase === "previewFailed")
    return (
      <button
        type="button"
        className="preview-status stale"
        aria-label={t("regenerate")}
        title={t("previewStale")}
        disabled={disabled}
        onClick={onRun}
      >
        <RefreshIcon />
      </button>
    );
  if (phase === "generating" || phase === "stale")
    return (
      <span
        className="preview-status busy"
        role="status"
        aria-label={t("generating")}
        title={t("generating")}
      >
        <RefreshIcon />
      </span>
    );
  // Up to date: nothing to show (the owner, 2026-12-08).
  return null;
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        d="M20 11a8 8 0 0 0-14.6-4.5M4 5v4h4M4 13a8 8 0 0 0 14.6 4.5M20 19v-4h-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
