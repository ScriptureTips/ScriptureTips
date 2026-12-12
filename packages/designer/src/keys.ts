/**
 * The designer's keys that a host may handle itself: undo and redo, which the widget handles while
 * it keeps the history (the default), and the host does when it keeps it (`history: "host"`).
 */

/** Undo (Ctrl+Z, ⌘Z), redo (Ctrl+Shift+Z, Ctrl+Y), or neither. */
export function historyKey(e: {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}): "undo" | "redo" | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === "z") return e.shiftKey ? "redo" : "undo";
  if (key === "y" && !e.shiftKey) return "redo";
  return null;
}
