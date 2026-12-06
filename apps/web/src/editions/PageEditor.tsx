"use client";

import { PAGE_LIMITS } from "@scripturetips/book/page";
import {
  type AssetChoice,
  type Design,
  type DesignerEngine,
  removeDesigner,
  sameDesign,
} from "@scripturetips/designer";
import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Doc } from "../documents/documents.ts";
import { useMediaQuery } from "../useMediaQuery.ts";
import type { PageDesign, PageDesignInfo, Placement, VersionView } from "./arrangement.ts";
import { DocumentPicker } from "./DocumentPicker.tsx";
import { bibleHost, chosen } from "./designerHost.ts";
import { useDesignerStrings } from "./designerStrings.ts";
import type { MeasureUnit } from "./measure.tsx";
import { PageDesigns } from "./PageDesigns.tsx";
import { asLayers, type PageFormat } from "./pageDesign.ts";

/** The one picture page being designed: the widget's instance (designer.md §7). */
const NAME = "bible-page";

/**
 * The design of one picture page (book-designer.md §3.2, §3.3, §6.6, docs/designer.md §6): the
 * designer widget's canvas in the build editor's main column, and its toolbox in the toolbox's
 * *Image* panel, with the templates and the release's page designs in its slot. Under 72rem,
 * where the tools open in modals over the page, the toolbox is under the page instead. Each of
 * the widget's commits is saved; undo and redo are the widget's own, for this visit to the page.
 *
 * A page designed with a single document opens as layers, and stays stored as it was until
 * something changes. The page places a version of one of the release's page designs (designer.md
 * §9): it says when that isn't the design's latest, and when other pages with the design differ,
 * offering to put them in step.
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
  /** The version the page places, if any. */
  version: VersionView | undefined;
  /** The release's page designs; null while they load. */
  designs: PageDesignInfo[] | null;
  releaseId: string;
  checkpointId: string;
  /** An insert's page's place in this checkpoint's book, from 1. */
  pageAt: (insert: string, page: number) => number | null;
  /** Save the page's design; null leaves it blank. */
  onSave: (design: Design | null) => void;
  onBack: () => void;
  /** Place one of the release's versions on the page. */
  onPlace: (version: string) => void;
  /** Place a version on every page with its design. */
  onSpread: (design: string, version: string) => void;
  onDeleteDesign: (design: string) => void;
  onCopyIn: (design: string) => void;
}) {
  const t = useTranslations("printing.pageEditor");
  const tp = useTranslations("printing");
  const strings = useDesignerStrings();
  const narrow = useMediaQuery("(max-width: 72rem)");
  const right = number % 2 === 1;
  const stored = useMemo(
    () => asLayers(design, format, inner, right),
    [design, format, inner, right],
  );
  const [engine, setEngine] = useState<DesignerEngine | null>(null);
  // How many layers the page has now, for asking before a template replaces them.
  const [count, setCount] = useState(stored.layers.length);
  // The document picker, open while the widget waits for a choice.
  const [picking, setPicking] = useState<((choice: AssetChoice | null) => void) | null>(null);
  const save = useRef(onSave);
  save.current = onSave;
  const first = useRef(stored);

  // The widget is set up once for the page (the editor is keyed by page), with the design as it
  // was opened; later changes from the server are loaded below.
  // biome-ignore lint/correctness/useExhaustiveDependencies: set up once; the words and the page don't change while it's open.
  useEffect(() => {
    let gone = false;
    let ends: (() => void)[] = [];
    let made: DesignerEngine | null = null;
    void Promise.all([
      import("@scripturetips/designer/embed"),
      import("@scripturetips/designer/elements"),
    ]).then(([{ configureDesigner }, elements]) => {
      if (gone) return;
      const engine = configureDesigner(NAME, {
        design: first.current,
        canvas: { width: format.width, height: format.height, unit: "mm" },
        limits: PAGE_LIMITS,
        pickAsset: () => new Promise((resolve) => setPicking(() => resolve)),
        host: bibleHost(elements, NAME, {
          format,
          inner,
          right,
          strings,
          unit,
          editing: true,
          textKinds: {
            heading: { label: t("addText.heading"), words: t("words.heading") },
            subheading: { label: t("addText.subheading"), words: t("words.subheading") },
            caption: { label: t("addText.caption"), words: t("words.caption") },
          },
          lowDpi: (dpi) => tp("designLowDpi", { dpi, min: 300 }),
          dpi: (dpi) => tp("designDpi", { dpi }),
        }),
      });
      made = engine;
      ends = [
        engine.onCommit(({ design }) => save.current(design.layers.length > 0 ? design : null)),
        engine.subscribe((s) => setCount(s.committed.layers.length)),
        () => elements.removeHost(NAME),
      ];
      setEngine(engine);
    });
    return () => {
      gone = true;
      // What's only shown is saved before the page goes.
      made?.flush();
      for (const end of ends) end();
      if (made) removeDesigner(NAME);
    };
  }, []);

  // A design changed by the server (another version placed, a refused save) is loaded; the echo
  // of a save made here is the design already committed.
  useEffect(() => {
    if (!engine || sameDesign(stored, engine.state.committed)) return;
    if (error) engine.revert(stored);
    else engine.setDesign(stored);
  }, [engine, stored, error]);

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
      {engine ? (
        <st-designer-toolbox instance={NAME}>
          <div className="page-host account-form">
            <PageDesigns
              empty={count === 0}
              page={format}
              releaseId={releaseId}
              designs={designs}
              current={version?.design ?? null}
              where={where}
              onApply={(next) => engine.apply(next)}
              onPlace={(v) => {
                engine.flush();
                onPlace(v);
              }}
              onDeleteDesign={onDeleteDesign}
              onCopyIn={(d) => {
                engine.flush();
                onCopyIn(d);
              }}
            />
          </div>
        </st-designer-toolbox>
      ) : (
        <p role="status">{tp("designLoading")}</p>
      )}
    </div>
  );

  return (
    <div className="page-editor">
      <div className="flip-bar">
        <button
          type="button"
          className="action-button secondary"
          onClick={() => {
            engine?.flush();
            onBack();
          }}
        >
          {t("back")}
        </button>
        <strong>{tp("designPage", { number })}</strong>
      </div>
      {engine ? <st-designer-canvas instance={NAME} /> : null}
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
      {picking ? (
        <DocumentPicker
          onClose={() => {
            picking(null);
            setPicking(null);
          }}
          onPick={(doc: Doc) => {
            picking(chosen(doc));
            setPicking(null);
          }}
        />
      ) : null}
    </div>
  );
}
