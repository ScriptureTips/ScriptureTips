"use client";

import { spreadFaces } from "@scripturetips/book/page";
import type { Design } from "@scripturetips/designer";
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
  type PageDesignInfo,
  PICTURE_PAPERS,
  pageBefore,
  spreadOn,
  versionOn,
  withBookletSize,
  withInsert,
  withVersion,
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

  // Changes go one at a time, in the order made. The arrangement's changes wait to be sent until
  // their turn, so each applies to the arrangement as it is by then (after a page saved before
  // it), and one save sends all those waiting.
  const latest = useRef<Arrangement | null>(null);
  const changes = useRef<((a: Arrangement) => Arrangement)[]>([]);
  const waiting = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  // The release's page designs, while a page is designed.
  const [designs, setDesigns] = useState<PageDesignInfo[] | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`${at}/arrangement`).catch(() => null);
    if (!res?.ok) return setError(text(res ? await errorCode(res) : "unavailable"));
    const next = (await res.json()) as ArrangementState;
    if (waiting.current > 0) return;
    latest.current = next.arrangement;
    setState(next);
  }, [at, text]);
  const loadDesigns = useCallback(async () => {
    const res = await fetch(`${api}/page-designs`).catch(() => null);
    if (res?.ok) setDesigns((await res.json()) as PageDesignInfo[]);
  }, [api]);
  // The plan depends on the binding and booklets: asked for again when they change.
  const printKey = JSON.stringify(checkpoint.print);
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
      if (designing) await loadDesigns();
    });
    return queue.current;
  };
  /** Sends a request; the arrangement it leaves (fetched again when `reload`), or its error. */
  const request = async (
    url: string,
    method: string,
    body?: unknown,
    reload = false,
  ): Promise<ArrangementState | { error: string }> => {
    const res = await fetch(url, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    if (!res.ok) return { error: await errorCode(res) };
    if (!reload) return (await res.json()) as ArrangementState;
    const again = await fetch(`${at}/arrangement`);
    return again.ok
      ? ((await again.json()) as ArrangementState)
      : { error: await errorCode(again) };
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
  /**
   * A picture page's design, saved to the version it places (or a new one, the server decides:
   * docs/designer.md §9). Shown at once, saved behind.
   */
  const saveDesign = (insert: string, page: number, design: Design | null) => {
    const shown = `local:${insert}:${page}`;
    setState((s) => {
      if (!s) return s;
      const old = versionOn(s, insert, page);
      return {
        ...s,
        arrangement: withVersion(s.arrangement, insert, page, design ? shown : null),
        versions: design
          ? {
              ...s.versions,
              [shown]: {
                id: shown,
                design: old?.design ?? "",
                content: design,
                updatedAt: new Date().toISOString(),
                latest: true,
                spread: old?.spread ?? false,
              },
            }
          : s.versions,
      };
    });
    void enqueue(() =>
      request(`${at}/pages/${encodeURIComponent(insert)}/${page}`, "PUT", { design }),
    );
  };
  /**
   * Places a version of the release's designs on a page (its latest, or a design's); a spread's
   * takes the page after too (designer.md §5.1).
   */
  const placeVersion = (insert: string, page: number, version: string, spread: boolean) =>
    send((a) => {
      const placed = withVersion(a, insert, page, version);
      return spread ? withVersion(placed, insert, page + 1, null) : placed;
    });
  /** Makes a page a spread with the page after, or one page again, with its design converted. */
  const setSpread = (insert: string, page: number, spread: boolean, design: Design) =>
    enqueue(() =>
      request(`${at}/pages/${encodeURIComponent(insert)}/${page}/spread`, "PUT", {
        spread,
        design,
      }),
    );
  /** Places one version on every page that has its design. */
  const spreadVersion = (design: string, version: string) =>
    enqueue(() => request(`${api}/page-designs/${design}/placements`, "PUT", { version }, true));
  /** Deletes a design: the pages placing it go blank. */
  const deleteDesign = (design: string) =>
    enqueue(() => request(`${api}/page-designs/${design}`, "DELETE", undefined, true));
  /** Copies a design of another release in, then places it on the page. */
  const copyIn = (from: string, insert: string, page: number) =>
    enqueue(async () => {
      const res = await fetch(`${api}/page-designs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ from }),
      });
      if (!res.ok) return { error: await errorCode(res) };
      const list = (await res.json()) as PageDesignInfo[];
      const made = list.at(-1);
      if (!made || !latest.current) return { error: "unavailable" };
      const placed = withVersion(latest.current, insert, page, made.latest.id);
      // A spread takes the page after (designer.md §5.1).
      const body = made.spread ? withVersion(placed, insert, page + 1, null) : placed;
      return request(`${at}/arrangement`, "PUT", body);
    });
  useEffect(() => {
    if (designing) void loadDesigns();
  }, [designing, loadDesigns]);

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

  // The page after a spread opens the spread, on its first page (designer.md §5.1).
  const part = state && selected ? spreadOn(state, selected.insert, selected.page) : undefined;
  const target = selected && part ? { insert: selected.insert, page: part.first } : selected;
  const numbers = state && target ? insertPageNumbers(state.plan, target.insert) : [];
  const picked = designing && target ? numbers.find((p) => p.page === target.page) : undefined;
  const pickedInsert = state?.arrangement.inserts.find((i) => i.id === target?.insert);
  const nextPage = target ? numbers.find((p) => p.page === target.page + 1) : undefined;
  const editor =
    picked && pickedInsert && target && state ? (
      <PageEditor
        key={`${target.insert}-${target.page}-${part ? "spread" : "page"}`}
        design={versionOn(state, target.insert, target.page)?.content}
        version={versionOn(state, target.insert, target.page)}
        spread={{
          on: !!part,
          faces: spreadFaces(state.plan.pages, target.insert, target.page),
          next: nextPage?.at ?? null,
          nextDesigned: isDesigned(versionOn(state, target.insert, target.page + 1)?.content),
        }}
        onMakeSpread={(spread, design) =>
          void setSpread(target.insert, target.page, spread, design)
        }
        designs={designs}
        checkpointId={checkpoint.id}
        releaseId={api.split("/").at(-1) ?? ""}
        pageAt={(insert, page) =>
          insertPageNumbers(state.plan, insert).find((p) => p.page === page)?.at ?? null
        }
        onPlace={(version, spread) =>
          void placeVersion(target.insert, target.page, version, spread)
        }
        onSpread={(design, version) => void spreadVersion(design, version)}
        onDeleteDesign={(design) => void deleteDesign(design)}
        onCopyIn={(from) => void copyIn(from, target.insert, target.page)}
        format={checkpoint.settings.format}
        inner={checkpoint.innerMargin ?? checkpoint.settings.format.margins.inner}
        number={picked.at}
        unit={unit}
        slot={designSlot}
        error={error}
        onSave={(design) => saveDesign(target.insert, target.page, design)}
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
                              isDesigned(
                                (
                                  spreadOn(state, i.id, pg.page)?.version ??
                                  versionOn(state, i.id, pg.page)
                                )?.content,
                              )
                                ? ""
                                : undefined
                            }
                            onClick={() => onSelect({ insert: i.id, page: pg.page })}
                          >
                            {t("designPage", { number: pg.at })}
                          </button>
                        );
                      })}
                    </fieldset>
                    {Object.entries(i.pages ?? {}).map(([page, v]) =>
                      state.versions[v]?.spread &&
                      !spreadFaces(state.plan.pages, i.id, Number(page)) ? (
                        <p key={page} className="warning">
                          {t("spreadSplit", {
                            first:
                              insertPageNumbers(state.plan, i.id).find(
                                (p) => p.page === Number(page),
                              )?.at ?? 0,
                          })}
                        </p>
                      ) : null,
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
