"use client";

import { describeChange } from "@scripturetips/designer";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  EMPTY_HISTORY,
  type History,
  keepDesign,
  movable,
  rebase,
  recordDesign,
  recordSettings,
  redoStep,
  type Snapshot,
  undoStep,
} from "./editorHistory.ts";
import { onOpenDesigner, openDesigner } from "./openDesigner.ts";

/**
 * The build editor's undo and redo (`editorHistory.ts`): it records the settings changes it's
 * told of, and the open page design's commits itself; undoing a settings step calls `apply` with
 * what to put back and what it was (false when the user called it off), a design step the
 * designer's own `undo`.
 */
export function useEditorHistory<F extends object>(
  apply: (to: Snapshot<F>, from: Snapshot<F>) => boolean | Promise<boolean>,
) {
  const [history, setHistory] = useState<History<F>>(EMPTY_HISTORY);
  const current = useRef<History<F>>(history);
  const update = useCallback((next: History<F>) => {
    current.current = next;
    setHistory(next);
  }, []);
  const applyNow = useRef(apply);
  applyNow.current = apply;
  // While the designer is stepped from here, its commits aren't new steps.
  const stepping = useRef(false);
  const busy = useRef(false);

  const engine = useSyncExternalStore(onOpenDesigner, openDesigner, () => null);
  useEffect(() => {
    update(keepDesign(current.current, engine));
    if (!engine) return;
    return engine.onCommit(({ design, previous }) => {
      if (!stepping.current)
        update(recordDesign(current.current, engine, describeChange(previous, design)));
    });
  }, [engine, update]);

  const record = useCallback(
    (before: Snapshot<F>, after: Snapshot<F>) =>
      update(recordSettings(current.current, before, after, Date.now())),
    [update],
  );
  /** Every step's settings changed by `f` (`rebase`). */
  const rebaseAll = useCallback(
    (f: (form: F) => F) => update(rebase(current.current, f)),
    [update],
  );

  const go = useCallback(
    async (back: boolean, pending: boolean) => {
      if (busy.current) return;
      // A change still being made in the page design (a turn, a zoom) is a step of its own first.
      openDesigner()?.flush();
      for (;;) {
        const h = current.current;
        if (!movable(back ? h.past.at(-1) : h.future.at(-1), pending)) return;
        const found = (back ? undoStep : redoStep)(h);
        if (!found) return;
        const [next, step] = found;
        if (step.kind === "design") {
          update(next);
          const open = openDesigner();
          if (open !== step.owner) continue;
          stepping.current = true;
          let done: boolean;
          try {
            done = back ? open.undo() : open.redo();
          } finally {
            stepping.current = false;
          }
          // The design was loaded afresh since (its history with it): on to the step before.
          if (done) return;
          continue;
        }
        busy.current = true;
        try {
          const [to, from] = back ? [step.before, step.after] : [step.after, step.before];
          if (await applyNow.current(to, from)) update(next);
        } finally {
          busy.current = false;
        }
        return;
      }
    },
    [update],
  );

  return {
    /** With a build pending, only settings steps move (`movable`). */
    canUndo: (pending: boolean) => movable(history.past.at(-1), pending),
    canRedo: (pending: boolean) => movable(history.future.at(-1), pending),
    /** The steps Undo and Redo would take, to name them. */
    nextUndo: history.past.at(-1),
    nextRedo: history.future.at(-1),
    record,
    rebase: rebaseAll,
    /** Every step gone: after another device's change, an undo mustn't bring back what was. */
    clear: useCallback(() => update(EMPTY_HISTORY), [update]),
    undo: useCallback((pending: boolean) => go(true, pending), [go]),
    redo: useCallback((pending: boolean) => go(false, pending), [go]),
  };
}
