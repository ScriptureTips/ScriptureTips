"use client";

import { useTranslations } from "next-intl";
import {
  type ArrangementState,
  BACK_PAGE,
  insertPageNumbers,
  isDesigned,
  shownOn,
  spreadOn,
} from "./arrangement.ts";
import { DesignView } from "./DesignView.tsx";
import type { PictureSelection } from "./FlipView.tsx";
import { asLayers, type PageFormat } from "./pageDesign.ts";

/**
 * The *Images* tool's list (the owner's design, 2026-12-10): a card for each leaf of pictures,
 * holding its front and back, drawn as printed, blank where there's nothing, and a **+** card that
 * adds a leaf. Choosing a side opens that page in the *Image* tool. A spread shows its half on
 * each of the two sides it covers.
 */
export function PictureList({
  state,
  format,
  inner,
  selected,
  busy,
  onSelect,
  onAdd,
}: {
  state: ArrangementState;
  format: PageFormat;
  /** The inside margin as printed (a perfect binding's is widened). */
  inner: number;
  selected: PictureSelection | null;
  busy: boolean;
  onSelect: (page: PictureSelection) => void;
  onAdd: () => void;
}) {
  const t = useTranslations("printing");
  const shown = state.arrangement.inserts.flatMap((insert) => {
    const leaves = new Map<number, { page: number; at: number }[]>();
    for (const pg of insertPageNumbers(state.plan, insert.id)) {
      // The empty page before the pictures is text paper: not a picture page's card.
      if (pg.page === BACK_PAGE) continue;
      const leaf = Math.floor(pg.page / 2);
      leaves.set(leaf, [...(leaves.get(leaf) ?? []), pg]);
    }
    return [...leaves].map(([leaf, pages]) => ({
      key: `${insert.id}-${leaf}`,
      // A saddle stitch's folded sheet brings a second leaf, away from the insert.
      caption:
        state.plan.binding === "saddle" && 2 * leaf >= (state.plan.insertPages[insert.id] ?? 0) / 2
          ? t("pictureHalf")
          : t("pictureAfter", { page: insert.after }),
      sides: pages.map((pg) => {
        const part = spreadOn(state, insert.id, pg.page);
        const design = shownOn(state, insert.id, pg.page);
        return {
          key: String(pg.page),
          label: t("designPage", { number: pg.at }),
          half: part?.half,
          designed: isDesigned(design),
          design: asLayers(design, format, inner, pg.at % 2 === 1),
          // Either half of a spread is its first page's design.
          open: { insert: insert.id, page: part?.first ?? pg.page },
          chosen:
            selected?.insert === insert.id &&
            (part
              ? selected.page === part.first || selected.page === part.first + 1
              : selected.page === pg.page),
        };
      }),
    }));
  });
  return (
    <section aria-label={t("picturePages")}>
      {shown.length === 0 ? <p>{t("pictureNone")}</p> : null}
      <ul className="picture-pages">
        {shown.map((leaf) => (
          <li key={leaf.key} className="picture-leaf">
            <ul aria-label={leaf.caption}>
              {leaf.sides.map((side) => (
                <li key={side.key}>
                  <button
                    type="button"
                    className="picture-card"
                    aria-pressed={side.chosen}
                    data-designed={side.designed ? "" : undefined}
                    onClick={() => onSelect(side.open)}
                  >
                    <span
                      className="compare-page"
                      style={{ aspectRatio: `${format.width} / ${format.height}` }}
                    >
                      <DesignView design={side.design} format={format} half={side.half} />
                    </span>
                    <strong>{side.label}</strong>
                    {side.designed ? null : <small>{t("pictureBlank")}</small>}
                  </button>
                </li>
              ))}
            </ul>
            <p>{leaf.caption}</p>
          </li>
        ))}
        <li className="picture-add-card">
          <button
            type="button"
            className="edition-card edition-card-new"
            aria-haspopup="dialog"
            aria-label={t("arrangeAddTitle")}
            title={t("arrangeAddTitle")}
            disabled={busy}
            onClick={onAdd}
          >
            +
          </button>
        </li>
      </ul>
    </section>
  );
}
