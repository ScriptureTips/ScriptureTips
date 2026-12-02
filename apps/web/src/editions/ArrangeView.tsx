"use client";

import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import type { Checkpoint } from "./api.ts";
import {
  type Arrangement,
  type ArrangementState,
  bookletPages,
  bookletVerses,
  boundaryAfter,
  DEFAULT_PICTURE_PAPER,
  type LeafInsert,
  newInsertId,
  PAPER_GSM,
  PICTURE_PAPERS,
  pageBefore,
  withBookletSize,
  withInsert,
} from "./arrangement.ts";

/**
 * Arranging a built print (book-designer.md §6.6), in the build editor's main column: the
 * booklets, and the leaves of pictures inserted between the text's pages, each with its paper.
 * Each change is saved at once (the server works out the plan); *Make the PDFs* then makes the
 * print again with it (the toolbox's *Build PDF*).
 */
export function ArrangeView({
  api,
  checkpoint,
  onChanged,
}: {
  /** `/api/releases/{id}`. */
  api: string;
  checkpoint: Checkpoint;
  /** The checkpoint's state changed (saved, or its PDFs asked for). */
  onChanged: () => void;
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const at = `${api}/checkpoints/${checkpoint.id}`;
  const [state, setState] = useState<ArrangementState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  // The new insert: the text page it goes after (0: before the first), and what it's printed on.
  const [after, setAfter] = useState("0");
  const [leaves, setLeaves] = useState<1 | 2>(1);
  const [kind, setKind] = useState<LeafInsert["paper"]["kind"]>(DEFAULT_PICTURE_PAPER.kind);
  const [gsm, setGsm] = useState(String(DEFAULT_PICTURE_PAPER.gsm));

  const load = useCallback(async () => {
    const res = await fetch(`${at}/arrangement`).catch(() => null);
    if (!res?.ok) return setError(text(res ? await errorCode(res) : "unavailable"));
    setState((await res.json()) as ArrangementState);
  }, [at, text]);
  // The plan depends on the binding and booklets: asked for again when they change.
  const printKey = JSON.stringify(checkpoint.print);
  // biome-ignore lint/correctness/useExhaustiveDependencies: printKey is the trigger.
  useEffect(() => {
    void load();
  }, [load, printKey]);

  const save = async (next: Arrangement) => {
    setBusy(true);
    setError(null);
    const res = await fetch(`${at}/arrangement`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(next),
    }).catch(() => null);
    if (res?.ok) {
      setState((await res.json()) as ArrangementState);
      onChanged();
    } else setError(text(res ? await errorCode(res) : "unavailable"));
    setBusy(false);
  };

  // The checkpoint's own binding decides, not a plan loaded before it changed.
  const saddle = checkpoint.print.binding === "saddle";
  const textPages = state?.map.length ?? 0;
  const maxSheets = checkpoint.print.booklet?.sheets ?? 8;
  const gsmNumber = Number(gsm);
  const gsmOk =
    Number.isInteger(gsmNumber) && gsmNumber >= PAPER_GSM.min && gsmNumber <= PAPER_GSM.max;
  const pageNumber = Number(after);
  const afterOk = Number.isInteger(pageNumber) && pageNumber >= 0 && pageNumber <= textPages;

  return (
    <section className="arrange account-form" aria-label={t("arrangeTitle")}>
      <h2>{t("arrangeTitle")}</h2>
      <div className="arrange-body">
        {!state ? (
          error ? (
            <p role="alert" className="error">
              {error}
            </p>
          ) : (
            <p role="status">{t("arrangeLoading")}</p>
          )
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
                        onCommit={(n) => save(withBookletSize(state.arrangement, b.number, n))}
                      />
                      {b.fixed ? (
                        <button
                          type="button"
                          className="action-button secondary"
                          disabled={busy}
                          onClick={() => save(withBookletSize(state.arrangement, b.number, null))}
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
                        if (sure) await save(withInsert(state.arrangement, i.id, null));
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
              {adding ? (
                <Modal
                  title={t("arrangeAddTitle")}
                  closeLabel={t("close")}
                  onClose={() => setAdding(false)}
                >
                  <form
                    className="arrange-add account-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void save(
                        withInsert(state.arrangement, newInsertId(state.arrangement.inserts), {
                          id: newInsertId(state.arrangement.inserts),
                          at: boundaryAfter(pageNumber),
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
                        max={textPages}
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
                      <select
                        value={kind}
                        onChange={(e) => setKind(e.currentTarget.value as typeof kind)}
                      >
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
                      <button
                        type="submit"
                        className="action-button"
                        disabled={busy || !afterOk || !gsmOk}
                      >
                        {t("arrangeAdd")}
                      </button>
                    </div>
                  </form>
                </Modal>
              ) : null}
            </section>
            {error ? (
              <p role="alert" className="error">
                {error}
              </p>
            ) : null}
          </>
        )}
      </div>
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
