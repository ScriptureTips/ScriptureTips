import type { DesignerEngine } from "@scripturetips/designer";

/**
 * The page designer open in the build editor, if any: the page editor sets it once its engine is
 * made and clears it as the page closes, so the editor's own toolbar (undo and redo) can reach it.
 */
let open: DesignerEngine | null = null;
const listeners = new Set<() => void>();

export function setOpenDesigner(engine: DesignerEngine | null): void {
  if (open === engine) return;
  open = engine;
  for (const listener of listeners) listener();
}

export const openDesigner = (): DesignerEngine | null => open;

export function onOpenDesigner(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
