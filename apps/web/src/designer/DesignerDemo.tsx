"use client";

import type { Design } from "@scripturetips/designer";
import { useEffect, useState } from "react";
import { DesignerFoot } from "../editions/DesignerFoot.tsx";
import { DesignView } from "../editions/DesignView.tsx";
import type { PageFormat } from "../editions/pageDesign.ts";

const NAME = "designer-demo";

/** A picture drawn here, standing in for a document. */
const SAMPLE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#44c8f5"/><stop offset="1" stop-color="#0054a5"/></linearGradient></defs><rect width="1200" height="800" fill="url(#g)"/><circle cx="900" cy="250" r="120" fill="#fff6c8"/><path d="M0 650 L300 420 L520 600 L760 380 L1200 700 L1200 800 L0 800Z" fill="#1b5e3b"/></svg>',
)}`;

const START: Design = {
  version: 1,
  layers: [
    {
      type: "image",
      id: "l1",
      box: { x: 0.1, y: 0.2, w: 0.8, h: 0.45 },
      asset: "sample",
      assetPage: 1,
      fit: "fill",
      zoom: 1,
      focus: { x: 0.5, y: 0.5 },
    },
    {
      type: "text",
      id: "l2",
      box: { x: 0.1, y: 0.08, w: 0.8, h: 0.08 },
      text: "The land of promise",
      size: 20,
      align: "center",
      bold: true,
      italic: false,
      color: "#1d232a",
    },
  ],
};

/**
 * The widget's canvas and toolbox side by side over a page 148 mm by 210 mm, with a picture that
 * stands in for a document, and each commit listed as the host would save it.
 */
export function DesignerDemo() {
  const [commits, setCommits] = useState(0);
  useEffect(() => {
    let end = () => {};
    let gone = false;
    void import("@scripturetips/designer/embed").then(({ configureDesigner }) => {
      if (gone) return;
      const engine = configureDesigner(NAME, {
        design: START,
        canvas: { width: 148, height: 210, unit: "mm" },
        pickAsset: async () => ({ asset: "sample" }),
        host: {
          resolveAsset: async () => ({ url: SAMPLE, width: 1200, height: 800 }),
          describeAsset: async () => ({ name: "Sample landscape", thumbnail: SAMPLE, pages: 40 }),
          guides: () => [
            { kind: "margin", box: { x: 0.1, y: 0.07, w: 0.8, h: 0.86 } },
            // A 3 mm bleed round the page.
            {
              kind: "bleed",
              box: { x: -3 / 148, y: -3 / 210, w: 154 / 148, h: 216 / 210 },
            },
          ],
          textPresets: [
            { label: "Heading", icon: "heading", init: { text: "Heading", size: 20, bold: true } },
            {
              label: "Caption",
              icon: "caption",
              init: { text: "Caption", size: 9, box: { x: 0.1, y: 0.7, w: 0.8, h: 0.05 } },
            },
          ],
        },
      });
      end = engine.onCommit(() => setCommits((n) => n + 1));
    });
    return () => {
      gone = true;
      end();
    };
  }, []);
  return (
    <>
      <p role="status">Commits: {commits}</p>
      <st-designer instance={NAME} />
      <DesignerFoot instance={NAME} />
      <h2>A spread, as the flip view shows it</h2>
      {/* Bible printing's DesignView, each page its half (designer.md §5.1). */}
      <div className="flip-pages demo-spread">
        {(["left", "right"] as const).map((half) => (
          <div key={half} className="flip-page flip-page-picture" style={SPREAD_PAGE}>
            <DesignView design={SPREAD} format={SPREAD_FORMAT} half={half} />
          </div>
        ))}
      </div>
    </>
  );
}

/** A spread of two 148 × 210 mm pages with 3 mm bleed: words on each page and across the fold. */
const SPREAD_FORMAT: PageFormat = {
  width: 148,
  height: 210,
  bleed: 3,
  margins: { top: 20, bottom: 18, inner: 19, outer: 13 },
  fontSize: 9.5,
};
const SPREAD_PAGE = {
  aspectRatio: "148 / 210",
  width: "min(40%, 16rem)",
  display: "inline-block",
} as const;
const word = (id: string, text: string, x: number, y: number) => ({
  type: "text" as const,
  id,
  box: { x, y, w: 0.4, h: 0.1 },
  text,
  size: 20,
  align: "center" as const,
  bold: true,
  italic: false,
  color: "#0054a5",
});
const SPREAD: Design = {
  version: 1,
  layers: [
    word("a", "Left page", 0.05, 0.3),
    word("b", "Across the fold", 0.3, 0.5),
    word("c", "Right page", 0.55, 0.7),
  ],
};
