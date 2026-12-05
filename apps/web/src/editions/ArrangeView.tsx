"use client";

import type { ElementsDesign } from "@scripturetips/book/page";
import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import type { Checkpoint } from "./api.ts";
import {
  type Arrangement,
  type ArrangementState,
  bookletPages,
  bookletVerses,
  boundaryAfterBookPage,
  DEFAULT_PICTURE_PAPER,
  insertPageNumbers,
  isDesigned,
  type LeafInsert,
  newInsertId,
  PAPER_GSM,
  PICTURE_PAPERS,
  pageBefore,
  withBookletSize,
  withDesign,
  withInsert,
} from "./arrangement.ts";
import { FlipView, type PictureSelection } from "./FlipView.tsx";
import type { MeasureUnit } from "./measure.tsx";
import { PageEditor } from "./PageEditor.tsx";

/**
 * Arranging a built print (book-designer.md §6.6), in the build editor's main column: the
 * booklets, and the leaves of pictures inserted between the text's pages, each with its paper.
 * Each change is saved at once (the server works out the plan); *Make the PDFs* then makes the
 * print again with it (the toolbox's *Generate pages*).
 */
export function ArrangeView({
  api,
  checkpoint,
  onChanged,
  designSlot,
  selected,
  onSelect,
  designing,
  unit,
}: {
  /** The *Image* tool is chosen: the selected picture page is shown to be designed. */
  designing: boolean;
  /** The account's preferred unit. */
  unit: MeasureUnit;
  /** `/api/releases/{id}`. */
  api: string;
  checkpoint: Checkpoint;
  /** The checkpoint's state changed (saved, or its PDFs asked for). */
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
  const at = `${api}/checkpoints/${checkpoint.id}`;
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

  // Saves go one at a time, each sending the arrangement as it is by then, so a change made while
  // another is on its way isn't lost.
  const latest = useRef<Arrangement | null>(null);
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
  const printKey = JSON.stringify(checkpoint.print);
  // biome-ignore lint/correctness/useExhaustiveDependencies: printKey is the trigger.
  useEffect(() => {
    void load();
  }, [load, printKey]);

  const send = (change: (a: Arrangement) => Arrangement): Promise<void> => {
    if (!latest.current) return Promise.resolve();
    latest.current = change(latest.current);
    waiting.current++;
    setError(null);
    queue.current = queue.current.then(async () => {
      // A later save is waiting: it sends this change too.
      if (--waiting.current > 0) return;
      const res = await fetch(`${at}/arrangement`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(latest.current),
      }).catch(() => null);
      if (res?.ok) {
        const next = (await res.json()) as ArrangementState;
        if (waiting.current === 0) {
          latest.current = next.arrangement;
          setState(next);
        }
        onChanged();
      } else {
        setError(text(res ? await errorCode(res) : "unavailable"));
        await load();
      }
    });
    return queue.current;
  };
  /** A change to the booklets or leaves: their controls wait for the new plan. */
  const save = async (change: (a: Arrangement) => Arrangement) => {
    setBusy(true);
    await send(change);
    setBusy(false);
  };
  /** A picture page's design: shown at once, saved behind. */
  const saveDesign = (insert: string, page: number, design: ElementsDesign | null) => {
    const change = (a: Arrangement) => withDesign(a, insert, page, design);
    setState((s) => (s ? { ...s, arrangement: change(s.arrangement) } : s));
    void send(change);
  };

  // The checkpoint's own binding decides, not a plan loaded before it changed.
  const saddle = checkpoint.print.binding === "saddle";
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
  const flippedBooklet = state?.plan.booklets.find((b) => b.number === flipping) ?? null;
  const maxSheets = checkpoint.print.booklet?.sheets ?? 8;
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

  const picked =
    designing && state && selected
      ? insertPageNumbers(state.plan, selected.insert).find((p) => p.page === selected.page)
      : undefined;
  const pickedInsert = state?.arrangement.inserts.find((i) => i.id === selected?.insert);
  const editor =
    picked && pickedInsert && selected ? (
      <PageEditor
        key={`${selected.insert}-${selected.page}`}
        design={pickedInsert.designs?.[String(selected.page)]}
        format={checkpoint.settings.format}
        inner={checkpoint.innerMargin ?? checkpoint.settings.format.margins.inner}
        number={picked.at}
        unit={unit}
        slot={designSlot}
        error={error}
        onSave={(design) => saveDesign(selected.insert, selected.page, design)}
        onBack={() => onSelect(null)}
      />
    ) : null;

  return (
    <section className="arrange account-form" aria-label={t("arrangeTitle")}>
      <h2>{t("arrangeTitle")}</h2>
      {editor}
      {/* Kept while a page is designed, so *Back* finds the cards, or the flipping, as left. */}
      <div className="arrange-body" hidden={!!editor}>
        {!state ? (
          error ? (
            <p role="alert" className="error">
              {error}
            </p>
          ) : (
            <p role="status">{t("arrangeLoading")}</p>
          )
        ) : flippedBooklet && state ? (
          <FlipView
            at={at}
            state={state}
            booklet={flippedBooklet}
            selected={selected}
            format={checkpoint.settings.format}
            onSelect={onSelect}
            onBack={() => setFlipping(null)}
            onInsert={(afterPage) => {
              setAfter(String(afterPage));
              setAdding(true);
            }}
          />
        ) : (
          <>
            <p>{t("arrangeSummary", { pages: state.plan.pages.length, text: textPages })}</p>
            {state.plan.dropped.length > 0 ? (
              <p className="warning">{t("arrangeDropped", { count: state.plan.dropped.length })}</p>
            ) : null}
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
                              isDesigned(i.designs?.[String(pg.page)]) ? "" : undefined
                            }
                            onClick={() => onSelect({ insert: i.id, page: pg.page })}
                          >
                            {t("designPage", { number: pg.at })}
                          </button>
                        );
                      })}
                    </fieldset>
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
