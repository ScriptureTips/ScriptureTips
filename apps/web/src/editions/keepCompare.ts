import { same } from "@scripturetips/book";
import type { Arrangement } from "./arrangement.ts";
import type { SettingsForm } from "./buildEditor.ts";
import { stepLabel } from "./stepLabel.ts";

type Tr = (key: string, values?: Record<string, string | number>) => string;

/**
 * The settings that differ between this tab's form and the other device's, as the words the undo
 * button uses ("top margin 15 mm"), one line a side. `keys` limits it to the fields in question.
 */
export function settingsLines(
  mine: SettingsForm,
  theirs: SettingsForm,
  keys: readonly (keyof SettingsForm)[],
  tr: Tr,
  unit: "mm" | "in",
): { mine: string[]; theirs: string[] } {
  const out = { mine: [] as string[], theirs: [] as string[] };
  const say = (from: SettingsForm, to: SettingsForm) =>
    stepLabel(
      {
        kind: "settings",
        before: { form: from, customSize: false },
        after: { form: to, customSize: false },
        fields: "",
        at: 0,
      },
      tr,
      unit,
    );
  for (const key of keys) {
    if (same(mine[key], theirs[key])) continue;
    // The page's width and height are one thing to say.
    const group = key === "width" || key === "height" ? (["width", "height"] as const) : [key];
    const other = { ...mine, ...Object.fromEntries(group.map((k) => [k, theirs[k]])) };
    const a = say(other, mine);
    const b = say(mine, other);
    // So a second of the group says it again: once is enough.
    if (a && !out.mine.includes(a)) out.mine.push(a);
    if (b && !out.theirs.includes(b)) out.theirs.push(b);
  }
  return out;
}

/** The picture runs and leaves an arrangement has, in words, for the two sides to compare. */
export function arrangementLines(a: Arrangement, tr: Tr): string[] {
  const leaves = a.inserts.reduce((n, i) => n + i.leaves, 0);
  const designed = a.inserts.reduce((n, i) => n + Object.keys(i.designs ?? {}).length, 0);
  return [
    tr("syncRuns", { runs: a.inserts.length, leaves }),
    tr("syncDesigned", { count: designed }),
  ];
}
