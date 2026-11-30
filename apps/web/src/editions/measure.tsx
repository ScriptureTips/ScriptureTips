"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { inUnit } from "./buildEditor.ts";

/** A unit measurements are shown in: the account's preference (`Account.unit`). */
export type MeasureUnit = "mm" | "in";

/**
 * A common page size's label: its name ("A5", "6 × 9 in"), with its size in mm after it when the
 * account prefers mm ("6 × 9 in (152 × 229 mm)"). An inch size is its name, so it always shows.
 */
export function usePresetLabel(unit: MeasureUnit) {
  const t = useTranslations("printing");
  return (p: { id: string; width: number; height: number }): string => {
    const name = t(`presets.${p.id}`);
    return unit === "mm" ? t("presetWithMm", { name, width: p.width, height: p.height }) : name;
  };
}

/** Text in a unit, as millimeters for the form: "" stays "", and what isn't a number stays itself. */
function toMm(text: string, unit: MeasureUnit): string {
  if (unit === "mm" || text.trim() === "") return text;
  const n = Number(text);
  return Number.isFinite(n) ? String(Math.round(n * 25.4 * 100) / 100) : text;
}

/** Millimeters as the field shows them in the unit. */
function fromMm(mm: string, unit: MeasureUnit): string {
  if (unit === "mm" || mm.trim() === "" || !Number.isFinite(Number(mm))) return mm;
  return String(inUnit(Number(mm), "in"));
}

/**
 * A length field in the account's unit, holding millimeters: what's typed in inches is kept as
 * typed while it's the same length, and shown afresh when the length changes from elsewhere (a
 * common size chosen, a checkpoint restored).
 */
export function MeasureInput({
  label,
  mm,
  unit,
  onMm,
  min,
  max,
  readOnly = false,
  disabled = false,
  required = false,
}: {
  label: string;
  /** The length in mm, as the form holds it (text). */
  mm: string;
  unit: MeasureUnit;
  onMm: (mm: string) => void;
  /** Limits, in mm. */
  min?: number | undefined;
  max?: number | undefined;
  readOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
}) {
  const [text, setText] = useState(() => fromMm(mm, unit));
  useEffect(() => {
    setText((typed) => (toMm(typed, unit) === mm ? typed : fromMm(mm, unit)));
  }, [mm, unit]);
  const limit = (v: number | undefined) =>
    v === undefined ? undefined : unit === "mm" ? v : inUnit(v, "in");
  return (
    <label>
      <span>{label}</span>
      <input
        type="number"
        step="any"
        min={limit(min)}
        max={limit(max)}
        value={text}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        tabIndex={readOnly ? -1 : undefined}
        onChange={(e) => {
          const v = e.currentTarget.value;
          setText(v);
          onMm(toMm(v, unit));
        }}
      />
    </label>
  );
}
