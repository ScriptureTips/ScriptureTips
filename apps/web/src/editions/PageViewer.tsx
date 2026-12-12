"use client";

import type { Design } from "@scripturetips/designer";
import type { ComponentProps } from "react";
import { DesignerFoot, type PageView } from "./DesignerFoot.tsx";
import { FlipView } from "./FlipView.tsx";
import type { GridView } from "./grid.ts";
import { Sheet, type SheetDrawn, sheetStyle } from "./SheetDrawing.tsx";
import type { ViewerLayout } from "./viewer.ts";

/**
 * The page viewer while nothing is designed (the owner, 2026-12-12): two facing pages, or one on
 * its sheet, with the page designer's footer under either, so the views and the grid are in one
 * place whatever page is turned to. *Snap* has nothing to move here; *Trim off* nothing to close
 * up between facing pages. A picture page is designed in `PageEditor`, with the same footer.
 */
export function PageViewer({
  layout,
  sheets,
  flip,
  views,
  onGrid,
}: {
  layout: ViewerLayout;
  /** The sheet the page falls on, for the "sheet" layout. */
  sheets: SheetDrawn[];
  flip: ComponentProps<typeof FlipView>;
  views: { view: PageView; choose: (view: PageView) => void; sheet: boolean };
  onGrid: (grid: GridView) => void;
}) {
  return (
    <div className="page-editor page-viewer">
      {layout === "sheet" ? (
        sheets.map((sheet) => (
          <div key={sheet.caption}>
            <div className="page-sheet" style={sheetStyle(sheet)}>
              <Sheet
                sheet={sheet}
                format={flip.format}
                live={{ version: 1, layers: [] } as unknown as Design}
              />
            </div>
            <p className="sheet-caption">{sheet.caption}</p>
          </div>
        ))
      ) : (
        <FlipView {...flip} />
      )}
      <DesignerFoot views={{ ...views, trim: layout === "sheet" }} onGrid={onGrid} />
    </div>
  );
}
