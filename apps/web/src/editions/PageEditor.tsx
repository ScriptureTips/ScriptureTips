"use client";

import { PAGE_LIMITS, toPage, toSpread } from "@scripturetips/book/page";
import {
  type AssetChoice,
  type Design,
  type DesignerEngine,
  removeDesigner,
  sameDesign,
} from "@scripturetips/designer";
import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { Doc } from "../documents/documents.ts";
import { useMediaQuery } from "../useMediaQuery.ts";
import type { PageDesign } from "./arrangement.ts";
import { DesignerFoot, type PageView } from "./DesignerFoot.tsx";
import { DesignView } from "./DesignView.tsx";
import { DocumentPicker } from "./DocumentPicker.tsx";
import { bibleHost, canvasWidth, chosen } from "./designerHost.ts";
import { useDesignerStrings } from "./designerStrings.ts";
import { InsertCard, useFlipBlock } from "./FlipView.tsx";
import type { GridView } from "./grid.ts";
import type { MeasureUnit } from "./measure.tsx";
import { setOpenDesigner } from "./openDesigner.ts";
import { PageTemplates } from "./PageTemplates.tsx";
import { asLayers, type PageFormat } from "./pageDesign.ts";
import { Sheet, type SheetDrawn, sheetStyle } from "./SheetDrawing.tsx";
import { TextGrid } from "./TextGrid.tsx";

/** The one picture page being designed: the widget's instance (designer.md §7). */
const NAME = "bible-page";

/** The page facing the one being designed: a picture page (choosing it designs it), text or blank. */
export type Facing = { readonly number: number } & (
  | {
      readonly kind: "picture";
      readonly design: Design;
      readonly half?: "left" | "right" | undefined;
      readonly onOpen: () => void;
    }
  /** A text page, as flipping through shows it: `at` the release's API, `text` the page's own. */
  | {
      readonly kind: "text";
      readonly at: string;
      readonly text: number;
      readonly query: string;
      /** Asks where pictures go after this page's leaf, as hovering it flipping through does. */
      readonly onInsert: () => void;
    }
  | { readonly kind: "blank"; readonly onInsert: () => void }
);

export function FacingText({
  at,
  text,
  query,
  number,
}: {
  at: string;
  text: number;
  query: string;
  number: number;
}) {
  const t = useTranslations("printing");
  const state = useFlipBlock(at, text, query);
  if (state === "failed") return <span role="alert">{t("flipFailed")}</span>;
  if (state !== "done") return <span role="status">{t("flipLoading")}</span>;
  // biome-ignore lint/performance/noImgElement: a private, per-user image the API serves.
  return <img src={`${at}/flip/${text}${query}`} alt={t("flipTextPage", { number })} />;
}

/**
 * The design of one picture page (book-designer.md §3.2, §3.3, §6.6, docs/designer.md §6): the
 * designer widget's canvas in the build editor's main column, and its toolbox in the toolbox's
 * *Image* panel, with the templates in its slot. Under 72rem, where the tools open in modals over
 * the page, the toolbox is under the page instead. Each of the widget's commits is saved; undo and
 * redo are the widget's own, for this visit to the page.
 *
 * A page designed with a single document opens as layers, and stays stored as it was until
 * something changes. With `readOnly` (a build pending: book-designer.md §8), it's shown faded and
 * can't be changed.
 *
 * The page facing it in the open book, text, blank or picture, is drawn beside it, read-only, at the
 * same scale and as far from it as printed (both inner bleeds, as across a spread's fold, §5.1);
 * choosing a picture page there designs it instead (the owner's design, 2026-12-10 and 12-11).
 */
