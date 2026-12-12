/** The page designer's grid as the footer sets it (DesignerFoot.tsx). */

import { UNITS, type Unit } from "./buildEditor.ts";

/** The grid as this device remembers it: on or off, its unit, and its size in each unit. */
export interface GridView {
  readonly on: boolean;
  readonly unit: Unit;
  readonly sizes: Readonly<Record<Unit, number>>;
  /** Layers snap to the grid (while it shows) and to each other as they're dragged. */
  readonly snap: boolean;
}

export const DEFAULT_GRID: GridView = {
  on: false,
  unit: "mm",
  sizes: { mm: 10, in: 0.25, pt: 36 },
  snap: false,
};
/** The smallest grid in each unit (about a millimeter), and the size field's step. */
export const GRID_MIN: Record<Unit, number> = { mm: 1, in: 0.05, pt: 3 };
export const GRID_STEP: Record<Unit, number> = { mm: 1, in: 0.05, pt: 1 };
/** Millimeters in one of each unit. */
const MM: Record<Unit, number> = { mm: 1, in: 25.4, pt: 25.4 / 72 };

/** Where this device keeps it. */
export const GRID_KEY = "scripturetips.designer-grid";

/** A remembered grid, anything wrong in it taken from the default. */
export function readGrid(raw: string | null): GridView {
  let v: unknown = null;
  try {
    v = raw ? JSON.parse(raw) : null;
  } catch {
    v = null;
  }
  if (!v || typeof v !== "object") return DEFAULT_GRID;
  const o = v as Record<string, unknown>;
  const given = (o["sizes"] ?? {}) as Record<string, unknown>;
  const sizes = Object.fromEntries(
    UNITS.map((u) => {
      const n = given[u];
      return [
        u,
        typeof n === "number" && Number.isFinite(n) && n >= GRID_MIN[u] ? n : DEFAULT_GRID.sizes[u],
      ];
    }),
  ) as Record<Unit, number>;
  return {
    on: o["on"] === true,
    unit: UNITS.includes(o["unit"] as Unit) ? (o["unit"] as Unit) : DEFAULT_GRID.unit,
    sizes,
    snap: o["snap"] === true,
  };
}

/** A grid's cell in mm. */
export const gridMm = (grid: GridView): number => grid.sizes[grid.unit] * MM[grid.unit];
