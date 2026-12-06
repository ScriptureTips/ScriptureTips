"use client";

import {
  type Design,
  drawnPicture,
  type ImageLayer,
  type Layer,
  type TextLayer,
} from "@scripturetips/designer";
import { useTranslations } from "next-intl";
import { type CSSProperties, useState } from "react";
import { DocumentPageImage } from "../documents/PageImage.tsx";
import { type PageFormat, PT_MM } from "./pageDesign.ts";
import { useDocuments } from "./useDocuments.ts";

/**
 * A page's elements drawn as stamp.typ prints them, in a box of the trimmed page's shape that is a
 * CSS size container (`.page-art-container`): text is sized against its width, in lines 1.2 of its
 * size apart, the first baseline 0.9 of it below its box's top, never clipped or hyphenated
 * (globals.css `.page-text`). The book's font (Gentium) isn't served by the web app, so without it
 * on the device another serif stands in and lines may wrap a little differently in print.
 */

export const boxStyle = (e: Pick<Layer, "box">): CSSProperties => ({
  left: `${e.box.x * 100}%`,
  top: `${e.box.y * 100}%`,
  width: `${e.box.w * 100}%`,
  height: `${e.box.h * 100}%`,
});

function TextArt({ element, page }: { element: TextLayer; page: PageFormat }) {
  return (
    <span
      className="page-text"
      data-justify={element.align === "justify" ? "" : undefined}
      style={{
        fontSize: `${((element.size * PT_MM) / page.width) * 100}cqw`,
        textAlign: element.align,
        fontWeight: element.bold ? 700 : 400,
        fontStyle: element.italic ? "italic" : "normal",
        color: element.color,
      }}
    >
      {element.text}
    </span>
  );
}

function PictureArt({ element, page }: { element: ImageLayer; page: PageFormat }) {
  const t = useTranslations("printing.pageEditor");
  // The shown image's pixels, for its shape; its document and page, so a change isn't drawn with
  // the last one's.
  const of = `${element.asset}:${element.assetPage}`;
  const [source, setSource] = useState<{ of: string; width: number; height: number } | null>(null);
  if (!element.asset) return <span className="page-frame-empty">{t("noPicture")}</span>;
  // The box as it is: one at the page's edge is carried into the bleed only in print.
  const frame = { width: element.box.w * page.width, height: element.box.h * page.height };
  const drawn = source?.of === of ? drawnPicture(frame, source, element) : null;
  return (
    <span className="page-frame">
      <DocumentPageImage
        key={of}
        id={element.asset}
        page={element.assetPage}
        onSize={(size) => setSource({ of, ...size })}
        style={
          drawn
            ? {
                position: "absolute",
                left: `${(drawn.x / frame.width) * 100}%`,
                top: `${(drawn.y / frame.height) * 100}%`,
                width: `${(drawn.width / frame.width) * 100}%`,
                height: `${(drawn.height / frame.height) * 100}%`,
                maxWidth: "none",
                objectFit: "fill",
              }
            : {
                width: "100%",
                height: "100%",
                objectFit: element.fit === "fill" ? "cover" : "contain",
              }
        }
      />
    </span>
  );
}

/** What one element shows, filling its box. */
export function ElementArt({ element, page }: { element: Layer; page: PageFormat }) {
  return element.type === "text" ? (
    <TextArt element={element} page={page} />
  ) : (
    <PictureArt element={element} page={page} />
  );
}

/** The credit lines the page's library pictures ask for, at its foot as stamp.typ prints them. */
export function PageCredits({ design, page }: { design: Design; page: PageFormat }) {
  const docs = useDocuments(
    design.layers.flatMap((e) => (e.type === "image" && e.asset ? [e.asset] : [])),
  );
  const lines = new Set(
    design.layers.flatMap((e) => {
      const doc = e.type === "image" && e.asset ? docs[e.asset] : null;
      return doc?.library && doc.rights === "licensed" && doc.credit ? [doc.credit] : [];
    }),
  );
  if (lines.size === 0) return null;
  return (
    <span
      className="page-credits"
      style={{
        left: "50%",
        transform: "translateX(-50%)",
        bottom: `${(4 / page.height) * 100}%`,
        fontSize: `${((6 * PT_MM) / page.width) * 100}cqw`,
      }}
    >
      {[...lines].join(" · ")}
    </span>
  );
}

/** A whole page's elements, back to front, to be looked at only (the flip view). */
export function ElementsView({ design, page }: { design: Design; page: PageFormat }) {
  return (
    <div className="page-art-container page-art">
      {design.layers.map((e) => (
        <div key={e.id} className="page-element" style={boxStyle(e)}>
          <ElementArt element={e} page={page} />
        </div>
      ))}
      <PageCredits design={design} page={page} />
    </div>
  );
}
