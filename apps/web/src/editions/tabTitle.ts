import { useEffect, useRef, useState } from "react";

/**
 * The browser tab's title while the pages are generated (the owner's request, 2026-12-10): so a
 * tab left behind shows when they're done. While a full build or an arrangement's remake runs it
 * says so; when one ends with the tab hidden, it says how it ended until the tab is seen again.
 */
export type TabTitle = "none" | "generating" | "ready" | "failed";

export function nextTabTitle(
  was: TabTitle,
  now: { generating: boolean; failed: boolean; hidden: boolean },
): TabTitle {
  if (now.generating) return "generating";
  if (!now.hidden) return "none";
  if (was === "generating") return now.failed ? "failed" : "ready";
  return was === "ready" || was === "failed" ? was : "none";
}

/** The tab's title: the page's own, after the state's words. */
export const tabTitleOf = (
  base: string,
  state: TabTitle,
  words: Record<Exclude<TabTitle, "none">, string>,
): string => (state === "none" ? base : `${words[state]} · ${base}`);

/** Keeps the tab's title in step (`nextTabTitle`), putting the page's own back when left. */
export function useTabTitle(
  generating: boolean,
  failed: boolean,
  words: Record<Exclude<TabTitle, "none">, string>,
) {
  const [state, setState] = useState<TabTitle>("none");
  const base = useRef<string | null>(null);
  useEffect(() => {
    const step = () =>
      setState((was) => nextTabTitle(was, { generating, failed, hidden: document.hidden }));
    step();
    document.addEventListener("visibilitychange", step);
    return () => document.removeEventListener("visibilitychange", step);
  }, [generating, failed]);
  const { generating: g, ready, failed: f } = words;
  useEffect(() => {
    base.current ??= document.title;
    document.title = tabTitleOf(base.current, state, { generating: g, ready, failed: f });
  }, [state, g, ready, f]);
  useEffect(
    () => () => {
      if (base.current !== null) document.title = base.current;
    },
    [],
  );
}
