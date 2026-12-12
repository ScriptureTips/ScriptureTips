/**
 * The build editor's undo history (the owner's design, 2026-12-08): the user's changes to the
 * settings (margins, page size, font, …) and the open page design's steps, in the order made, so
 * one Undo and Redo go back and forth through both. Pure: the editor applies what comes out. It's
 * one stack for the editor's session: a new preview or a build doesn't clear it.
 */

import type { DesignChange } from "@scripturetips/designer";

/** What a settings step puts back: the form, and whether the size was chosen as custom. */
export interface Snapshot<F> {
  readonly form: F;
  readonly customSize: boolean;
}

export type Step<F> =
  | {
      readonly kind: "settings";
      readonly before: Snapshot<F>;
      readonly after: Snapshot<F>;
      /** The fields changed, to join a field's typing into one step. */
      readonly fields: string;
      readonly at: number;
    }
  /**
   * A step of the page design open in `owner` (its engine), undone and redone by it, with what it
   * changed, to name it (`describeChange`).
   */
  | { readonly kind: "design"; readonly owner: object; readonly change?: DesignChange | null };

export interface History<F> {
  readonly past: readonly Step<F>[];
  readonly future: readonly Step<F>[];
  /** Whether the next change to the same fields starts a step of its own. */
  readonly sealed: boolean;
}

export const EMPTY_HISTORY: History<never> = { past: [], future: [], sealed: false };

/** The most steps kept. */
export const HISTORY_LIMIT = 100;
/** Changes to the same fields this close together (ms) are one step: a number typed. */
export const JOIN_MS = 1000;

const capped = <T>(steps: readonly T[]): T[] => steps.slice(-HISTORY_LIMIT);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The fields that differ between two forms, sorted, as one key. */
export function changedFields<F extends object>(a: F, b: F): string {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys]
    .filter((k) => !same(a[k as keyof F], b[k as keyof F]))
    .sort()
    .join(",");
}

/**
 * The user changed the settings from `before` to `after` at `now`: a step, joined to the last one
 * when it changed the same fields just before (typing), and nothing undone can be redone after it.
 */
export function recordSettings<F extends object>(
  h: History<F>,
  before: Snapshot<F>,
  after: Snapshot<F>,
  now: number,
): History<F> {
  if (same(before, after)) return h;
  const fields =
    changedFields(before.form, after.form) +
    (before.customSize !== after.customSize ? "|size" : "");
  const last = h.past.at(-1);
  if (!h.sealed && last?.kind === "settings" && last.fields === fields && now - last.at < JOIN_MS) {
    const joined = { ...last, after, at: now };
    // Typed back to where it started: no step at all.
    const past = same(joined.before, after)
      ? h.past.slice(0, -1)
      : [...h.past.slice(0, -1), joined];
    return { past, future: [], sealed: false };
  }
  return {
    past: capped([...h.past, { kind: "settings", before, after, fields, at: now }]),
    future: [],
    sealed: false,
  };
}

/** A step of the page design open in `owner`, and what it changed. */
export function recordDesign<F>(
  h: History<F>,
  owner: object,
  change: DesignChange | null = null,
): History<F> {
  return { past: capped([...h.past, { kind: "design", owner, change }]), future: [], sealed: true };
}

/** The page design open now is `owner` (or none): the steps of one closed can't be undone. */
export function keepDesign<F>(h: History<F>, owner: object | null): History<F> {
  const keep = (s: Step<F>) => s.kind !== "design" || s.owner === owner;
  if (h.past.every(keep) && h.future.every(keep)) return h;
  return { past: h.past.filter(keep), future: h.future.filter(keep), sealed: true };
}

/**
 * Whether a step can be undone or redone now. While a build is pending the picture pages are
 * frozen (the owner, 2026-12-10), so only the settings steps that made it pending move: a page
 * design's step waits until the pages are generated, or the settings are put back.
 */
export const movable = <F>(step: Step<F> | undefined, pending: boolean): boolean =>
  step !== undefined && (!pending || step.kind === "settings");

/** The step to undo, and the history once it is. */
export function undoStep<F>(h: History<F>): [History<F>, Step<F>] | null {
  const step = h.past.at(-1);
  if (!step) return null;
  return [{ past: h.past.slice(0, -1), future: [...h.future, step], sealed: true }, step];
}

/** The step to redo, and the history once it is. */
export function redoStep<F>(h: History<F>): [History<F>, Step<F>] | null {
  const step = h.future.at(-1);
  if (!step) return null;
  return [{ past: [...h.past, step], future: h.future.slice(0, -1), sealed: true }, step];
}

/**
 * Every step's settings changed by `f`, without a step of its own: an import ticked into the
 * content is left out of the steps before it too, so undoing them prints none of it (the owner's
 * design, 2026-12-08).
 */
export function rebase<F>(h: History<F>, f: (form: F) => F): History<F> {
  const snap = (s: Snapshot<F>): Snapshot<F> => ({ ...s, form: f(s.form) });
  const step = (s: Step<F>): Step<F> =>
    s.kind === "settings" ? { ...s, before: snap(s.before), after: snap(s.after) } : s;
  return { ...h, past: h.past.map(step), future: h.future.map(step) };
}
