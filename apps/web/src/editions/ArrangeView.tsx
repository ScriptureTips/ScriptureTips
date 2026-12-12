"use client";

import { same } from "@scripturetips/book";
import { spreadFaces } from "@scripturetips/book/page";
import type { Design } from "@scripturetips/designer";
import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { type ReactElement, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { HelpTip } from "../ui/HelpTip.tsx";
import { Notice } from "../ui/Notice.tsx";
import { useMediaQuery } from "../useMediaQuery.ts";
import type { Build } from "./api.ts";
import {
  type Arrangement,
  type ArrangementState,
  BACK_PAGE,
  bookletPages,
  bookletVerses,
  bookStarts,
  boundaryAfterBookPage,
  DEFAULT_PICTURE_PAPER,
  designOn,
  type Flipping,
  forSpreads,
  inBooklet,
  insertPageNumbers,
  isDesigned,
  type LeafInsert,
  leafHolding,
  newInsertId,
  oppositeIndex,
  PAPER_GSM,
  type PageDesign,
  PICTURE_PAPERS,
  type PlannedBooklet,
  partVerses,
  shelfOf,
  shownOn,
  spreadOn,
  withBookletSize,
  withDesign,
  withInsert,
} from "./arrangement.ts";
import { type Comparison, useKeepMine } from "./askKeepMine.tsx";
import { usePageView } from "./DesignerFoot.tsx";
import { FlipJumps, flipQuery, type PictureSelection } from "./FlipView.tsx";
import type { GridView } from "./grid.ts";
import { arrangementLines } from "./keepCompare.ts";
import type { MeasureUnit } from "./measure.tsx";
import { type Facing, FacingText, PageEditor } from "./PageEditor.tsx";
import { PageViewer } from "./PageViewer.tsx";
import { asLayers } from "./pageDesign.ts";
import type { SheetDrawn, SheetPage } from "./SheetDrawing.tsx";
import { BookIcon, PageSkeleton, Thumbnail } from "./ShelfArt.tsx";
import { sheetSide } from "./sheetView.ts";
import { TextGrid } from "./TextGrid.tsx";
import { designAt, shownAt, turn, type ViewerLayout, type ViewerPage } from "./viewer.ts";

/** How *Add pictures* was asked for: a page to give, a place between books, or in a booklet. */
type Adding =
  | { kind: "page" }
  | { kind: "at"; after: number; ahead?: string | undefined }
  | { kind: "booklet"; booklet: PlannedBooklet };

/**
 * Arranging a built print (book-designer.md §6.6), in the build editor's main column: the
 * booklets, and the leaves of pictures inserted between the text's pages, each with its paper.
 * Each change is saved at once (the server works out the plan); *Make the PDFs* then makes the
 * print again with it (the toolbox's *Generate pages*). While the pages need generating again
 * (`readOnly`), it's shown as the last build left it, faded, and nothing can be changed.
 */
export function ArrangeView({
  tools,
  menu,
  onBack,
  onCounts,
  onVerses,
  flipping: place,
  onFlipping,
  flipSlot,
  api,
  build,
  readOnly,
  onChanged,
  designSlot,
  selected,
  onSelect,
  sync,
  onElsewhere,
  designing,
  unit,
  rebuild,
}: {
  /** The first and last verse on the pages being flipped through ("Genesis 1:1"). */
  onVerses: (first: string | null, last: string | null) => void;
  /** The book's pages and picture pages as arranged, for the *Arrange* totals. */
  onCounts: (counts: { pages: number; text: number; pictures: number }) => void;
  /** Before the header's title: undo and redo. */
  tools: ReactNode;
  /** The tools menu (under 72rem): first in the header, but last with a back arrow there. */
  menu: ReactNode;
  /** Leaves the page editor: to the flip-through it was opened from, else the workspace. */
  onBack: () => void;
  /** Flipping through, and where: kept by the editor, which shows its tool while it is. */
  flipping: Flipping | null;
  onFlipping: (to: Flipping | null) => void;
  /** The *Flip through* tool's body, for the places to jump to. */
  flipSlot: HTMLElement | null;
  /** The *Image* tool is chosen: the selected picture page is shown to be designed. */
  designing: boolean;
  /** The account's preferred unit. */
  unit: MeasureUnit;
  /** `/api/releases/{id}`. */
  api: string;
  build: Build;
  /** A build is pending: shown, faded, not changed (book-designer.md §8). */
  readOnly: boolean;
  /** The release's build changed (saved, or its PDFs asked for). */
  onChanged: () => void;
  /** Where the selected picture page's design is shown: in the toolbox, beside the settings. */
  designSlot: HTMLElement | null;
  /** The picture page being worked on (an insert's, by its place in the insert), if any. */
  selected: PictureSelection | null;
  /** A picture page was chosen (opening the image tool), or none is any more. */
  onSelect: (page: PictureSelection | null) => void;
  /** Counts the changes made to the release elsewhere: the arrangement is read again. */
  sync: number;
  /** Says what's shown has been updated from another device. */
  onElsewhere: () => void;
  /** The pages need generating again: a button in the middle of the workspace. */
  rebuild?:
    | { text: string; label: string; title: string; disabled: boolean; onClick: () => void }
    | undefined;
}) {
  const t = useTranslations("printing");
  const keepMine = useKeepMine((k) => t(k));
  const text = useErrorText();
  const at = api;
  // The page editor's toolbox is a bar of its own, with undo and redo in it.
  const narrow = useMediaQuery("(max-width: 72rem)");
  const [state, setState] = useState<ArrangementState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The *Add pictures* dialog: after a page the user gives, at a place between two books, or in
  // one booklet.
  const [adding, setAdding] = useState<Adding | null>(null);
  const pageView = usePageView();
  const [textGrid, setTextGrid] = useState<GridView | null>(null);
  // The booklet being flipped through (its number), in place of the cards.
  const flipping = place?.booklet ?? null;
  const leaf = leafHolding(place?.page ?? 0);
  // The new insert: the text page it goes after (0: before the first), and what it's printed on.
  const [after, setAfter] = useState("0");
  const [leaves, setLeaves] = useState("1");
  const [kind, setKind] = useState<LeafInsert["paper"]["kind"]>(DEFAULT_PICTURE_PAPER.kind);
  const [gsm, setGsm] = useState(String(DEFAULT_PICTURE_PAPER.gsm));

  // Changes go one at a time, in the order made. The arrangement's changes wait to be sent until
  // their turn, so each applies to the arrangement as it is by then (after a page saved before
  // it), and one save sends all those waiting.
  const latest = useRef<Arrangement | null>(null);
  const changes = useRef<((a: Arrangement) => Arrangement)[]>([]);
  const waiting = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  // The build `latest` is of, and how many saves have gone: a load overtaken by one is dropped.
  const latestBuilt = useRef<string | null>(null);
  const saves = useRef(0);
  const shown = useRef<ArrangementState | null>(null);
  shown.current = state;

  const elsewhere = useRef(onElsewhere);
  elsewhere.current = onElsewhere;
  const load = useCallback(async () => {
    const before = saves.current;
    const res = await fetch(`${at}/arrangement`).catch(() => null);
    if (!res?.ok) return setError(text(res ? await errorCode(res) : "unavailable"));
    const next = (await res.json()) as ArrangementState;
    if (waiting.current > 0 || saves.current !== before) return;
    if (latest.current && !same(latest.current, next.arrangement)) elsewhere.current();
    latest.current = next.arrangement;
    latestBuilt.current = next.built;
    setState(next);
  }, [at, text]);
  // The plan depends on the binding and booklets: asked for again when they change.
  // A build made again carries the arrangement over: read again once it's done.
  const printKey = `${JSON.stringify(build.print)} ${build.status} ${build.pages}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: printKey is the trigger.
  useEffect(() => {
    void load();
  }, [load, printKey, sync]);

  /**
   * Runs a change in its turn: the arrangement it leaves, an error code, or nothing to do. The
   * page is shown as the last one leaves it once none is waiting.
   */
  const enqueue = (
    task: () => Promise<ArrangementState | { error: string } | "skip">,
  ): Promise<void> => {
    waiting.current++;
    saves.current++;
    setError(null);
    queue.current = queue.current.then(async () => {
      const out = await task().catch(() => ({ error: "unavailable" }));
      waiting.current--;
      if (out === "skip") return;
      if ("error" in out) {
        setError(text(out.error));
        await load();
      } else {
        latest.current = out.arrangement;
        latestBuilt.current = out.built;
        if (waiting.current === 0) setState(out);
        onChanged();
      }
    });
    return queue.current;
  };
  /** Sends a request; the arrangement it leaves, or its error. */
  const request = async (
    url: string,
    method: string,
    body?: unknown,
  ): Promise<ArrangementState | { error: string }> => {
    const res = await fetch(url, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    if (!res.ok) return { error: await errorCode(res) };
    return (await res.json()) as ArrangementState;
  };
  /**
   * Sends a save made from the build `from`. Refused because another device changed the same
   * thing, asks which to keep: `mine` sends it again over theirs.
   */
  const keeping = async (
    from: string | null,
    first: () => Promise<ArrangementState | { error: string }>,
    mine: (there: ArrangementState) => Promise<ArrangementState | { error: string }>,
    /** What each side has, for the owner to choose by. */
    compare: (there: ArrangementState) => Comparison,
  ): Promise<ArrangementState | { error: string }> => {
    let out = await first();
    while ("error" in out && out.error === "changed-elsewhere") {
      const there = await request(`${at}/arrangement`, "GET");
      if ("error" in there) return there;
      // The pages were generated again: what was aimed at the old ones isn't guessed at.
      if (there.built !== from || !(await keepMine.ask(compare(there)))) {
        onElsewhere();
        return there;
      }
      out = await mine(there);
    }
    return out;
  };
  const send = (change: (a: Arrangement) => Arrangement): Promise<void> => {
    if (!latest.current) return Promise.resolve();
    changes.current.push(change);
    return enqueue(async () => {
      // An earlier turn sent it with its own.
      if (changes.current.length === 0 || !latest.current) return "skip";
      const batch = changes.current;
      changes.current = [];
      const put = (arrangement: Arrangement, built: string | null) =>
        request(`${at}/arrangement`, "PUT", {
          arrangement: batch.reduce((a, c) => c(a), arrangement),
          base: { arrangement, built },
        });
      const from = latestBuilt.current;
      const was = latest.current;
      return keeping(
        from,
        () => put(was, from),
        (there) => put(there.arrangement, there.built),
        (there) => ({
          mine: arrangementLines(
            batch.reduce((a, c) => c(a), was),
            (k, v) => t(k as never, v as never),
          ),
          theirs: arrangementLines(there.arrangement, (k, v) => t(k as never, v as never)),
        }),
      );
    });
  };
  /** A change to the booklets or leaves: their controls wait for the new plan. */
  const save = async (change: (a: Arrangement) => Arrangement) => {
    setBusy(true);
    await send(change);
    setBusy(false);
  };
  /** Saves one page's design over what this editor had, or asks which to keep. */
  const savePage = (insert: string, page: number, path: string, body: object) => {
    const had = (view: ArrangementState | null) =>
      view ? (designOn(view, insert, page) ?? null) : null;
    // As the editor had it now, before the change shows.
    const base = had(shown.current);
    const put = (over: unknown) =>
      request(`${at}/pages/${encodeURIComponent(insert)}/${path}`, "PUT", { ...body, base: over });
    return enqueue(() =>
      keeping(
        latestBuilt.current,
        () => put(base),
        (there) => put(had(there)),
        (there) => ({
          page: {
            format: build.builtSettings?.format ?? build.settings.format,
            mine: ("design" in body ? (body.design as PageDesign | null) : null) ?? null,
            theirs: had(there),
          },
        }),
      ),
    );
  };
  /** A picture page's design: shown at once, saved behind. */
  const saveDesign = (insert: string, page: number, design: Design | null) => {
    void savePage(insert, page, page === BACK_PAGE ? "back" : String(page), { design });
    const next = shown.current && {
      ...shown.current,
      arrangement: withDesign(shown.current.arrangement, insert, page, design),
    };
    shown.current = next;
    setState(next);
  };
  /** Makes a page a spread with the page after, or one page again, with its design converted. */
  const setSpread = (insert: string, page: number, spread: boolean, design: Design) =>
    savePage(insert, page, `${page}/spread`, { spread, design });
  // The release's own binding decides, not a plan loaded before it changed.
  const saddle = build.print.binding === "saddle";
  const textPages = state?.map.length ?? 0;
  const planned = state?.plan.pages;
  // biome-ignore lint/correctness/useExhaustiveDependencies: onCounts is the parent's setter.
  useEffect(() => {
    if (planned)
      onCounts({
        pages: planned.length,
        text: textPages,
        pictures: planned.filter((p) => p.kind === "picture").length,
      });
  }, [planned]);
  // A picture page whose leaf was removed is no longer one to work on.
  const selectedGone =
    state !== null &&
    selected !== null &&
    (!state.arrangement.inserts.some((i) => i.id === selected.insert) ||
      // The empty page goes when the pages, set again, give its leaves a sheet's end.
      (selected.page === BACK_PAGE &&
        !state.plan.pages.some((p) => p.kind === "back" && p.insert === selected.insert)));
  // biome-ignore lint/correctness/useExhaustiveDependencies: onSelect is the parent's setter.
  useEffect(() => {
    if (selectedGone) onSelect(null);
  }, [selectedGone]);
  // A saddle stitch's booklet, or (0) any other binding's whole book, which has no booklets but
  // takes picture leaves between its pages all the same.
  const whole = { start: 0, length: state?.plan.pages.length ?? 0 };
  const flippedBooklet =
    flipping === 0 && state && !saddle
      ? whole
      : (state?.plan.booklets.find((b) => b.number === flipping) ?? null);
  const maxSheets = build.print.booklet?.sheets ?? 8;
  // As packages/book's MAX_INSERT_LEAVES.
  const maxLeaves = 32;
  const leavesNumber = Number(leaves);
  const leavesOk = Number.isInteger(leavesNumber) && leavesNumber >= 1 && leavesNumber <= maxLeaves;
  const gsmNumber = Number(gsm);
  const gsmOk =
    Number.isInteger(gsmNumber) && gsmNumber >= PAPER_GSM.min && gsmNumber <= PAPER_GSM.max;
  const pageNumber = Number(after);
  // "After page" is a page of the arranged book, the leaves already added counted.
  const bookPages = state?.plan.pages.length ?? 0;
  const boundary = state
    ? boundaryAfterBookPage(state.plan, state.arrangement.inserts, pageNumber)
    : null;
  const inBook = adding?.kind === "booklet" ? adding.booklet : null;
  // Where the new leaves go, as the pages of text before them; null where none can.
  const newAt =
    adding?.kind === "at"
      ? adding.after
      : Number.isInteger(pageNumber) &&
          pageNumber >= 0 &&
          boundary !== null &&
          (!inBook || inBooklet(inBook, boundary))
        ? boundary
        : null;

  // The page after a spread opens the spread, on its first page (designer.md §5.1).
  const part = state && selected ? spreadOn(state, selected.insert, selected.page) : undefined;
  const target = selected && part ? { insert: selected.insert, page: part.first } : selected;
  const numbers = state && target ? insertPageNumbers(state.plan, target.insert) : [];
  const picked = designing && target ? numbers.find((p) => p.page === target.page) : undefined;
  const pickedInsert = state?.arrangement.inserts.find((i) => i.id === target?.insert);
  const nextPage = target ? numbers.find((p) => p.page === target.page + 1) : undefined;
  // The picture pages in the book's order, to turn through from the *Images* list.
  // Pages with their sides swapped by leaves between two books are shown so once that's made.
  const mirrorMade = build.mirror === "done";
  // Drawn as the pages were generated: with the settings of the build.
  const format = (build.builtSettings ?? build.settings).format;
  const inner = build.innerMargin ?? format.margins.inner;
  const facingDesign = (f: { insert: string; page: number; at: number }) =>
    asLayers(state ? shownOn(state, f.insert, f.page) : undefined, format, inner, f.at % 2 === 1);
  // *Full sheet*: the sheet sides the page being designed prints on (a spread's two pages may
  // share one, at a booklet's middle).
  const sheetsFor = (
    current: Map<number, SheetPage["current"]>,
    grid?: GridView | null,
  ): SheetDrawn[] => {
    if (!state) return [];
    const drawn = new Map<string, SheetDrawn>();
    for (const index of current.keys()) {
      const side = sheetSide(build.print, format, state.plan, index);
      if (!side) continue;
      const key = side.pages.map((p) => p.index).join("-");
      drawn.set(key, {
        width: side.width,
        height: side.height,
        caption: t(side.back ? "sheetBack" : "sheetFront", { number: index + 1 }),
        pages: side.pages.map((p) => {
          const page = state.plan.pages[p.index];
          const picture =
            page?.kind === "picture"
              ? page
              : page?.kind === "back"
                ? { insert: page.insert, page: BACK_PAGE }
                : null;
          const part = picture ? spreadOn(state, picture.insert, picture.page) : undefined;
          return {
            number: p.index + 1,
            x: p.x,
            y: p.y,
            current: current.get(p.index) ?? false,
            picture: picture
              ? {
                  design: facingDesign({
                    insert: picture.insert,
                    page: picture.page,
                    at: p.index + 1,
                  }),
                  half: part?.half,
                  open: () => openPage(picture.insert, picture.page),
                }
              : null,
            text: page?.kind === "text",
            image:
              page?.kind === "text" ? (
                <>
                  <FacingText
                    at={at}
                    text={page.text}
                    query={flipQuery(page.mirrored, mirrorMade)}
                    number={p.index + 1}
                  />
                  {grid?.on ? (
                    <TextGrid grid={grid} format={format} inner={inner} right={p.index % 2 === 0} />
                  ) : null}
                </>
              ) : undefined,
          };
        }),
      });
    }
    return [...drawn.values()];
  };
  const sheets =
    picked && target
      ? sheetsFor(
          new Map<number, SheetPage["current"]>(
            part && nextPage
              ? [
                  [picked.at - 1, "left"],
                  [nextPage.at - 1, "right"],
                ]
              : [[picked.at - 1, true]],
          ),
        )
      : [];
  // The page facing the one being designed, whatever it is.
  const facing = ((): Facing | null => {
    if (!state || !picked) return null;
    const index = oppositeIndex(state.plan, picked.at - 1);
    const page = index === null ? undefined : state.plan.pages[index];
    if (index === null || !page) return null;
    const number = index + 1;
    if (page.kind === "text")
      return {
        kind: "text",
        number,
        at,
        text: page.text,
        query: flipQuery(page.mirrored, mirrorMade),
      };
    if (page.kind === "blank") return { kind: "blank", number };
    const side = page.kind === "back" ? BACK_PAGE : page.page;
    return {
      kind: "picture",
      number,
      design: facingDesign({ insert: page.insert, page: side, at: number }),
      half: spreadOn(state, page.insert, side)?.half,
      onOpen: () => openPage(page.insert, side),
    };
  })();
  const editor =
    picked && pickedInsert && target && state ? (
      <PageEditor
        history={narrow ? tools : undefined}
        key={`${target.insert}-${target.page}-${part ? "spread" : "page"}`}
        design={designOn(state, target.insert, target.page)}
        readOnly={readOnly}
        onTextPaper={target.page === BACK_PAGE}
        spread={
          target.page === BACK_PAGE
            ? { on: false, faces: false, next: null, nextDesigned: false }
            : {
                on: !!part,
                faces: spreadFaces(forSpreads(state.plan.pages), target.insert, target.page),
                next: nextPage?.at ?? null,
                nextDesigned: isDesigned(designOn(state, target.insert, target.page + 1)),
              }
        }
        facing={facing}
        sheets={sheets}
        kept={pageView.kept}
        choose={pageView.choose}
        onMakeSpread={(spread, design) =>
          void setSpread(target.insert, target.page, spread, design)
        }
        format={format}
        inner={inner}
        number={picked.at}
        unit={unit}
        slot={designSlot}
        error={error}
        onSave={(design) => saveDesign(target.insert, target.page, design)}
      />
    ) : null;

  /**
   * Opens a picture page from the workspace at its place in the book, so the arrows turn the
   * book's pages from there, text and pictures alike (the owner, 2026-12-12).
   */
  function openPage(insert: string, page: number) {
    const at = state && insertPageNumbers(state.plan, insert).find((p) => p.page === page)?.at;
    if (!state || !at) return;
    const booklet = saddle
      ? state.plan.booklets.find((b) => at > b.start && at <= b.start + b.length)
      : undefined;
    onFlipping({ booklet: booklet?.number ?? 0, page: at - 1 - (booklet?.start ?? 0) });
    onSelect({ insert, page });
  }
  const removeInsert = async (i: LeafInsert) => {
    // Destructive: always asked first.
    const sure = await confirmDialog({
      title: t("arrangeRemoveTitle"),
      message: t(isDesigned(i.back) ? "arrangeRemoveBackMessage" : "arrangeRemoveMessage"),
      confirmLabel: t("arrangeRemove"),
      cancelLabel: t("cancel"),
      danger: true,
    });
    if (sure) await save((a) => withInsert(a, i.id, null));
  };

  /** A spread whose two pages no longer face each other. */
  const splitSpreads = (i: LeafInsert) =>
    state
      ? (i.spreads ?? []).map((page) =>
          spreadFaces(forSpreads(state.plan.pages), i.id, page) ? null : (
            <p key={`${i.id}-${page}`} className="warning">
              {t("spreadSplit", {
                first: insertPageNumbers(state.plan, i.id).find((p) => p.page === page)?.at ?? 0,
              })}
            </p>
          ),
        )
      : null;

  /** An insert's leaves in a booklet's card: its paper, its pages to design, and removing it. */
  const insertCard = (i: LeafInsert, title: string) =>
    state ? (
      <>
        <strong>{title}</strong>
        <span>
          {t(`paper.${i.paper.kind}`)} {i.paper.gsm} {t("gsm")}
        </span>
        {/* Its pages, each designed in the toolbox once chosen. */}
        <fieldset className="arrange-pages">
          <legend className="visually-hidden">{t("designPages")}</legend>
          {insertPageNumbers(state.plan, i.id).map((pg) => {
            const chosen = selected?.insert === i.id && selected.page === pg.page;
            return (
              <button
                key={pg.page}
                type="button"
                className="arrange-page"
                aria-pressed={chosen}
                data-designed={isDesigned(shownOn(state, i.id, pg.page)) ? "" : undefined}
                onClick={() => openPage(i.id, pg.page)}
              >
                {pg.page === BACK_PAGE ? t("backPage") : t("designPage", { number: pg.at })}
              </button>
            );
          })}
        </fieldset>
        {splitSpreads(i)}
        <button
          type="button"
          className="action-button secondary"
          disabled={busy}
          onClick={() => void removeInsert(i)}
        >
          {t("arrangeRemove")}
        </button>
      </>
    ) : null;

  // The leaves the last build moved, following their verses (book-designer.md §2).
  // One line, its details folded and the moves that are alike counted together, with a way to put
  // it away (the owner, 2026-12-12); put away on the server, so no device shows it again.
  const movedKey = JSON.stringify(build.moved);
  const [movedSeen, setMovedSeen] = useState<string | null>(null);
  const groups = new Map<string, { from: number; to: number; count: number }>();
  for (const m of build.moved) {
    const key = `${m.from}-${m.to}`;
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { from: m.from - 1, to: m.to - 1, count: 1 });
  }
  const moved =
    build.moved.length > 0 && movedSeen !== movedKey ? (
      <Notice
        tone="warning"
        message={t("movedSummary", { count: build.moved.length })}
        dismissLabel={t("noticeDismiss")}
        onDismiss={() => {
          setMovedSeen(movedKey);
          void fetch(`${at}/moved`, { method: "DELETE" }).then(() => onChanged());
        }}
      >
        <details className="notice-details">
          <summary>{t("movedDetails")}</summary>
          <ul>
            {[...groups.values()].map((g) => (
              <li key={`${g.from}-${g.to}`}>{t("movedLeaf", g)}</li>
            ))}
          </ul>
        </details>
      </Notice>
    ) : null;

  const heading = editor ? t("pageEditorTitle") : t("arrangeTitle");
  // The booklet flipped through is gone (the binding or the booklets changed): the arrangement.
  const flipGone = state !== null && flipping !== null && !flippedBooklet;
  // biome-ignore lint/correctness/useExhaustiveDependencies: onFlipping is the parent's setter.
  useEffect(() => {
    if (flipGone) onFlipping(null);
  }, [flipGone]);
  const flipped = editor ? null : flippedBooklet;
  // The places to jump to: a saddle stitch's booklets, or any other binding's books.
  const starts = state && flipped && !saddle ? bookStarts(state) : [];
  const reading = starts.findLast((b) => leafHolding(b.index) <= leaf);
  const places =
    !state || !flipped
      ? []
      : saddle
        ? state.plan.booklets.map((b) => {
            const verses = bookletVerses(state, b);
            return {
              key: String(b.number),
              name: t("arrangeBooklet", { number: b.number }),
              detail: verses ? `${verses.first} – ${verses.last}` : undefined,
              current: b.number === flipping,
              jump: () => goTo(b.number, 0),
            };
          })
        : starts.map((b) => ({
            key: `${b.index}-${b.name}`,
            name: b.name,
            current: b === reading,
            jump: () => goTo(0, b.index),
          }));
  const turns = !!editor || !!flipped;
  // Flipping through, or a page open: back at the left, the rest at the right, and no heading
  // but a booklet flipped through (the owner, 2026-12-11).
  // The one place in the book, and the one way of turning from it (viewer.ts; the owner,
  // 2026-12-12), whether the pages are read, designed or seen on their sheets.
  const viewed: ViewerPage[] =
    state && flippedBooklet
      ? state.plan.pages
          .slice(flippedBooklet.start, flippedBooklet.start + flippedBooklet.length)
          .map((p) =>
            p.kind === "picture"
              ? {
                  kind: p.kind,
                  insert: p.insert,
                  page: p.page,
                  spread: !!state.arrangement.inserts
                    .find((i) => i.id === p.insert)
                    ?.spreads?.includes(p.page),
                }
              : p.kind === "back"
                ? { kind: p.kind, insert: p.insert }
                : { kind: p.kind },
          )
      : [];
  const pageAt = Math.max(Math.min(place?.page ?? 0, viewed.length - 1), 0);
  const hasSheet =
    !!state &&
    !!flippedBooklet &&
    !!sheetSide(build.print, format, state.plan, flippedBooklet.start + pageAt);
  const layout: ViewerLayout = pageView.kept === "sheet" && hasSheet ? "sheet" : "facing";
  /** Goes to a page; turned to, a picture page opens its design (an empty one only if chosen). */
  function goTo(booklet: number, page: number, design = false) {
    onFlipping({ booklet, page });
    const picture = design ? designAt(viewed, page) : null;
    onSelect(
      picture && picture.page !== "back" ? { insert: picture.insert, page: picture.page } : null,
    );
  }
  const turned = (by: -1 | 1) => {
    const to = flippedBooklet ? turn(viewed, pageAt, layout, by) : null;
    return to === null ? null : () => goTo(flipping ?? 0, to, true);
  };
  const previous = turned(-1);
  const next = turned(1);
  // The text looked at, for *Notes on this page*.
  const onSpread = flippedBooklet
    ? shownAt(viewed, pageAt, layout).flatMap((i) => {
        const p = i === null ? undefined : state?.plan.pages[flippedBooklet.start + i];
        const verses = p?.kind === "text" ? state?.map[p.text - 1] : undefined;
        return verses ? [verses] : [];
      })
    : [];
  const firstVerse = onSpread.find((v) => v.first)?.first ?? null;
  const lastVerse = onSpread.findLast((v) => v.last)?.last ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: onVerses is the parent's setter.
  useEffect(() => onVerses(firstVerse, lastVerse), [firstVerse, lastVerse]);
  const viewSheets =
    layout === "sheet" && !editor && flippedBooklet
      ? sheetsFor(new Map([[flippedBooklet.start + pageAt, false]]), textGrid)
      : [];
  const title = flipped && saddle ? t("arrangeBooklet", { number: flipping ?? 0 }) : heading;

  return (
    <section className="arrange account-form" aria-label={heading}>
      {keepMine.node}
      {rebuild ? (
        <div className="arrange-over">
          <div className="arrange-over-card">
            <p>{rebuild.text}</p>
            <button
              type="button"
              className="action-button"
              title={rebuild.title}
              disabled={rebuild.disabled}
              onClick={rebuild.onClick}
            >
              {rebuild.label}
            </button>
          </div>
        </div>
      ) : null}
      {/* While a page is open, the toolbox's *Arrange pages* goes back to the arrangement. */}
      {/* The header, as the preview's: undo and redo before the title, the page turns centered. */}
      <div className={`preview-bar arrange-bar${turns ? " arrange-bar-flip" : ""}`}>
        <div className="preview-book">
          <div className="preview-title">
            {turns ? (
              <button
                type="button"
                className="arrange-back"
                aria-label={t("backToWorkspace")}
                title={t("backToWorkspace")}
                onClick={() => onBack()}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="22"
                  height="22"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M19 12H5M11 6l-6 6 6 6" />
                </svg>
              </button>
            ) : (
              menu
            )}
            {turns ? null : tools}
            {/* Only a booklet flipped through is named: the tab says the rest (the owner, 2026-12-12). */}
            {!editor && flipped && saddle ? <h2>{title}</h2> : null}
          </div>
        </div>
        <div className="preview-turn">
          {turns ? (
            <>
              <button
                type="button"
                className="turn"
                aria-label={t("previousPage")}
                disabled={!previous}
                onClick={() => previous?.()}
              >
                ‹
              </button>
              <button
                type="button"
                className="turn"
                aria-label={t("nextPage")}
                disabled={!next}
                onClick={() => next?.()}
              >
                ›
              </button>
            </>
          ) : null}
        </div>
        {/* Undo and redo at the right, away from the back arrow. */}
        <div className="arrange-bar-end">
          {turns && !(editor && narrow) ? tools : null}
          {turns ? menu : null}
        </div>
      </div>
      {editor}
      {flipped && flipSlot
        ? createPortal(
            <FlipJumps label={t(saddle ? "arrangeBooklets" : "flipBooks")} places={places} />,
            flipSlot,
          )
        : null}
      {/* Kept while a page is designed, so going back finds the cards, or the flipping, as left. */}
      <div
        className="arrange-body"
        hidden={!!editor}
        // Faded whenever the button to generate the pages shows, as a stale preview is.
        data-pending={readOnly || rebuild ? "" : undefined}
        inert={readOnly}
      >
        {!state ? (
          error ? (
            <p role="alert" className="error">
              {error}
            </p>
          ) : (
            <p role="status">{t("arrangeLoading")}</p>
          )
        ) : flippedBooklet && state ? (
          <PageViewer
            layout={layout}
            sheets={viewSheets}
            views={{ view: pageView.kept, choose: pageView.choose, sheet: hasSheet }}
            onGrid={setTextGrid}
            flip={{
              grid: textGrid,
              inner,
              mirrorMade,
              at,
              state,
              booklet: flippedBooklet,
              spread: leafHolding(pageAt),
              selected,
              format,
              onSelect: (page) => openPage(page.insert, page.page),
              onInsert: (afterPage) => {
                setAfter(String(afterPage));
                setAdding({ kind: "page" });
              },
            }}
          />
        ) : (
          <>
            {moved}
            {/* Beside the workspace these are in *Arrange*'s panel; said here where it isn't. */}
            <p className="arrange-summary">
              {t("arrangeSummary", { pages: state.plan.pages.length, text: textPages })}
            </p>
            {state.plan.dropped.length > 0 ? (
              <p className="warning">{t("arrangeDropped", { count: state.plan.dropped.length })}</p>
            ) : null}
            {saddle ? (
              <section aria-label={t("arrangeBooklets")}>
                <h3>{t("arrangeBooklets")}</h3>
                <ul className="arrange-booklets">
                  {state.plan.booklets.map((b) => (
                    <li key={b.number} className="arrange-booklet">
                      {/* The booklet itself opens it to flip through (the owner, 2026-12-11). */}
                      <div className="booklet-open">
                        <strong>{t("arrangeBooklet", { number: b.number })}</strong>
                        <table className="arrange-stats">
                          <tbody>
                            <tr>
                              <th scope="row">{t("arrangePagesLabel")}</th>
                              <td>{bookletPages(state.plan, b)}</td>
                            </tr>
                            <tr>
                              <th scope="row">{t("arrangeFirst")}</th>
                              <td>{bookletVerses(state, b)?.first ?? "—"}</td>
                            </tr>
                            <tr>
                              <th scope="row">{t("arrangeLast")}</th>
                              <td>{bookletVerses(state, b)?.last ?? "—"}</td>
                            </tr>
                          </tbody>
                        </table>
                        <button
                          type="button"
                          aria-label={t("shelfOpen", {
                            name: t("arrangeBooklet", { number: b.number }),
                          })}
                          onClick={() => goTo(b.number, 0)}
                        />
                      </div>
                      <BookletSlider
                        key={`${b.number}-${b.textSheets}`}
                        label={t("arrangeSheets")}
                        value={b.textSheets}
                        max={maxSheets}
                        disabled={busy}
                        onCommit={(n) => save((a) => withBookletSize(a, b.number, n))}
                      />
                      {b.fixed ? (
                        <button
                          type="button"
                          className="action-button secondary"
                          disabled={busy}
                          onClick={() => save((a) => withBookletSize(a, b.number, null))}
                        >
                          {t("arrangeAuto")}
                        </button>
                      ) : null}
                      {state.arrangement.inserts
                        .filter((i) => inBooklet(b, i.after))
                        .map((i) => (
                          <div key={i.id} className="booklet-leaves">
                            {insertCard(
                              i,
                              t("arrangeInsert", {
                                leaves: i.leaves,
                                page: i.after,
                                pages: state.plan.insertPages[i.id] ?? 0,
                              }),
                            )}
                          </div>
                        ))}
                      <button
                        type="button"
                        className="shelf-add"
                        aria-haspopup="dialog"
                        aria-label={t("shelfAddBooklet", { number: b.number })}
                        title={t("shelfAddBooklet", { number: b.number })}
                        disabled={busy}
                        onClick={() => {
                          setAfter(String(b.start + b.length / 2));
                          setAdding({ kind: "booklet", booklet: b });
                        }}
                      >
                        +
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <section aria-label={t("shelfBooks")}>
                {state.arrangement.inserts.map(splitSpreads)}
                {/* Books, parts and picture pages as cards of one size, in rows (the owner,
                    2026-12-11). */}
                <ol className="shelf">
                  {shelfUnits(
                    shelfOf(state).map((item, at, shelf) => {
                      if (item.kind === "gap") {
                        const { before } = item;
                        const label = before
                          ? t("shelfAdd", {
                              book:
                                before.kind === "front"
                                  ? t(`shelfFront.${before.page}`)
                                  : (before.part && partVerses(before.first, before.last)) ||
                                    before.name,
                            })
                          : item.page
                            ? t("shelfAddPage", { page: item.page })
                            : t("shelfAddEnd");
                        return (
                          <div
                            key={`gap-${item.page ?? before?.index ?? "end"}`}
                            className="shelf-gap"
                          >
                            <button
                              type="button"
                              className="shelf-add shelf-insert"
                              aria-haspopup="dialog"
                              aria-label={label}
                              title={label}
                              disabled={busy}
                              onClick={() =>
                                setAdding({ kind: "at", after: item.after, ahead: item.ahead })
                              }
                            >
                              <AddPictureIcon />
                              <span aria-hidden="true">{t("arrangeAdd")}</span>
                            </button>
                          </div>
                        );
                      }
                      if (item.kind === "leaves" || item.kind === "back") {
                        const i = state.arrangement.inserts.find((x) => x.id === item.insert);
                        if (!i) return null;
                        const paper = `${t(`paper.${i.paper.kind}`)} ${i.paper.gsm} ${t("gsm")}`;
                        const pages = insertPageNumbers(state.plan, i.id).filter(
                          (pg) => (pg.page === BACK_PAGE) === (item.kind === "back"),
                        );
                        // A set of two leaves is one item, so one tile, as wide as two and the space
                        // between (the owner, 2026-12-11): each leaf's two pages stay together.
                        const pairs = Array.from({ length: Math.ceil(pages.length / 2) }, (_, n) =>
                          pages.slice(2 * n, 2 * n + 2),
                        );
                        return (
                          <div
                            key={`${item.kind}-${i.id}`}
                            className={`shelf-tile shelf-leaves${pairs.length > 2 ? " shelf-row" : pairs.length > 1 ? " shelf-two" : ""}`}
                          >
                            {pairs.map((pair) => (
                              <span key={pair[0]?.page} className="shelf-sides">
                                {pair.map((pg) => {
                                  const design = shownOn(state, i.id, pg.page);
                                  const side = pg.page === BACK_PAGE ? "back" : pg.page;
                                  const version = state.thumbnails?.[`${i.id}/${side}`];
                                  const label =
                                    pg.page === BACK_PAGE
                                      ? t("backPage")
                                      : t("designPage", { number: pg.at });
                                  return (
                                    <button
                                      key={pg.page}
                                      type="button"
                                      className="shelf-card shelf-page"
                                      aria-label={label}
                                      title={pg.page === BACK_PAGE ? label : `${label} · ${paper}`}
                                      aria-pressed={
                                        selected?.insert === i.id && selected.page === pg.page
                                      }
                                      data-designed={isDesigned(design) ? "" : undefined}
                                      onClick={() => openPage(i.id, pg.page)}
                                    >
                                      {isDesigned(design) && version ? (
                                        <Thumbnail
                                          src={`${api}/thumbnails/${i.id}/${side}?v=${version}`}
                                        />
                                      ) : (
                                        <PageSkeleton />
                                      )}
                                    </button>
                                  );
                                })}
                              </span>
                            ))}
                            {item.kind === "back" ? (
                              // Nobody asked for this page: say why it's there (the owner, 2026-12-11).
                              <HelpTip label={t("backHelpLabel")}>{t("backHelp")}</HelpTip>
                            ) : (
                              <button
                                type="button"
                                className="shelf-remove"
                                aria-label={t("arrangeRemove")}
                                title={`${t("arrangeRemove")}: ${t("shelfLeaves", { leaves: i.leaves })}`}
                                disabled={busy}
                                onClick={() => void removeInsert(i)}
                              >
                                ×
                              </button>
                            )}
                          </div>
                        );
                      }
                      if (item.kind === "front") {
                        // The title page and credits, one leaf, share a tile.
                        if (shelf[at - 1]?.kind === "front") return null;
                        const next = shelf[at + 1];
                        const leaf = next?.kind === "front" ? [item, next] : [item];
                        return (
                          <div key={`front-${item.index}`} className="shelf-tile shelf-pair">
                            {leaf.map((side) => {
                              const name = t(`shelfFront.${side.page}`);
                              return (
                                <button
                                  key={side.index}
                                  type="button"
                                  className="shelf-card shelf-front"
                                  aria-label={t("shelfOpen", { name })}
                                  onClick={() => goTo(0, side.index)}
                                >
                                  {name}
                                </button>
                              );
                            })}
                          </div>
                        );
                      }
                      // A part of a split book is named by its verses.
                      const name = (item.part && partVerses(item.first, item.last)) || item.name;
                      return (
                        <div key={`book-${item.index}`} className="shelf-tile">
                          <button
                            type="button"
                            className="shelf-card shelf-book"
                            aria-label={t("shelfOpen", { name })}
                            onClick={() => goTo(0, item.index)}
                          >
                            <BookIcon />
                            <span>{name}</span>
                          </button>
                        </div>
                      );
                    }),
                  )}
                </ol>
              </section>
            )}
            {error ? (
              <p role="alert" className="error">
                {error}
              </p>
            ) : null}
          </>
        )}
      </div>
      {adding && state ? (
        <Modal title={t("arrangeAddTitle")} closeLabel={t("close")} onClose={() => setAdding(null)}>
          <form
            className="arrange-add account-form"
            onSubmit={(e) => {
              e.preventDefault();
              const ahead = adding.kind === "at" ? adding.ahead : undefined;
              void save((a) => {
                const id = newInsertId(a.inserts);
                const added = {
                  id,
                  after: newAt ?? 0,
                  leaves: leavesNumber,
                  paper: { kind, gsm: gsmNumber },
                  anchor: null,
                };
                return withInsert(a, id, added, ahead);
              }).then(() => setAdding(null));
            }}
          >
            {/* Between two books the place is the + that was chosen. */}
            {adding.kind === "at" ? null : (
              <label>
                <span>{t("arrangeAfter")}</span>
                <input
                  type="number"
                  min={inBook && inBook.number > 1 ? inBook.start + 1 : 0}
                  max={inBook ? inBook.start + inBook.length : bookPages}
                  value={after}
                  onChange={(e) => setAfter(e.currentTarget.value)}
                />
                <small>{t("arrangeAfterHelp")}</small>
              </label>
            )}
            <label>
              <span>{t("arrangeLeaves")}</span>
              <input
                type="number"
                min={1}
                max={maxLeaves}
                value={leaves}
                onChange={(e) => setLeaves(e.currentTarget.value)}
              />
              <small>
                {t("arrangeLeavesHelp", { max: maxLeaves })}
                {saddle ? ` ${t("arrangePartnerHelp")}` : null}
              </small>
            </label>
            <label>
              <span>{t("arrangePaper")}</span>
              <select value={kind} onChange={(e) => setKind(e.currentTarget.value as typeof kind)}>
                {PICTURE_PAPERS.map((k) => (
                  <option key={k} value={k}>
                    {t(`paper.${k}`)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{t("arrangeWeight")}</span>
              <input
                type="number"
                min={PAPER_GSM.min}
                max={PAPER_GSM.max}
                value={gsm}
                onChange={(e) => setGsm(e.currentTarget.value)}
              />
            </label>
            <div className="actions">
              <button
                type="button"
                className="action-button secondary"
                onClick={() => setAdding(null)}
              >
                {t("cancel")}
              </button>
              <button
                type="submit"
                className="action-button"
                disabled={busy || newAt === null || !gsmOk || !leavesOk}
              >
                {t("arrangeAdd")}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
      {designSlot && !editor
        ? createPortal(<p className="arrange-design-hint">{t("designSelect")}</p>, designSlot)
        : null}
    </section>
  );
}

/**
 * A booklet's sheets, on a slider: it moves freely and is saved where it's let go (one save, not
 * one for each step it passes).
 */
function BookletSlider({
  label,
  value,
  max,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  max: number;
  disabled: boolean;
  onCommit: (sheets: number) => void;
}) {
  const [shown, setShown] = useState(value);
  const commit = () => {
    if (shown !== value) onCommit(shown);
  };
  return (
    <label>
      <span>
        {label}: {shown}
      </span>
      <input
        type="range"
        min={1}
        max={max}
        step={1}
        value={shown}
        disabled={disabled}
        onChange={(e) => setShown(Number(e.currentTarget.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </label>
  );
}

/**
 * The shelf's places: each tile with the + before it, so a row can't part them and a wide tile
 * lines up with two narrow ones. A + with no tile after it (the end) takes a place of its own.
 */
function shelfUnits(nodes: (ReactElement<{ className?: string }> | null)[]) {
  const units: ReactElement[] = [];
  let add: ReactElement | null = null;
  for (const node of nodes) {
    if (!node) continue;
    if (node.props.className === "shelf-gap") add = node;
    else {
      const wide = node.props.className?.includes("shelf-two")
        ? " shelf-wide"
        : node.props.className?.includes("shelf-row")
          ? " shelf-full"
          : "";
      units.push(
        <li key={node.key} className={`shelf-unit${wide}`}>
          {add}
          {node}
        </li>,
      );
      add = null;
    }
  }
  if (add)
    units.push(
      <li key={add.key} className="shelf-unit">
        {add}
      </li>,
    );
  return units;
}

/** A photo with a + on it: pictures are what's added, as in the flip-through. */
function AddPictureIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* The photo, its top right corner left open for the +. */}
      <path d="M12.5 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7.5" />
      <circle cx="7.5" cy="10" r="1.6" />
      <path d="M3 19l5.5-5.5 3.5 3.5 3-3 5 5" />
      <path d="M19 2v7M15.5 5.5h7" />
    </svg>
  );
}
