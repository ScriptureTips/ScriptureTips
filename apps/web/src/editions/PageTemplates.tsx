"use client";

import { PAGE_TEMPLATES, TEMPLATE_WIDTH } from "@scripturetips/book/page";
import type { Design } from "@scripturetips/designer";
import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { copyForPage, type PageFormat } from "./pageDesign.ts";

/**
 * Starting a page from ScriptureTips' templates (docs/designer.md §9): a square card for each,
 * its icon drawn from the template itself. Over a page with anything on it, it asks first. A
 * spread isn't offered them (they're made for one page).
 */
export function PageTemplates({
  empty,
  spread,
  page,
  onApply,
}: {
  /** The page has nothing on it now. */
  empty: boolean;
  /** The page is a spread: the templates, made for one page, aren't offered. */
  spread: boolean;
  page: PageFormat;
  /** A template's copy, to save as this page's design. */
  onApply: (design: Design) => void;
}) {
  const t = useTranslations("printing.pageEditor");
  const tp = useTranslations("printing");
  const heading = useId();

  /** Over a page with anything on it, asks first. */
  const replaceOk = async () =>
    empty ||
    confirmDialog({
      title: t("replaceTitle"),
      message: t("replaceMessage"),
      confirmLabel: t("replace"),
      cancelLabel: tp("cancel"),
      danger: true,
    });

  return (
    <section className="page-templates" aria-labelledby={heading} hidden={spread}>
      <h3 id={heading}>{t("templatesHeading")}</h3>
      <div className="template-cards">
        {PAGE_TEMPLATES.map((template) => (
          <button
            key={template.id}
            type="button"
            className="template-card"
            onClick={async () => {
              if (await replaceOk())
                onApply(copyForPage(template.design, TEMPLATE_WIDTH, page.width));
            }}
          >
            <TemplateIcon design={template.design} page={page} />
            <span>{t(`templates.${template.id}`)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * A template as a small page: its picture frames as framed landscapes, its text as a bar for each
 * line's place (thicker for a heading), aligned as it is, white where the text is white.
 */
function TemplateIcon({ design, page }: { design: Design; page: PageFormat }) {
  const width = 100;
  const height = (width * page.height) / page.width;
  return (
    <svg
      className="template-icon"
      viewBox={`-2 -2 ${width + 4} ${height + 4}`}
      aria-hidden="true"
      focusable="false"
    >
      <rect className="template-page" x="0" y="0" width={width} height={height} rx="2" />
      {design.layers.map((layer) => {
        const x = layer.box.x * width;
        const y = layer.box.y * height;
        const w = layer.box.w * width;
        const h = layer.box.h * height;
        if (layer.type === "image")
          return (
            <g key={layer.id} className="template-picture">
              <rect x={x} y={y} width={w} height={h} />
              <circle cx={x + w * 0.72} cy={y + h * 0.3} r={Math.min(w, h) * 0.1} />
              <path
                d={`M${x} ${y + h * 0.85} L${x + w * 0.3} ${y + h * 0.5} L${x + w * 0.5} ${y + h * 0.7} L${x + w * 0.68} ${y + h * 0.55} L${x + w} ${y + h * 0.85} V${y + h} H${x} Z`}
              />
            </g>
          );
        if (layer.type === "border")
          return (
            <rect
              key={layer.id}
              className="template-border"
              x={x}
              y={y}
              width={w}
              height={h}
              style={{ stroke: layer.color }}
            />
          );
        // A bar half the frame wide, as tall as the text is big, where the alignment puts it.
        const bar = Math.min(Math.max(layer.size / 4, 2), h * 0.8);
        const long = w * (layer.size >= 20 ? 0.7 : 0.5);
        const left =
          layer.align === "left" || layer.align === "justify"
            ? x
            : layer.align === "right"
              ? x + w - long
              : x + (w - long) / 2;
        return (
          <rect
            key={layer.id}
            className={
              layer.color.toLowerCase() === "#ffffff" ? "template-text light" : "template-text"
            }
            x={left}
            y={y + (h - bar) / 2}
            width={long}
            height={bar}
            rx={bar / 2}
          />
        );
      })}
    </svg>
  );
}
