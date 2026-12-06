"use client";

import type { Design } from "@scripturetips/designer";
import { useEffect, useRef, useState } from "react";
import { bibleHost, canvasWidth } from "./designerHost.ts";
import { useDesignerStrings } from "./designerStrings.ts";
import type { PageFormat } from "./pageDesign.ts";

/** The instances the flip view's pages and spreads are drawn by: only their hosts, no engine. */
const NAMES = { page: "bible-view", spread: "bible-view-spread" } as const;
/** The page size each host was last set up for. */
const hostFor = new Map<string, string>();

/**
 * A picture page's layers drawn as printed, read-only (`<st-designer-view>`, docs/designer.md
 * §7): the flip view's page. Its pictures and credits come from Bible printing's host. A page of
 * a spread (§5.1) shows its half: the spread drawn whole, the page's part of it in view.
 */
export function DesignView({
  design,
  format,
  half,
}: {
  design: Design;
  format: PageFormat;
  half?: "left" | "right" | undefined;
}) {
  const spread = !!half;
  const NAME = spread ? NAMES.spread : NAMES.page;
  const width = canvasWidth(format, spread);
  const strings = useDesignerStrings();
  const view = useRef<HTMLElement & { design?: Design; canvas?: object }>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let gone = false;
    void import("@scripturetips/designer/elements").then((elements) => {
      if (gone) return;
      const key = JSON.stringify(format);
      if (hostFor.get(NAME) !== key) {
        hostFor.set(NAME, key);
        elements.setHost(
          NAME,
          bibleHost(elements, NAME, {
            format,
            inner: format.margins.inner,
            right: true,
            spread,
            strings,
            unit: "mm",
            editing: false,
            textKinds: {
              heading: { label: "", words: "" },
              subheading: { label: "", words: "" },
              caption: { label: "", words: "" },
            },
            lowDpi: String,
            dpi: String,
          }),
        );
      }
      setReady(true);
    });
    return () => {
      gone = true;
    };
  }, [NAME, format, spread, strings]);
  useEffect(() => {
    const el = view.current;
    if (!ready || !el) return;
    el.design = design;
    el.canvas = { width, height: format.height, unit: "mm" };
  }, [ready, design, format, width]);
  if (!ready) return null;
  const shown = <st-designer-view ref={view} instance={NAME} className="design-view" />;
  if (!half) return shown;
  // The page is the spread's left part, or its right part from the right page's trim edge.
  const offset = half === "left" ? 0 : (format.width + 2 * format.bleed) / format.width;
  return (
    <div
      className="design-half"
      style={{ width: `${(width / format.width) * 100}%`, left: `${-offset * 100}%` }}
    >
      {shown}
    </div>
  );
}
