/**
 * An open release kept in step with the user's other tabs and devices (book-designer.md §8,
 * *Two devices*).
 */
import { merge3, same } from "@scripturetips/book";
import { useEffect, useRef } from "react";

/** How often a visible editor asks whether anything changed, in milliseconds. */
const EVERY = 5000;

/**
 * Takes the server's settings form into the one on screen: what the user hasn't changed from
 * `base` follows the server, what they have stays. `clashed`: something was changed on both, and
 * is asked about when it's saved.
 */
export function rebaseForm<F extends object>(
  form: F,
  base: F,
  theirs: F,
): { readonly form: F; readonly base: F; readonly clashed: boolean } {
  const next = { ...form };
  const from = { ...theirs };
  let clashed = false;
  for (const key of Object.keys(theirs) as (keyof F)[]) {
    const merged = merge3(base[key], form[key], theirs[key]);
    if (merged.ok) next[key] = merged.value;
    else {
      // Kept as the user has it, and still told apart as theirs to settle.
      from[key] = base[key];
      clashed = true;
    }
  }
  return { form: same(next, form) ? form : next, base: from, clashed };
}

/**
 * Asks the release's mark every few seconds while the tab is seen, and at once when it's come
 * back to; `onChange` when it differs from the last, `onGone` when the release is deleted.
 */
export function useReleaseStamp(api: string, onChange: () => void, onGone: () => void): void {
  const handlers = useRef({ onChange, onGone });
  handlers.current = { onChange, onGone };
  useEffect(() => {
    let last: string | null = null;
    let busy = false;
    let live = true;
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      // The browser asks with the mark it has: unchanged, the answer is an empty 304.
      const res = await fetch(`${api}/stamp`).catch(() => null);
      if (live && res?.status === 404) handlers.current.onGone();
      if (live && res?.ok) {
        const { stamp } = (await res.json()) as { stamp: string };
        if (last !== null && stamp !== last) handlers.current.onChange();
        last = stamp;
      }
      busy = false;
    };
    void check();
    const timer = setInterval(check, EVERY);
    const events = ["focus", "online", "visibilitychange"] as const;
    for (const e of events) window.addEventListener(e, check);
    return () => {
      live = false;
      clearInterval(timer);
      for (const e of events) window.removeEventListener(e, check);
    };
  }, [api]);
}
