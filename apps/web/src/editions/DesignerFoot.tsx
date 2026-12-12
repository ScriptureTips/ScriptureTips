"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useHydrated } from "../hydrated.ts";
import {
  DEFAULT_GRID,
  GRID_KEY,
  GRID_MIN,
  GRID_STEP,
  type GridView,
  gridMm,
  readGrid,
} from "./grid.ts";
import { UnitToggle } from "./UnitToggle.tsx";

/**
 * The page designer's footer, under its canvas, as the preview's is under it: snapping's toggle,
 * then the grid's (its units on hover or a long press, as the ruler's), and, while the grid
 * shows, its size. The grid is drawn by the canvas (`setGrid`), which snaps layers as they're
 * dragged (`setSnap`); both are remembered on this device. Before them, the page views, joined
 * as one toggle (the owner, 2026-12-10): *Trim off* and *Full sheet*, one on at most.
 */
/** How the page is shown: with its bleed, at its trim size, or on its sheet of paper. */
export type PageView = "bleed" | "trim" | "sheet";

/** The view toggle; `sheet` is false with no sheet paper, `trim` with nothing to close up. */
interface Views {
  view: PageView;
  choose: (view: PageView) => void;
  sheet: boolean;
  trim?: boolean;
}

/** The page views' toggle: *Trim off* and *Full sheet*, one on at most. */
function ViewToggle({ view: chosen, choose, sheet, trim = true }: Views) {
  const t = useTranslations("printing");
  const hydrated = useHydrated();
  return (
    // biome-ignore lint/a11y/useSemanticElements: two joined buttons, not a form's fields
    <div className="view-toggle" role="group" aria-label={t("pageView")}>
      {(["trim", "sheet"] as const).map((view) => {
        const missing = view === "sheet" ? !sheet : !trim;
        return (
          <button
            key={view}
            type="button"
            className="tool-button ruler-button"
            aria-pressed={chosen === view}
            aria-label={t(view === "trim" ? "trimOff" : "fullSheet")}
            title={t(
              view === "trim" ? "trimOffTitle" : missing ? "fullSheetNone" : "fullSheetTitle",
            )}
            disabled={!hydrated || missing}
            onClick={() => choose(chosen === view ? "bleed" : view)}
          >
            {view === "trim" ? <TrimIcon /> : <SheetIcon />}
            <Label>{t(view === "trim" ? "trimShort" : "sheetShort")}</Label>
          </button>
        );
      })}
    </div>
  );
}

/** The page view chosen, remembered on this device. */
export function usePageView() {
  const [kept, setKept] = useState<PageView>("bleed");
  useEffect(() => {
    const stored = window.localStorage.getItem(VIEW_KEY);
    if (stored === "trim" || stored === "sheet") setKept(stored);
  }, []);
  const choose = (view: PageView) => {
    window.localStorage.setItem(VIEW_KEY, view);
    setKept(view);
  };
  return { kept, choose };
}

const VIEW_KEY = "st-page-view";

export function DesignerFoot({
  instance,
  views,
  onGrid,
}: {
  /** The designer whose grid and snapping these set; without one, *Snap* has nothing to move. */
  instance?: string;
  /** The grid as set, for what draws its own (a text page). */
  onGrid?: (grid: GridView) => void;
  /** The view toggle. Null: no toggle. */
  views?: Views | null;
}) {
  const t = useTranslations("printing");
  const hydrated = useHydrated();
  const [grid, setGridView] = useState<GridView | null>(null);
  // What's typed, while it isn't a size yet.
  const [typed, setTyped] = useState<string | null>(null);

  useEffect(() => {
    setGridView(readGrid(window.localStorage.getItem(GRID_KEY)));
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: onGrid is the parent's setter.
  useEffect(() => {
    if (!grid) return;
    window.localStorage.setItem(GRID_KEY, JSON.stringify(grid));
    onGrid?.(grid);
    if (!instance) return;
    let gone = false;
    void import("@scripturetips/designer/embed").then(({ setGrid, setSnap }) => {
      if (gone) return;
      setGrid(instance, grid.on ? gridMm(grid) : null);
      setSnap(instance, grid.snap);
    });
    return () => {
      gone = true;
    };
  }, [grid, instance]);

  // The grid goes with the footer.
  useEffect(
    () => () => {
      if (!instance) return;
      void import("@scripturetips/designer/embed").then(({ setGrid, setSnap }) => {
        setGrid(instance, null);
        setSnap(instance, false);
      });
    },
    [instance],
  );

  const view = grid ?? DEFAULT_GRID;
  const size = view.sizes[view.unit];
  return (
    <div className="preview-foot designer-foot">
      <div className="ruler-tools">
        {views ? <ViewToggle {...views} /> : null}
        <button
          type="button"
          className="tool-button ruler-button"
          aria-pressed={!!instance && view.snap}
          aria-label={t("snap")}
          title={t("snapTitle")}
          disabled={!hydrated || !grid || !instance}
          onClick={() => setGridView((g) => (g ? { ...g, snap: !g.snap } : g))}
        >
          <SnapIcon />
          <Label>{t("snapShort")}</Label>
        </button>
        <UnitToggle
          label={t("grid")}
          on={view.on}
          unit={view.unit}
          disabled={!hydrated || !grid}
          onToggle={() => setGridView((g) => (g ? { ...g, on: !g.on } : g))}
          onUnit={(unit) => {
            setTyped(null);
            setGridView((g) => (g ? { ...g, on: true, unit } : g));
          }}
        >
          <GridIcon />
          <Label>{t("gridShort")}</Label>
        </UnitToggle>
        {view.on ? (
          <label className="grid-size">
            <span className="visually-hidden">{t("gridSize")}</span>
            <input
              type="number"
              inputMode="decimal"
              min={GRID_MIN[view.unit]}
              step={GRID_STEP[view.unit]}
              value={typed ?? String(size)}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (
                  e.target.value.trim() !== "" &&
                  Number.isFinite(n) &&
                  n >= GRID_MIN[view.unit]
                ) {
                  setTyped(null);
                  setGridView((g) => (g ? { ...g, sizes: { ...g.sizes, [g.unit]: n } } : g));
                } else setTyped(e.target.value);
              }}
              onBlur={() => setTyped(null)}
            />
            <span aria-hidden="true">{view.unit}</span>
          </label>
        ) : null}
      </div>
    </div>
  );
}

/**
 * A word under a button's icon (the owner, 2026-12-11): a touch screen has no hovering to read
 * its title. Hidden from readers: the button has its name already.
 */
function Label({ children }: { children: string }) {
  return (
    <span className="tool-label" aria-hidden="true">
      {children}
    </span>
  );
}

/** The trim-off button's icon: a page's corners as crop marks cut them. */
function TrimIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 2v15h15M2 7h15v15" />
    </svg>
  );
}

/** The full-sheet button's icon: a page placed on a larger sheet. */
function SheetIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 3h16v18H4z" />
      <path d="M7 6h7v9H7z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** The snap button's icon: a magnet. */
function SnapIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0z" />
      <path d="M5 8h4M15 8h4" />
    </svg>
  );
}

/** The grid button's icon: a square of cells. */
function GridIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="1" />
      <path d="M9 3v18M15 3v18M3 9h18M3 15h18" strokeDasharray="2 1.5" />
    </svg>
  );
}
