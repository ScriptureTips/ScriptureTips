"use client";

import { spreadFaces } from "@scripturetips/book/page";
import type { Design } from "@scripturetips/designer";
import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import type { Build } from "./api.ts";
import {
  type Arrangement,
  type ArrangementState,
  bookletPages,
  bookletVerses,
  boundaryAfterBookPage,
  DEFAULT_PICTURE_PAPER,
  designOn,
  type FacingPage,
  insertPageNumbers,
  isDesigned,
  type LeafInsert,
  newInsertId,
  PAPER_GSM,
  PICTURE_PAPERS,
  type PictureStop,
  pageBefore,
  pictureStops,
  shownOn,
  spreadOn,
  withBookletSize,
  withDesign,
  withInsert,
} from "./arrangement.ts";
import { FlipView, type PictureSelection } from "./FlipView.tsx";
import type { MeasureUnit } from "./measure.tsx";
import { PageEditor } from "./PageEditor.tsx";
import { PictureList } from "./PictureList.tsx";
import { asLayers } from "./pageDesign.ts";
import type { SheetDrawn, SheetPage } from "./SheetDrawing.tsx";
import { sheetSide } from "./sheetView.ts";

/**
 * Arranging a built print (book-designer.md §6.6), in the build editor's main column: the
 * booklets, and the leaves of pictures inserted between the text's pages, each with its paper.
 * Each change is saved at once (the server works out the plan); *Make the PDFs* then makes the
 * print again with it (the toolbox's *Generate pages*). While the pages need generating again
 * (`readOnly`), it's shown as the last build left it, faded, and nothing can be changed.
 */
