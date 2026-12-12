"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { fineFromMm, fineToMm, inUnit, UNITS, type Unit } from "./buildEditor.ts";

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
 * common size chosen, a step undone).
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

/** The unit the compensation fields are typed in, remembered on this device. */
const FINE_UNIT_KEY = "st-compensation-unit";

/** Millimeters as a compensation field shows them. */
const fineText = (mm: string, unit: Unit): string =>
  Number.isFinite(Number(mm)) ? String(fineFromMm(Number(mm), unit)) : mm;

/** What's typed in a compensation field, as mm: nothing (or a lone sign) is none. */
const fineMm = (text: string, unit: Unit): string =>
  text.trim() === "" || !Number.isFinite(Number(text)) ? "0" : String(fineToMm(Number(text), unit));

/**
 * The printer compensation (the owner, 2026-12-10): how far what's printed moves right and down,
 * to calibrate for a printer. Typed in mm, points or inches, to a fraction; held in mm. Saved when
 * a field is left (`onLeave`).
 */
export function Compensation({
  x,
  y,
  preferred,
  disabled,
  onChange,
  onLeave,
}: {
  /** In mm, as the form holds them (text). */
  x: string;
  y: string;
  /** The account's unit, until another is chosen here. */
  preferred: MeasureUnit;
  disabled: boolean;
  onChange: (change: { offsetX: string } | { offsetY: string }) => void;
  onLeave: () => void;
}) {
  const t = useTranslations("printing");
  const [chosen, setChosen] = useState<Unit | null>(null);
  useEffect(() => {
    const kept = window.localStorage.getItem(FINE_UNIT_KEY);
    setChosen(UNITS.find((u) => u === kept) ?? null);
  }, []);
  const unit: Unit = chosen ?? preferred;
  return (
    <fieldset className="compensation">
      <legend>{t("compensation")}</legend>
      <div className="field-pair">
        <FineInput
          label={t("compensationX")}
          mm={x}
          unit={unit}
          disabled={disabled}
          onMm={(mm) => onChange({ offsetX: mm })}
          onLeave={onLeave}
        />
        <FineInput
          label={t("compensationY")}
          mm={y}
          unit={unit}
          disabled={disabled}
          onMm={(mm) => onChange({ offsetY: mm })}
          onLeave={onLeave}
        />
        <label>
          <span>{t("compensationUnit")}</span>
          <select
            value={unit}
            onChange={(e) => {
              const next = e.currentTarget.value as Unit;
              window.localStorage.setItem(FINE_UNIT_KEY, next);
              setChosen(next);
            }}
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </label>
      </div>
      <small>{t("compensationHelp")}</small>
    </fieldset>
  );
}

/** One compensation: what's typed is kept as typed while it's the same length. */
function FineInput({
  label,
  mm,
  unit,
  disabled,
  onMm,
  onLeave,
}: {
  label: string;
  mm: string;
  unit: Unit;
  disabled: boolean;
  onMm: (mm: string) => void;
  onLeave: () => void;
}) {
  const [text, setText] = useState(() => fineText(mm, unit));
  const [shownIn, setShownIn] = useState(unit);
  useEffect(() => {
    setText((typed) =>
      shownIn === unit && fineMm(typed, unit) === mm ? typed : fineText(mm, unit),
    );
    setShownIn(unit);
  }, [mm, unit, shownIn]);
  return (
    <label>
      <span>{label}</span>
      <input
        type="number"
        step="any"
        value={text}
        disabled={disabled}
        onChange={(e) => {
          setText(e.currentTarget.value);
          onMm(fineMm(e.currentTarget.value, unit));
        }}
        onBlur={onLeave}
      />
    </label>
  );
}
