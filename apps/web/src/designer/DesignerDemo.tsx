"use client";

import type { Design } from "@scripturetips/designer";
import { useEffect, useState } from "react";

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
          describeAsset: async () => ({ name: "Sample landscape", thumbnail: SAMPLE }),
          guides: () => [{ kind: "margin", box: { x: 0.1, y: 0.07, w: 0.8, h: 0.86 } }],
          textPresets: [
            { label: "Heading", init: { text: "Heading", size: 20, bold: true } },
            {
              label: "Caption",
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
    </>
  );
}
