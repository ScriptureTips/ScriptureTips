"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { UNITS, type Unit } from "./buildEditor.ts";

/**
 * A toggle for the guides, the movable ruler or the page designer's grid, with a menu of its units: shown on hover (a
 * mouse), a long press (touch or pen), or the up arrow, Shift+F10 or the context menu key.
 * Choosing a unit turns it on.
 */
export function UnitToggle({
  label,
  on,
  unit,
  disabled,
  onToggle,
  onUnit,
  children,
}: {
  label: string;
  on: boolean;
  unit: Unit;
  disabled: boolean;
  onToggle: () => void;
  onUnit: (unit: Unit) => void;
  children: ReactNode;
}) {
  const t = useTranslations("printing");
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A long press opened the menu: the click that ends it doesn't toggle.
  const held = useRef(false);
  const later = (fn: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  // The timer goes with the toggle.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Escape, or a press outside it, closes the menu.
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      box.current?.querySelector<HTMLButtonElement>(".ruler-button")?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const name = t(`rulerUnits.${unit}`);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hover only shows the menu, which the button's keys open too
    <div
      ref={box}
      className="unit-toggle"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse" && !disabled) later(() => setOpen(true), 150);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") later(() => setOpen(false), 250);
      }}
    >
      <button
        type="button"
        className="tool-button ruler-button"
        aria-pressed={on}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t("unitNow", { name: label, unit: name })}
        disabled={disabled}
        onPointerDown={(e) => {
          held.current = false;
          if (e.pointerType === "mouse") return;
          later(() => {
            held.current = true;
            setOpen(true);
          }, 500);
        }}
        onPointerUp={(e) => {
          if (e.pointerType !== "mouse") cancel();
        }}
        onPointerCancel={cancel}
        // A long press on touch would bring the browser's own menu.
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (held.current) {
            held.current = false;
            return;
          }
          onToggle();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
            e.preventDefault();
            setOpen(true);
            requestAnimationFrame(() =>
              box.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus(),
            );
          }
        }}
      >
        {children}
      </button>
      {open ? (
        <div role="menu" aria-label={t("unitsOf", { name: label })} className="unit-menu">
          {UNITS.map((u) => (
            <button
              key={u}
              type="button"
              role="menuitemradio"
              aria-checked={u === unit}
              onClick={() => {
                onUnit(u);
                setOpen(false);
              }}
            >
              {t(`rulerUnits.${u}`)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
