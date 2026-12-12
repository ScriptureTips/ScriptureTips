import { describe, expect, it } from "vitest";
import {
  EMPTY_HISTORY,
  HISTORY_LIMIT,
  type History,
  JOIN_MS,
  keepDesign,
  movable,
  rebase,
  recordDesign,
  recordSettings,
  redoStep,
  type Snapshot,
  type Step,
  undoStep,
} from "./editorHistory.ts";

type Form = { top: string; font: string };
const snap = (top: string, font = "Gentium", customSize = false): Snapshot<Form> => ({
  form: { top, font },
  customSize,
});
const empty = EMPTY_HISTORY as History<Form>;

describe("build editor: undo and redo", () => {
  it("undoes a settings change and redoes it", () => {
    const h = recordSettings(empty, snap("10"), snap("12"), 0);
    const undone = undoStep(h);
    expect(undone?.[1]).toMatchObject({ kind: "settings", before: snap("10"), after: snap("12") });
    const redone = undone ? redoStep(undone[0]) : null;
    expect(redone?.[1]).toMatchObject({ after: snap("12") });
    expect(redone?.[0].past).toHaveLength(1);
    expect(redone?.[0].future).toHaveLength(0);
  });

  it("joins a field's typing into one step, but not another field's or after a pause", () => {
    let h = recordSettings(empty, snap("1"), snap("12"), 0);
    h = recordSettings(h, snap("12"), snap("125"), 300);
    expect(h.past).toHaveLength(1);
    expect(h.past[0]).toMatchObject({ before: snap("1"), after: snap("125") });
    h = recordSettings(h, snap("125"), snap("125", "Georgia"), 400);
    expect(h.past).toHaveLength(2);
    h = recordSettings(h, snap("125", "Georgia"), snap("125", "Arial"), 400 + JOIN_MS);
    expect(h.past).toHaveLength(3);
  });

  it("doesn't join after an undo, and forgets what could be redone", () => {
    let h = recordSettings(empty, snap("1"), snap("2"), 0);
    h = recordSettings(h, snap("2"), snap("3"), 2000);
    h = undoStep(h)?.[0] ?? h;
    h = recordSettings(h, snap("2"), snap("4"), 2100);
    expect(h.past).toHaveLength(2);
    expect(h.future).toHaveLength(0);
  });

  it("drops a typing step typed back to where it started, and a change that changes nothing", () => {
    let h = recordSettings(empty, snap("1"), snap("12"), 0);
    h = recordSettings(h, snap("12"), snap("1"), 100);
    expect(h.past).toHaveLength(0);
    expect(recordSettings(empty, snap("1"), snap("1"), 0)).toBe(empty);
  });

  it("counts Custom in Page size as a change", () => {
    const h = recordSettings(empty, snap("1"), snap("1", "Gentium", true), 0);
    expect(h.past).toHaveLength(1);
  });

  it("keeps the page design's steps in order with the settings, while that page is open", () => {
    const page = {};
    let h = recordSettings(empty, snap("1"), snap("2"), 0);
    h = recordDesign(h, page);
    h = recordSettings(h, snap("2"), snap("3"), 100);
    expect(h.past.map((s) => s.kind)).toEqual(["settings", "design", "settings"]);
    expect(keepDesign(h, page)).toBe(h);
    // Another page open: the closed one's steps can't be undone.
    expect(keepDesign(h, {}).past.map((s) => s.kind)).toEqual(["settings", "settings"]);
  });

  it("keeps the last steps only", () => {
    let h = empty;
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) h = recordDesign(h, {});
    expect(h.past).toHaveLength(HISTORY_LIMIT);
  });

  it("changes every step's settings, without a step of its own (an import ticked in)", () => {
    let h = recordSettings(empty, snap("1"), snap("2"), 0);
    h = recordDesign(h, {});
    h = recordSettings(h, snap("2"), snap("3"), 5000);
    h = undoStep(h)?.[0] ?? h;
    const moved = rebase(h, (f) => ({ ...f, font: "Georgia" }));
    expect(moved.past).toHaveLength(2);
    expect(moved.future).toHaveLength(1);
    expect(moved.past[0]).toMatchObject({
      before: snap("1", "Georgia"),
      after: snap("2", "Georgia"),
    });
    expect(moved.past[1]).toEqual(h.past[1]);
    expect(moved.future[0]).toMatchObject({ after: snap("3", "Georgia") });
  });
});

describe("undo while a build is pending (the owner, 2026-12-10)", () => {
  const settings: Step<{ top: string }> = {
    kind: "settings",
    before: { form: { top: "16" }, customSize: false },
    after: { form: { top: "20" }, customSize: false },
    fields: "top",
    at: 0,
  };
  const design: Step<{ top: string }> = { kind: "design", owner: {} };

  it("moves only the settings steps that made it pending, never a frozen picture page's", () => {
    expect(movable(settings, true)).toBe(true);
    expect(movable(design, true)).toBe(false);
    expect(movable(design, false)).toBe(true);
    expect(movable(undefined, false)).toBe(false);
  });
});
