"use client";

import { historyKey } from "@scripturetips/designer";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

/**
 * Undo and redo before the book's name in the preview's header (the owner's design, 2026-12-08),
 * or above *Arrange pages* and the page editor, which take the preview's place, for its
 * history (`useEditorHistory`): the settings changed and the open page design's steps. The page
 * keeps the history (the designer's host has `history: "host"`, so the widget has neither buttons
 * nor keys): Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y work anywhere in the editor, its number fields too,
 * but where text is typed, which undoes its own typing, or in a dialog.
 */
export function HistoryButtons({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  disabled,
  undoTitle,
  redoTitle,
  empty,
}: {
  /** Nothing to undo or redo: no buttons (their keys still listen). */
  empty?: boolean;
  /** What Undo and Redo would change, for their tooltips ("Undo: top margin 15 mm"). */
  undoTitle?: string | null;
  redoTitle?: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  disabled?: boolean;
}) {
  const t = useTranslations("printing.designer");

  useEffect(() => {
    if (disabled) return;
    const onKey = (e: KeyboardEvent) => {
      const which = historyKey(e);
      if (!which || e.defaultPrevented || typing(e)) return;
      e.preventDefault();
      if (which === "undo") onUndo();
      else onRedo();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [disabled, onUndo, onRedo]);

  if (empty) return null;
  return (
    <div className="build-history">
      <button
        type="button"
        className="tool-button"
        aria-label={t("undo")}
        title={(canUndo && undoTitle) || t("undo")}
        disabled={disabled || !canUndo}
        onClick={onUndo}
      >
        <HistoryIcon path="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
      </button>
      <button
        type="button"
        className="tool-button"
        aria-label={t("redo")}
        title={(canRedo && redoTitle) || t("redo")}
        disabled={disabled || !canRedo}
        onClick={onRedo}
      >
        <HistoryIcon path="M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
      </button>
    </div>
  );
}

/** Inputs that text is typed into, which undo their own typing; a checkbox or a list doesn't. */
const TEXT_INPUTS = new Set(["text", "number", "search", "email", "url", "tel", "password"]);

/**
 * Whether a key is for typing (the field's own undo) or a dialog. The editor's own number fields
 * (margins, sizes) are settings: their typing is a step here, undone by the editor. A designer's
 * fields, in its shadow root, and text fields keep theirs.
 */
function typing(e: KeyboardEvent): boolean {
  return e
    .composedPath()
    .some(
      (el) =>
        (el instanceof HTMLInputElement &&
          TEXT_INPUTS.has(el.type) &&
          !(el.type === "number" && el.getRootNode() === document)) ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLDialogElement ||
        (el instanceof HTMLElement && el.isContentEditable),
    );
}

/** A curved arrow back or forward, as the designer's own undo and redo. */
function HistoryIcon({ path }: { path: string }) {
  return (
    <svg
      aria-hidden="true"
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}
