"use client";

import type { Design } from "@scripturetips/designer";
import { useTranslations } from "next-intl";
import type { CSSProperties, ReactNode } from "react";
import { DesignView } from "./DesignView.tsx";
import type { PageFormat } from "./pageDesign.ts";

/** A page on a drawn sheet: where it prints, and what's on it. */
export interface SheetPage {
  /** Its place in the book, from 1. */
  number: number;
  x: number;
  y: number;
  /** The page being designed (or a half of the spread being designed). */
  current: "left" | "right" | true | false;
  /** A picture page's design, to draw; null for a text or blank page. */
  picture: { design: Design; half: "left" | "right" | undefined; open: () => void } | null;
  text: boolean;
  /** A text page's image, drawn where it prints. */
  image?: ReactNode;
}

/** A sheet side as the *Full sheet* view draws it. */
export interface SheetDrawn {
  width: number;
  height: number;
  caption: string;
  pages: SheetPage[];
}

/** The sheet's own shape, for `.page-sheet`. */
export const sheetStyle = (sheet: SheetDrawn): CSSProperties =>
  ({ "--sheet-ratio": sheet.width / sheet.height }) as CSSProperties;

/**
 * What's on a sheet side, in its box: each page where it prints, at its trim size, and a saddle
 * stitch's fold. With `editing`, the page being designed is left to the canvas over it.
 */
export function Sheet({
  sheet,
  format,
  live,
  editing = false,
}: {
  sheet: SheetDrawn;
  format: PageFormat;
  /** The design being edited, as last committed. */
  live: Design;
  editing?: boolean;
}) {
  const t = useTranslations("printing");
  const across = (mm: number) => `${(100 * mm) / sheet.width}%`;
  const down = (mm: number) => `${(100 * mm) / sheet.height}%`;
  return (
    <>
      {sheet.pages.map((page) => {
        if (page.current && editing) return null;
        const place = {
          left: across(page.x),
          top: down(page.y),
          width: across(format.width),
          height: down(format.height),
        };
        const name = t("sheetPage", { number: page.number });
        if (page.current)
          return (
            <span key={page.number} className="sheet-page compare-page" style={place}>
              <DesignView
                design={live}
                format={format}
                half={page.current === true ? undefined : page.current}
              />
            </span>
          );
        if (page.picture)
          return (
            <button
              key={page.number}
              type="button"
              className="sheet-page"
              style={place}
              aria-label={t("pageEditor.facingOpen", { number: page.number })}
              title={t("pageEditor.facingOpen", { number: page.number })}
              onClick={page.picture.open}
            >
              <span className="compare-page">
                <DesignView design={page.picture.design} format={format} half={page.picture.half} />
              </span>
            </button>
          );
        if (page.image)
          return (
            <span key={page.number} className="sheet-page compare-page sheet-text" style={place}>
              {page.image}
            </span>
          );
        return (
          <span key={page.number} className="sheet-page sheet-other" style={place}>
            <strong>{name}</strong>
            <small>{t(page.text ? "sheetText" : "pictureBlank")}</small>
          </span>
        );
      })}
      {sheet.pages.length > 1 ? (
        <span
          className="sheet-fold"
          aria-hidden="true"
          style={{
            left: across(sheet.pages[1]?.x ?? 0),
            top: down(sheet.pages[1]?.y ?? 0),
            height: down(format.height),
          }}
        />
      ) : null}
    </>
  );
}