export function ArrangeView({
  tools,
  api,
  build,
  readOnly,
  onChanged,
  designSlot,
  selected,
  onSelect,
  designing,
  listing,
  unit,
}: {
  /** Before the header's title: the tools menu (under 72rem), undo and redo. */
  tools: ReactNode;
  /** The *Image* tool is chosen: the selected picture page is shown to be designed. */
  designing: boolean;
  /** The *Images* tool's list is chosen: the picture pages as cards, in place of the arrangement. */
  listing: boolean;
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
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const at = api;
  const [state, setState] = useState<ArrangementState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  // The booklet being flipped through (its number), in place of the cards.
  const [flipping, setFlipping] = useState<number | null>(null);
  // The new insert: the text page it goes after (0: before the first), and what it's printed on.
  const [after, setAfter] = useState("0");
  const [leaves, setLeaves] = useState<1 | 2>(1);
  const [kind, setKind] = useState<LeafInsert["paper"]["kind"]>(DEFAULT_PICTURE_PAPER.kind);
  const [gsm, setGsm] = useState(String(DEFAULT_PICTURE_PAPER.gsm));

  // Changes go one at a time, in the order made. The arrangement's changes wait to be sent until
  // their turn, so each applies to the arrangement as it is by then (after a page saved before
  // it), and one save sends all those waiting.
  const latest = useRef<Arrangement | null>(null);
  const changes = useRef<((a: Arrangement) => Arrangement)[]>([]);
  const waiting = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback(async () => {
    const res = await fetch(`${at}/arrangement`).catch(() => null);
    if (!res?.ok) return setError(text(res ? await errorCode(res) : "unavailable"));
    const next = (await res.json()) as ArrangementState;
    if (waiting.current > 0) return;
    latest.current = next.arrangement;
    setState(next);
  }, [at, text]);
  // The plan depends on the binding and booklets: asked for again when they change.
  // A build made again carries the arrangement over: read again once it's done.
  const printKey = `${JSON.stringify(build.print)} ${build.status} ${build.pages}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: printKey is the trigger.
  useEffect(() => {
    void load();
  }, [load, printKey]);

  /**
   * Runs a change in its turn: the arrangement it leaves, an error code, or nothing to do. The
   * page is shown as the last one leaves it once none is waiting.
   */
  const enqueue = (
    task: () => Promise<ArrangementState | { error: string } | "skip">,
  ): Promise<void> => {
    waiting.current++;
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
  const send = (change: (a: Arrangement) => Arrangement): Promise<void> => {
    if (!latest.current) return Promise.resolve();
    changes.current.push(change);
    return enqueue(async () => {
      // An earlier turn sent it with its own.
      if (changes.current.length === 0 || !latest.current) return "skip";
      const body = changes.current.reduce((a, c) => c(a), latest.current);
      changes.current = [];
      return request(`${at}/arrangement`, "PUT", body);
    });
  };
  /** A change to the booklets or leaves: their controls wait for the new plan. */
  const save = async (change: (a: Arrangement) => Arrangement) => {
    setBusy(true);
    await send(change);
    setBusy(false);
  };
  /** A picture page's design: shown at once, saved behind. */
  const saveDesign = (insert: string, page: number, design: Design | null) => {
    setState((s) =>
      s ? { ...s, arrangement: withDesign(s.arrangement, insert, page, design) } : s,
    );
    void enqueue(() =>
      request(`${at}/pages/${encodeURIComponent(insert)}/${page}`, "PUT", { design }),
    );
  };
  /** Makes a page a spread with the page after, or one page again, with its design converted. */
  const setSpread = (insert: string, page: number, spread: boolean, design: Design) =>
    enqueue(() =>
      request(`${at}/pages/${encodeURIComponent(insert)}/${page}/spread`, "PUT", {
        spread,
        design,
      }),
    );
  // The release's own binding decides, not a plan loaded before it changed.
  const saddle = build.print.binding === "saddle";
  const textPages = state?.map.length ?? 0;
  // A picture page whose leaf was removed is no longer one to work on.
  const selectedGone =
    state !== null &&
    selected !== null &&
    !state.arrangement.inserts.some((i) => i.id === selected.insert);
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
  const gsmNumber = Number(gsm);
  const gsmOk =
    Number.isInteger(gsmNumber) && gsmNumber >= PAPER_GSM.min && gsmNumber <= PAPER_GSM.max;
  const pageNumber = Number(after);
  // "After page" is a page of the arranged book, the leaves already added counted.
  const bookPages = state?.plan.pages.length ?? 0;
  const boundary = state
    ? boundaryAfterBookPage(state.plan, state.arrangement.inserts, pageNumber)
    : null;
  const afterOk = Number.isInteger(pageNumber) && pageNumber >= 0 && boundary !== null;

  // The page after a spread opens the spread, on its first page (designer.md §5.1).
  const part = state && selected ? spreadOn(state, selected.insert, selected.page) : undefined;
  const target = selected && part ? { insert: selected.insert, page: part.first } : selected;
  const numbers = state && target ? insertPageNumbers(state.plan, target.insert) : [];
  const picked = designing && target ? numbers.find((p) => p.page === target.page) : undefined;
  const pickedInsert = state?.arrangement.inserts.find((i) => i.id === target?.insert);
  const nextPage = target ? numbers.find((p) => p.page === target.page + 1) : undefined;
  // The picture pages in the book's order, to turn through, and the page facing this one.
  const stops = state && designing ? pictureStops(state) : [];
  const stopAt = stops.findIndex((s) => s.insert === target?.insert && s.page === target?.page);
  const stop = stops[stopAt];
  const turnTo = (s: PictureStop | undefined) =>
    s ? () => onSelect({ insert: s.insert, page: s.page }) : null;
  // Drawn as the pages were generated: with the settings of the build.
  const format = (build.builtSettings ?? build.settings).format;
  const inner = build.innerMargin ?? format.margins.inner;
  const facingDesign = (f: FacingPage) =>
    asLayers(state ? shownOn(state, f.insert, f.page) : undefined, format, inner, f.at % 2 === 1);
  // *Full sheet*: the sheet sides the page being designed prints on (a spread's two pages may
  // share one, at a booklet's middle).
  const sheetsFor = (current: Map<number, SheetPage["current"]>): SheetDrawn[] => {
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
          const picture = page?.kind === "picture" ? page : null;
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
                  open: () => onSelect({ insert: picture.insert, page: picture.page }),
                }
              : null,
            text: page?.kind === "text",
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
  const editor =
    picked && pickedInsert && target && state ? (
      <PageEditor
        key={`${target.insert}-${target.page}-${part ? "spread" : "page"}`}
        design={designOn(state, target.insert, target.page)}
        readOnly={readOnly}
        spread={{
          on: !!part,
          faces: spreadFaces(state.plan.pages, target.insert, target.page),
          next: nextPage?.at ?? null,
          nextDesigned: isDesigned(designOn(state, target.insert, target.page + 1)),
        }}
        facing={
          stop?.facing
            ? {
                design: facingDesign(stop.facing),
                half: stop.facing.half,
                number: stop.facing.at,
                onOpen: () => {
                  const f = stop.facing;
                  if (f) onSelect({ insert: f.insert, page: f.page });
                },
              }
            : null
        }
        sheets={sheets}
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

  // The leaves the last build moved, following their verses (book-designer.md §2).
  const moved =
    build.moved.length > 0 ? (
      <div className="warning" role="status">
        <p>{t("movedLeaves", { count: build.moved.length })}</p>
        <ul>
          {build.moved.map((m) => (
            <li key={m.insert}>{t("movedLeaf", { from: m.from, to: m.to })}</li>
          ))}
        </ul>
      </div>
    ) : null;

  const heading = editor
    ? t("pageEditorTitle")
    : listing
      ? t("picturePagesTitle")
      : t("arrangeTitle");
  // In the page editor the header names the page, as the preview's names its book, and its
  // arrows turn through the picture pages (the owner, 2026-12-11).
  const previous = editor ? turnTo(stops[stopAt - 1]) : null;
  const next = editor ? turnTo(stops[stopAt + 1]) : null;
  const title =
    editor && picked
      ? part && nextPage
        ? t("pageEditor.pagesLabel", { first: picked.at, second: nextPage.at })
        : t("designPage", { number: picked.at })
      : heading;

  return (
    <section className="arrange account-form" aria-label={heading}>
      {/* While a page is open, the toolbox's *Arrange pages* goes back to the arrangement. */}
      {/* The header, as the preview's: undo and redo before the title, the page turns centered. */}
      <div className="preview-bar arrange-bar">
        <div className="preview-book">
          <div className="preview-title">
            {tools}
            <h2>{title}</h2>
          </div>
        </div>
        <div className="preview-turn">
          {editor ? (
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
        <div />
      </div>
      {editor}
      {/* Kept while a page is designed, so going back finds the cards, or the flipping, as left. */}
      <div
        className="arrange-body"
        hidden={!!editor}
        data-pending={readOnly ? "" : undefined}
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
        ) : listing ? (
          <>
            {moved}
            <PictureList
              state={state}
              format={format}
              inner={inner}
              selected={selected}
              busy={busy}
              onSelect={onSelect}
              onAdd={() => setAdding(true)}
            />
            {error ? (
              <p role="alert" className="error">
                {error}
              </p>
            ) : null}
          </>
        ) : flippedBooklet && state ? (
          <FlipView
            at={at}
            state={state}
            booklet={flippedBooklet}
            title={saddle ? t("arrangeBooklet", { number: flipping ?? 0 }) : t("flipBook")}
            back={saddle ? t("flipBack") : t("flipBackBook")}
            selected={selected}
            format={format}
            onSelect={onSelect}
            onBack={() => setFlipping(null)}
            onInsert={(afterPage) => {
              setAfter(String(afterPage));
              setAdding(true);
            }}
          />
        ) : (
          <>
            {moved}
            <p>{t("arrangeSummary", { pages: state.plan.pages.length, text: textPages })}</p>
            {state.plan.dropped.length > 0 ? (
              <p className="warning">{t("arrangeDropped", { count: state.plan.dropped.length })}</p>
            ) : null}
            {/* No booklets: the whole book's card, as a booklet's is (the owner's design,
                2026-12-08), flipped through with its + between the pages too. */}
            {saddle ? null : (
              <section aria-label={t("arrangeBook")}>
                <h3>{t("arrangeBook")}</h3>
                <ul className="arrange-booklets">
                  <li className="arrange-booklet">
                    <strong>{t("flipBook")}</strong>
                    <table className="arrange-stats">
                      <tbody>
                        <tr>
                          <th scope="row">{t("arrangePagesLabel")}</th>
                          <td>{bookletPages(state.plan, whole)}</td>
                        </tr>
                        <tr>
                          <th scope="row">{t("arrangeFirst")}</th>
                          <td>{bookletVerses(state, whole)?.first ?? "—"}</td>
                        </tr>
                        <tr>
                          <th scope="row">{t("arrangeLast")}</th>
                          <td>{bookletVerses(state, whole)?.last ?? "—"}</td>
                        </tr>
                      </tbody>
                    </table>
                    <button
                      type="button"
                      className="action-button secondary"
                      onClick={() => setFlipping(0)}
                    >
                      {t("arrangeFlip")}
                    </button>
                  </li>
                </ul>
              </section>
            )}
            {saddle ? (
              <section aria-label={t("arrangeBooklets")}>
                <h3>{t("arrangeBooklets")}</h3>
                <ul className="arrange-booklets">
                  {state.plan.booklets.map((b) => (
                    <li key={b.number} className="arrange-booklet">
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
                      <BookletSlider
                        key={`${b.number}-${b.textSheets}`}
                        label={t("arrangeSheets")}
                        value={b.textSheets}
                        max={maxSheets}
                        disabled={busy}
                        onCommit={(n) => save((a) => withBookletSize(a, b.number, n))}
                      />
                      <button
                        type="button"
                        className="action-button secondary"
                        onClick={() => setFlipping(b.number)}
                      >
                        {t("arrangeFlip")}
                      </button>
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
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <section aria-label={t("arrangePictures")}>
              <h3>{t("arrangePictures")}</h3>
              <ul className="arrange-booklets">
                {state.arrangement.inserts.map((i) => (
                  <li key={i.id} className="arrange-booklet">
                    <strong>
                      {t("arrangeInsert", {
                        leaves: i.leaves,
                        page: pageBefore(i.at),
                        pages: state.plan.insertPages[i.id] ?? 0,
                      })}
                    </strong>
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
                            data-designed={
                              isDesigned(shownOn(state, i.id, pg.page)) ? "" : undefined
                            }
                            onClick={() => onSelect({ insert: i.id, page: pg.page })}
                          >
                            {t("designPage", { number: pg.at })}
                          </button>
                        );
                      })}
                    </fieldset>
                    {(i.spreads ?? []).map((page) =>
                      spreadFaces(state.plan.pages, i.id, page) ? null : (
                        <p key={page} className="warning">
                          {t("spreadSplit", {
                            first:
                              insertPageNumbers(state.plan, i.id).find((p) => p.page === page)
                                ?.at ?? 0,
                          })}
                        </p>
                      ),
                    )}
                    <button
                      type="button"
                      className="action-button secondary"
                      disabled={busy}
                      onClick={async () => {
                        // Destructive: always asked first.
                        const sure = await confirmDialog({
                          title: t("arrangeRemoveTitle"),
                          message: t("arrangeRemoveMessage"),
                          confirmLabel: t("arrangeRemove"),
                          cancelLabel: t("cancel"),
                          danger: true,
                        });
                        if (sure) await save((a) => withInsert(a, i.id, null));
                      }}
                    >
                      {t("arrangeRemove")}
                    </button>
                  </li>
                ))}
                <li className="arrange-add-card">
                  <button
                    type="button"
                    className="edition-card edition-card-new"
                    aria-haspopup="dialog"
                    aria-label={t("arrangeAddTitle")}
                    title={t("arrangeAddTitle")}
                    disabled={busy}
                    onClick={() => setAdding(true)}
                  >
                    +
                  </button>
                </li>
              </ul>
            </section>
            {error ? (
              <p role="alert" className="error">
                {error}
              </p>
            ) : null}
          </>
        )}
      </div>
      {adding && state ? (
        <Modal
          title={t("arrangeAddTitle")}
          closeLabel={t("close")}
          onClose={() => setAdding(false)}
        >
          <form
            className="arrange-add account-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save((a) =>
                withInsert(a, newInsertId(a.inserts), {
                  id: newInsertId(a.inserts),
                  at: boundary ?? 0,
                  leaves,
                  paper: { kind, gsm: gsmNumber },
                  anchor: null,
                }),
              ).then(() => setAdding(false));
            }}
          >
            <label>
              <span>{t("arrangeAfter")}</span>
              <input
                type="number"
                min={0}
                max={bookPages}
                value={after}
                onChange={(e) => setAfter(e.currentTarget.value)}
              />
              <small>{t("arrangeAfterHelp")}</small>
            </label>
            <label>
              <span>{t("arrangeLeaves")}</span>
              <select
                value={leaves}
                onChange={(e) => setLeaves(Number(e.currentTarget.value) === 2 ? 2 : 1)}
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
              </select>
              {saddle ? <small>{t("arrangePartnerHelp")}</small> : null}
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
                onClick={() => setAdding(false)}
              >
                {t("cancel")}
              </button>
              <button type="submit" className="action-button" disabled={busy || !afterOk || !gsmOk}>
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
