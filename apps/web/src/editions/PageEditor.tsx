"use client";

import { PAGE_LIMITS } from "@scripturetips/book/page";
import { checkDesign, type Design, sameDesign, withoutLayer } from "@scripturetips/designer";
import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { docName } from "../documents/documents.ts";
import { useMediaQuery } from "../useMediaQuery.ts";
import type { PageDesign, PageDesignInfo, Placement, VersionView } from "./arrangement.ts";
import type { MeasureUnit } from "./measure.tsx";
import { PageCanvas } from "./PageCanvas.tsx";
import { PageControls } from "./PageControls.tsx";
import { PageDesigns } from "./PageDesigns.tsx";
import { asLayers, type PageFormat } from "./pageDesign.ts";
import { useDocuments } from "./useDocuments.ts";

/**
 * The design of one picture page (book-designer.md §3.2, §3.3, §6.6): the page itself in the
 * build editor's main column, and its controls in the toolbox's *Image* panel. Under 72rem, where
 * the tools open in modals over the page, the controls are under the page instead.
 *
 * A page designed with a single document opens as the same elements, and stays stored as it was
 * until something changes.
 *
 * The page places a version of one of the release's page designs (docs/designer.md §9): it says
 * when that isn't the design's latest, and when other pages with the design differ, offering to
 * put them in step.
 */
