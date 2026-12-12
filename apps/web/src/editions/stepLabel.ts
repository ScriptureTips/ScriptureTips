import type { DesignChange } from "@scripturetips/designer";
import type { ContentChoice } from "./api.ts";
import { inUnit, type SettingsForm } from "./buildEditor.ts";
import { changedFields, type Step } from "./editorHistory.ts";

/**
 * What an undo or redo step changed, as words for the buttons' tooltips ("Undo: top margin
 * 15 mm"; the owner's request, 2026-12-08): the setting and the value the step set, or what the
 * page design's step did. `tr` is the `printing` messages.
 */
export function stepLabel(
  step: Step<SettingsForm> | undefined,
  tr: Translate,
  unit: "mm" | "in",
): string | null {
  if (!step) return null;
  const t: Translate = (key, values) =>
    /^(positions|bindings|places)\./.test(key) ? tr(key, values) : tr(`history.${key}`, values);
  if (step.kind === "design") return step.change ? designLabel(step.change, t) : t("design");
  const after = step.after.form;
  const before = step.before.form;
  const fields = changedFields(before, after).split(",").filter(Boolean);
  const length = (mm: string) => {
    const n = Number(mm);
    return mm.trim() !== "" && Number.isFinite(n) ? String(inUnit(n, unit)) : mm;
  };
  const has = (k: keyof SettingsForm) => fields.includes(k);
  if (has("width") || has("height") || step.before.customSize !== step.after.customSize)
    return t("pageSize", { width: length(after.width), height: length(after.height), unit });
  for (const k of ["top", "bottom", "inner", "outer", "gutter"] as const)
    if (has(k)) return t(k, { value: length(after[k]), unit });
  if (has("font")) return t("font", { value: after.font });
  if (has("fontSize")) return t("fontSize", { value: after.fontSize });
  if (has("leading")) return t("leading", { value: after.leading });
  if (has("bleed")) return t(after.bleed ? "bleedOn" : "bleedOff");
  if (has("numbers")) return t("numbers", { value: t(`positions.${after.numbers}`) });
  if (has("head")) return t("head", { value: t(`positions.${after.head}`) });
  if (has("binding")) return t("binding", { value: t(`bindings.${after.binding}`) });
  if (has("sheets")) return t("sheets", { value: after.sheets });
  // Before the paper: choosing a place keeps the paper shown, which then counts as changed too.
  if (has("place")) return t("place", { value: t(`places.${after.place}`) });
  if (
    (["paper", "sheetWidth", "sheetHeight", "leafPaper", "leafWidth", "leafHeight"] as const).some(
      has,
    )
  )
    return t("paper");
  if (has("offsetX") || has("offsetY")) return t("compensation");
  if (has("caliper")) return t("caliper", { value: after.caliper });
  if (has("color")) return t("color");
  if (has("content")) return t(contentKey(before.content, after.content));
  return t("settings");
}

/** Which part of the *Content* tool's choice changed. */
function contentKey(a: ContentChoice, b: ContentChoice): string {
  const differs = (k: keyof ContentChoice) => JSON.stringify(a[k]) !== JSON.stringify(b[k]);
  if (differs("books")) return "contentBooks";
  if (differs("order")) return "contentOrder";
  if (differs("annotations")) return "contentAnnotations";
  if (differs("notes")) return "contentNotes";
  if (differs("entries")) return "contentEntries";
  return "content";
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

function designLabel(c: DesignChange, t: Translate): string {
  if (c.action === "replace") return t("designReplace");
  const what =
    "count" in c && c.count > 1 ? t("designLayers", { count: c.count }) : t(`designType.${c.type}`);
  if (c.action === "edit" && c.property)
    return t("designProperty", { property: t(`designProperty_.${c.property}`), what });
  return t(`designAction.${c.action}`, { what });
}
