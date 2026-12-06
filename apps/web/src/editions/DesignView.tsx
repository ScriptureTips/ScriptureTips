"use client";

import type { Design } from "@scripturetips/designer";
import { useEffect, useRef, useState } from "react";
import { bibleHost } from "./designerHost.ts";
import { useDesignerStrings } from "./designerStrings.ts";
import type { PageFormat } from "./pageDesign.ts";

/** The instance the flip view's pages are drawn by: only its host, no engine. */
const NAME = "bible-view";
/** The page size the host was last set up for. */
let hostFor = "";

/**
 * A picture page's layers drawn as printed, read-only (`<st-designer-view>`, docs/designer.md
 * §7): the flip view's page. Its pictures and credits come from Bible printing's host.
 */
export function DesignView({ design, format }: { design: Design; format: PageFormat }) {
  const strings = useDesignerStrings();
  const view = useRef<HTMLElement & { design?: Design; canvas?: object }>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let gone = false;
    void import("@scripturetips/designer/elements").then((elements) => {
      if (gone) return;
      const key = JSON.stringify(format);
      if (hostFor !== key) {
        hostFor = key;
        elements.setHost(
          NAME,
          bibleHost(elements, NAME, {
            format,
            inner: format.margins.inner,
            right: true,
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
  }, [format, strings]);
  useEffect(() => {
    const el = view.current;
    if (!ready || !el) return;
    el.design = design;
    el.canvas = { width: format.width, height: format.height, unit: "mm" };
  }, [ready, design, format]);
  return ready ? <st-designer-view ref={view} instance={NAME} className="design-view" /> : null;
}