export function PageEditor({
  design,
  format,
  inner,
  number,
  unit,
  slot,
  error,
  version,
  designs,
  releaseId,
  checkpointId,
  pageAt,
  onSave,
  onBack,
  onPlace,
  onSpread,
  onDeleteDesign,
  onCopyIn,
}: {
  /** The version the page places, if any. */
  version: VersionView | undefined;
  /** The release's page designs; null while they load. */
  designs: PageDesignInfo[] | null;
  releaseId: string;
  checkpointId: string;
  /** An insert's page's place in this checkpoint's book, from 1. */
  pageAt: (insert: string, page: number) => number | null;
  /** Place one of the release's versions on the page. */
  onPlace: (version: string) => void;
  /** Place a version on every page with its design. */
  onSpread: (design: string, version: string) => void;
  onDeleteDesign: (design: string) => void;
  onCopyIn: (design: string) => void;
  /** As stored; undefined for a page with none. */
  design: PageDesign | undefined;
  format: PageFormat;
  /** The inside margin as printed. */
  inner: number;
  /** The page's place in the book, from 1: odd ones are right-hand. */
  number: number;
  unit: MeasureUnit;
  /** The toolbox's *Image* panel. */
  slot: HTMLElement | null;
  error: string | null;
  /** Save the page's design; null leaves it blank. */
  onSave: (design: Design | null) => void;
  onBack: () => void;
}) {
  const t = useTranslations("printing.pageEditor");
  const tp = useTranslations("printing");
  const narrow = useMediaQuery("(max-width: 72rem)");
  const stored = useMemo(
    () => asLayers(design, format, inner, number % 2 === 1),
    [design, format, inner, number],
  );
  // What's shown but not yet saved: a drag, typing, a slider on its way.
  const [draft, setDraft] = useState<Design | null>(null);
  const shown = draft ?? stored;
  const [selected, setSelected] = useState<string | null>(null);
  const docs = useDocuments(
    shown.layers.flatMap((e) => (e.type === "image" && e.asset ? [e.asset] : [])),
  );

  const names: Record<string, string> = {};
  const counts = { image: 0, text: 0 };
  for (const e of shown.layers) {
    const n = ++counts[e.type];
    const doc = e.type === "image" && e.asset ? docs[e.asset] : null;
    const words =
      e.type === "text" ? e.text.trim().replace(/\s+/g, " ").slice(0, 40) : doc ? docName(doc) : "";
    names[e.id] = t(e.type === "image" ? "pictureName" : "textName", { number: n, words });
  }

  const where = (p: Placement): string => {
    const at = p.checkpoint === checkpointId ? pageAt(p.insert, p.page) : null;
    if (at !== null) return t("placedHere", { number: at });
    return t("placedElsewhere", {
      date: p.created
        ? new Date(p.created).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
        : "",
    });
  };
  // Not yet saved: nothing to offer about it.
  const saved = version && !version.id.startsWith("local:") ? version : undefined;
  const mine = saved ? designs?.find((d) => d.id === saved.design) : undefined;
  const others = mine?.placements.filter((p) => p.version !== saved?.id) ?? [];
  const toLatest = async () => {
    if (!mine) return;
    const sure = await confirmDialog({
      title: t("useLatestTitle"),
      message: t("useLatestMessage"),
      confirmLabel: t("useLatest"),
      cancelLabel: tp("cancel"),
      danger: true,
    });
    if (sure) onPlace(mine.latest.id);
  };
  const spread = async () => {
    if (!mine || !saved) return;
    const sure = await confirmDialog({
      title: t("spreadTitle"),
      message: t("spreadMessage", { pages: others.map(where).join("; ") }),
      confirmLabel: t("spread"),
      cancelLabel: tp("cancel"),
      danger: true,
    });
    if (sure) onSpread(mine.id, saved.id);
  };

  const commit = (next: Design) => {
    setDraft(null);
    if (sameDesign(next, stored)) return;
    const checked = checkDesign(next, PAGE_LIMITS);
    if (checked) onSave(checked.layers.length > 0 ? checked : null);
  };
  // Whatever is still only previewed is saved before the choice moves on: the field it was being
  // typed in goes away without a blur.
  const select = (id: string | null) => {
    if (draft) commit(draft);
    setSelected(id);
  };
  const remove = async (id: string) => {
    const sure = await confirmDialog({
      title: t("deleteTitle"),
      message: t("deleteMessage", { name: names[id] ?? "" }),
      confirmLabel: t("delete"),
      cancelLabel: tp("cancel"),
      danger: true,
    });
    if (!sure) return;
    setSelected(null);
    commit(withoutLayer(shown, id));
  };

  const controls = (
    <div className="arrange-design account-form">
      <h3>{tp("designHeading")}</h3>
      {saved && mine && !saved.latest ? (
        <div className="page-version">
          <p>{t("olderVersion")}</p>
          <button type="button" className="action-button secondary" onClick={() => void toLatest()}>
            {t("useLatest")}
          </button>
        </div>
      ) : null}
      {saved && mine && others.length > 0 ? (
        <div className="page-version">
          <p>{t("othersDiffer", { count: others.length })}</p>
          <button type="button" className="action-button secondary" onClick={() => void spread()}>
            {t("spread")}
          </button>
        </div>
      ) : null}
      <PageControls
        design={shown}
        page={format}
        unit={unit}
        docs={docs}
        names={names}
        selected={selected}
        onSelect={select}
        onPreview={setDraft}
        onCommit={commit}
        onDelete={(id) => void remove(id)}
      />
      <PageDesigns
        design={shown}
        page={format}
        releaseId={releaseId}
        designs={designs}
        current={version?.design ?? null}
        where={where}
        onApply={(next) => {
          setSelected(null);
          commit(next);
        }}
        onPlace={(v) => {
          setSelected(null);
          setDraft(null);
          onPlace(v);
        }}
        onDeleteDesign={onDeleteDesign}
        onCopyIn={(d) => {
          setSelected(null);
          setDraft(null);
          onCopyIn(d);
        }}
      />
    </div>
  );

  return (
    <div className="page-editor">
      <div className="flip-bar">
        <button
          type="button"
          className="action-button secondary"
          onClick={() => {
            if (draft) commit(draft);
            onBack();
          }}
        >
          {t("back")}
        </button>
        <strong>{tp("designPage", { number })}</strong>
      </div>
      <PageCanvas
        design={shown}
        page={format}
        selected={selected}
        names={names}
        onSelect={select}
        onPreview={setDraft}
        onCommit={commit}
        onDelete={(id) => void remove(id)}
      />
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      {narrow ? controls : null}
      {slot
        ? createPortal(
            narrow ? <p className="arrange-design-hint">{t("below")}</p> : controls,
            slot,
          )
        : null}
    </div>
  );
}