export function PageEditor({
  design,
  history,
  format,
  inner,
  number,
  unit,
  slot,
  error,
  readOnly,
  spread,
  onSave,
  onMakeSpread,
  facing,
  sheets,
  kept,
  choose,
  onTextPaper,
}: {
  /** Undo and redo, at the right of the toolbox's bar under 72rem. */
  history?: ReactNode;
  /** The empty page before an insert's pictures: it prints on the text's paper. */
  onTextPaper?: boolean;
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
  /** The pages need generating again: shown, faded, but not changed. */
  readOnly: boolean;
  /**
   * The page as a spread's first page (designer.md §5.1): whether it is one, whether it and the
   * insert's next page face, that page's number in the book (null when the insert has none), and
   * whether it has a design of its own.
   */
  spread: {
    readonly on: boolean;
    readonly faces: boolean;
    readonly next: number | null;
    readonly nextDesigned: boolean;
  };
  /** Save the page's design; null leaves it blank. */
  onSave: (design: Design | null) => void;
  /** Make the page a spread with the next, or one page again, with its design converted. */
  onMakeSpread: (spread: boolean, design: Design) => void;
  /**
   * The sheet sides this page (a spread's two) prints on, for *Full sheet*; empty with no sheet
   * paper chosen.
   */
  sheets: SheetDrawn[];
  /** The page view chosen, which the arranging view keeps too, for the pages turned to. */
  kept: PageView;
  choose: (view: PageView) => void;
  /** The page facing this one in the open book, drawn beside it; null where none does. */
  facing: Facing | null;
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
  // The design as last committed, for the view of a spread's pages touching.
  const [live, setLive] = useState<Design>(stored);
  // The document picker, open while the widget waits for a choice.
  // The footer's grid, laid over the facing page too: only the canvas draws its own.
  const [grid, setGridShown] = useState<GridView | null>(null);
  const [picking, setPicking] = useState<((choice: AssetChoice | null) => void) | null>(null);
  // Sent to become a spread or one page again: nothing more is changed until the editor opens
  // again on the new canvas (or the change is refused).
  const [switching, setSwitching] = useState(false);
  const isSpread = spread.on;
  useEffect(() => {
    if (error) setSwitching(false);
  }, [error]);
  // The facing page is drawn beside this one where there's room (not on a phone), sized and placed
  // from the canvas's page as drawn.
  const phone = useMediaQuery("(max-width: 48rem)");
  // The page's view (the owner, 2026-12-10): with its bleed, at its trim size (facing pages
  // closed up, to see them as they meet), or on its sheet of paper.
  const view = kept === "sheet" && sheets.length === 0 ? "bleed" : kept;
  const touching = view === "trim";
  // One page is edited where it prints on its sheet; a spread's two print on sheets of their
  // own, drawn under its canvas.
  const onSheet = view === "sheet" && !spread.on ? sheets[0] : undefined;
  const placed = onSheet?.pages.find((p) => p.current);
  const besideOn = !phone && !spread.on && !onSheet;
  // A spread's canvas keeps the bleed at its fold, so its pages are shown touching under it.
  const boundOn = touching && spread.on;
  const measured = besideOn || boundOn;
  const canvasEl = useRef<HTMLElement>(null);
  const [drawn, setDrawn] = useState<{ width: number; height: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again once the canvas is there
  useLayoutEffect(() => {
    const host = canvasEl.current;
    if (!measured || !host) return;
    const measure = () => {
      const page = host.shadowRoot?.querySelector<HTMLElement>('[part="page"]');
      if (!page) return;
      const { width, height } = page.getBoundingClientRect();
      setDrawn((d) =>
        d && Math.abs(d.width - width) < 0.5 && Math.abs(d.height - height) < 0.5
          ? d
          : { width, height },
      );
    };
    const watch = new ResizeObserver(measure);
    watch.observe(host);
    measure();
    // The page is drawn in the widget's shadow root once its engine is ready.
    const page = host.shadowRoot?.querySelector<HTMLElement>('[part="page"]');
    if (page) watch.observe(page);
    return () => watch.disconnect();
  }, [measured, engine]);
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
        canvas: { width: canvasWidth(format, spread.on), height: format.height, unit: "mm" },
        limits: PAGE_LIMITS,
        pickAsset: () => new Promise((resolve) => setPicking(() => resolve)),
        host: bibleHost(elements, NAME, {
          format,
          inner,
          right,
          spread: spread.on,
          strings,
          unit,
          editing: true,
          textKinds: {
            heading: { label: t("addText.heading"), words: t("words.heading") },
            caption: { label: t("addText.caption"), words: t("words.caption") },
          },
          lowDpi: (dpi) => tp("designLowDpi", { dpi, min: 300 }),
          dpi: (dpi) => tp("designDpi", { dpi }),
        }),
      });
      made = engine;
      ends = [
        // A spread emptied is still a spread: saved with nothing on it, never as a blank page.
        engine.onCommit(({ design }) =>
          save.current(design.layers.length > 0 || isSpread ? design : null),
        ),
        engine.subscribe((s) => {
          setCount(s.committed.layers.length);
          setLive(s.committed);
        }),
        () => elements.removeHost(NAME),
        () => setOpenDesigner(null),
      ];
      setEngine(engine);
      setOpenDesigner(engine);
    });
    return () => {
      gone = true;
      // What's only shown is saved before the page goes.
      made?.flush();
      for (const end of ends) end();
      if (made) removeDesigner(NAME);
    };
  }, []);

  // A design changed by the server (a refused save, a build carrying it over) is loaded; the echo
  // of a save made here is the design already committed.
  useEffect(() => {
    if (!engine || sameDesign(stored, engine.state.committed)) return;
    if (error) engine.revert(stored);
    else engine.setDesign(stored);
  }, [engine, stored, error]);

  const pages = { first: number, second: spread.next ?? number + 1 };
  // What's only shown is saved, then the design goes over to its new canvas, and the editor
  // opens again on it (its undo history was of the other canvas).
  const makeSpread = async () => {
    if (!engine) return;
    const sure = await confirmDialog({
      title: t("twoPagesTitle"),
      message: spread.nextDesigned
        ? `${t("twoPagesMessage", pages)} ${t("twoPagesReplaces", pages)}`
        : t("twoPagesMessage", pages),
      confirmLabel: t("twoPages", pages),
      cancelLabel: tp("cancel"),
      danger: spread.nextDesigned,
    });
    if (!sure) return;
    engine.flush();
    setSwitching(true);
    onMakeSpread(true, toSpread(engine.state.committed, format.width, format.bleed));
  };
  const makePage = async () => {
    if (!engine) return;
    const sure = await confirmDialog({
      title: t("onePageTitle"),
      message: t("onePageMessage", pages),
      confirmLabel: t("onePage"),
      cancelLabel: tp("cancel"),
      danger: true,
    });
    if (!sure) return;
    engine.flush();
    setSwitching(true);
    onMakeSpread(false, toPage(engine.state.committed, format.width, format.bleed));
  };
  const spreadButtons = (
    <>
      {spread.on ? (
        <div className="page-version">
          <p>{t("spreadHere", pages)}</p>
          {spread.faces ? null : <p className="warning">{t("spreadSplit", pages)}</p>}
          <button type="button" className="action-button secondary" onClick={() => void makePage()}>
            {t("onePage")}
          </button>
        </div>
      ) : spread.faces && spread.next !== null ? (
        <div className="page-version">
          <button
            type="button"
            className="action-button secondary"
            onClick={() => void makeSpread()}
          >
            {t("twoPages", pages)}
          </button>
        </div>
      ) : null}
    </>
  );
  const toolbox = engine ? (
    <st-designer-toolbox instance={NAME} inert={switching} flyout={narrow}>
      {/* In the *Elements* tab, shown only with it. */}
      <div slot="elements" className="page-host account-form">
        <PageTemplates
          empty={count === 0}
          spread={spread.on}
          page={format}
          onApply={(next) => engine.apply(next)}
        />
      </div>
    </st-designer-toolbox>
  ) : (
    <p role="status">{tp("designLoading")}</p>
  );
  /** The design's controls: beside the page, in the toolbox pane. */
  const framed = (children: ReactNode) => (
    <div
      className="arrange-design account-form"
      data-pending={readOnly ? "" : undefined}
      inert={readOnly}
    >
      {children}
    </div>
  );

  return (
    <div className="page-editor">
      {/* Under 72rem the toolbox is a bar of tabs under the header, opening over the page, with
          undo and redo at its right (the owner, 2026-12-11). They stay usable while the pages
          need generating again, when the rest is read-only. */}
      {narrow ? (
        <div className="design-bar">
          {framed(toolbox)}
          {history}
        </div>
      ) : null}
      <div className="page-editor-body" data-pending={readOnly ? "" : undefined} inert={readOnly}>
        {/* Said beside the page, not asked each time (the owner, 2026-12-11): their choice. */}
        {onTextPaper ? <p className="warning">{t("backWarning")}</p> : null}
        {engine ? (
          <div
            className={
              onSheet
                ? "page-sheet"
                : `${
                    besideOn ? `page-pair facing-${right ? "left" : "right"}` : "page-single"
                  }${touching ? " touching" : ""}`
            }
            style={onSheet ? sheetStyle(onSheet) : undefined}
          >
            {besideOn ? (
              <div className="page-facing">
                {drawn && facing ? (
                  <FacingFrame
                    facing={facing}
                    label={t("facingOpen", { number: facing.number })}
                    disabled={switching}
                    style={{
                      width: drawn.width,
                      height: drawn.height,
                      // As far apart as printed, both pages' inner bleed (§5.1), unless closed up.
                      [right ? "marginRight" : "marginLeft"]: touching
                        ? 0
                        : (2 * format.bleed * drawn.width) / format.width,
                    }}
                  >
                    <span className="compare-page">
                      {facing.kind === "picture" ? (
                        <DesignView design={facing.design} format={format} half={facing.half} />
                      ) : facing.kind === "text" ? (
                        <FacingText
                          at={facing.at}
                          text={facing.text}
                          query={facing.query}
                          number={facing.number}
                        />
                      ) : (
                        tp("flipBlank")
                      )}
                      {grid?.on ? (
                        <TextGrid
                          grid={grid}
                          format={format}
                          inner={inner}
                          right={facing.number % 2 === 1}
                        />
                      ) : null}
                    </span>
                  </FacingFrame>
                ) : null}
              </div>
            ) : onSheet ? (
              <Sheet sheet={onSheet} format={format} live={live} editing />
            ) : null}
            <st-designer-canvas
              ref={canvasEl}
              inert={switching}
              instance={NAME}
              style={
                onSheet && placed
                  ? {
                      left: `${(100 * placed.x) / onSheet.width}%`,
                      top: `${(100 * placed.y) / onSheet.height}%`,
                      width: `${(100 * format.width) / onSheet.width}%`,
                    }
                  : spread.on
                    ? ({ "--st-designer-max-width": "72rem" } as CSSProperties)
                    : undefined
              }
            />
          </div>
        ) : null}
        {onSheet ? <p className="sheet-caption">{onSheet.caption}</p> : null}
        {/* Each page's number under it (the owner, 2026-12-11): the sheet's caption has them. */}
        {engine && !onSheet ? (
          <p className={`page-numbers${besideOn || spread.on ? " pair" : ""}`}>
            {(spread.on
              ? [number, spread.next]
              : !besideOn
                ? [number]
                : right
                  ? [facing?.number ?? null, number]
                  : [number, facing?.number ?? null]
            ).map((n, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: left and right, always in this order.
              <span key={i}>
                <span
                  style={drawn ? { width: spread.on ? drawn.width / 2 : drawn.width } : undefined}
                >
                  {n === null ? "" : tp("designPage", { number: n })}
                </span>
              </span>
            ))}
          </p>
        ) : null}
        {engine ? (
          <DesignerFoot
            instance={NAME}
            views={{ view, choose, sheet: sheets.length > 0 }}
            onGrid={setGridShown}
          />
        ) : null}
        {engine && view === "sheet" && spread.on ? (
          <div className="spread-sheets">
            {sheets.map((sheet) => (
              <figure key={sheet.caption}>
                <div className="page-sheet" style={sheetStyle(sheet)}>
                  <Sheet sheet={sheet} format={format} live={live} />
                </div>
                <figcaption className="sheet-caption">{sheet.caption}</figcaption>
              </figure>
            ))}
          </div>
        ) : null}
        {engine && boundOn && drawn ? (
          <figure className="page-bound">
            <div role="img" aria-label={t("bound", pages)}>
              {(["left", "right"] as const).map((half) => (
                <span
                  key={half}
                  className="compare-page"
                  style={{
                    width: (drawn.width * format.width) / canvasWidth(format, true),
                    height: drawn.height,
                  }}
                >
                  <DesignView design={live} format={format} half={half} />
                </span>
              ))}
            </div>
            <figcaption>{t("bound", pages)}</figcaption>
          </figure>
        ) : null}
        {error ? (
          <p role="alert" className="error">
            {error}
          </p>
        ) : null}
        {narrow ? framed(spreadButtons) : null}
        {slot
          ? createPortal(
              narrow ? (
                <p className="arrange-design-hint">{t("below")}</p>
              ) : (
                framed(
                  <>
                    {spreadButtons}
                    {toolbox}
                  </>,
                )
              ),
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
    </div>
  );
}

/** The facing page's frame: a button where choosing it designs it. */
function FacingFrame({
  facing,
  label,
  disabled,
  style,
  children,
}: {
  facing: Facing;
  label: string;
  disabled: boolean;
  style: CSSProperties;
  children: ReactNode;
}) {
  return facing.kind === "picture" ? (
    <button
      type="button"
      className="page-facing-page"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={facing.onOpen}
      style={style}
    >
      {children}
    </button>
  ) : (
    <div className="page-facing-page still" style={style}>
      {children}
      {/* Hovered, the page offers to add pictures after it, as flipping through does. */}
      <InsertCard onInsert={facing.onInsert} />
    </div>
  );
}
