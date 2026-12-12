import { gridZones } from "@scripturetips/designer";
import { type GridView, gridMm } from "./grid.ts";
import type { PageFormat } from "./pageDesign.ts";

/**
 * The designer's grid over a page the canvas isn't drawing (a text page, or the one facing the
 * page being designed), laid as the canvas lays it (`gridZones`): counted from
 * the margins, a right-hand page's inner one at its left. Nothing there can be moved, so it's only
 * to look at, for lining a facing picture up with the text (the owner, 2026-12-12).
 */
export function TextGrid({
  grid,
  format,
  inner,
  right,
}: {
  grid: GridView;
  format: PageFormat;
  inner: number;
  right: boolean;
}) {
  const { width, height, margins } = format;
  const box = {
    x: (right ? inner : margins.outer) / width,
    y: margins.top / height,
    w: (width - inner - margins.outer) / width,
    h: (height - margins.top - margins.bottom) / height,
  };
  const pct = (v: number) => `${v * 100}%`;
  return (
    <span className="text-grid" aria-hidden="true">
      {gridZones([{ kind: "margin", box }], { width, height }, gridMm(grid)).map((zone) => [
        ...zone.x.map((at) => (
          <span
            key={`x${at}`}
            data-axis="x"
            style={{ left: pct(at), top: pct(zone.box.y), height: pct(zone.box.h) }}
          />
        )),
        ...zone.y.map((at) => (
          <span
            key={`y${at}`}
            data-axis="y"
            style={{ top: pct(at), left: pct(zone.box.x), width: pct(zone.box.w) }}
          />
        )),
      ])}
    </span>
  );
}
