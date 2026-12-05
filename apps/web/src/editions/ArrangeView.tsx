"use client";

import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { type Doc, docName } from "../documents/documents.ts";
import { DocumentPageImage } from "../documents/PageImage.tsx";
import { Thumbnail } from "../documents/Thumbnail.tsx";
import type { Checkpoint } from "./api.ts";
import {
  type Arrangement,
  type ArrangementState,
  bookletPages,
  bookletVerses,
  boundaryAfterBookPage,
  CAPTION_MAX,
  DEFAULT_PAGE_DESIGN,
  DEFAULT_PICTURE_PAPER,
  insertPageNumbers,
  type LeafInsert,
  MIN_DPI,
  newInsertId,
  PAGE_AREAS,
  PAGE_FITS,
  PAPER_GSM,
  type PageDesign,
  PICTURE_PAPERS,
  pageBefore,
  printedDpi,
  withBookletSize,
  withDesign,
  withInsert,
} from "./arrangement.ts";
import { FlipView, type PictureSelection } from "./FlipView.tsx";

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
}: {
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
        ) : flippedBooklet && state ? (
          <FlipView
            at={at}
            state={state}
            booklet={flippedBooklet}
            selected={selected}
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
                        onCommit={(n) => save(withBookletSize(state.arrangement, b.number, n))}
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
                            data-designed={i.designs?.[String(pg.page)]?.document ? "" : undefined}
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
              void save(
                withInsert(state.arrangement, newInsertId(state.arrangement.inserts), {
                  id: newInsertId(state.arrangement.inserts),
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
      {designSlot
        ? createPortal(
            <PageDesigner
              state={state}
              checkpoint={checkpoint}
              selected={selected}
              busy={busy}
              onChange={(insert, page, design) =>
                state ? save(withDesign(state.arrangement, insert, page, design)) : undefined
              }
            />,
            designSlot,
          )
        : null}
    </section>
  );
}

/** The documents of the user's, to choose one for a picture page. */
function DocumentPicker({ onPick, onClose }: { onPick: (doc: Doc) => void; onClose: () => void }) {
  const t = useTranslations("printing");
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async (from: number) => {
    const res = await fetch(`/api/documents?in=all&from=${from}`).catch(() => null);
    if (!res?.ok) return setFailed(true);
    const page = (await res.json()) as { documents: Doc[]; more: boolean };
    setDocs((d) => [...(from === 0 ? [] : (d ?? [])), ...page.documents]);
    setMore(page.more);
  }, []);
  useEffect(() => {
    void load(0);
  }, [load]);
  return (
    <Modal title={t("designChoose")} closeLabel={t("close")} onClose={onClose}>
      {failed ? (
        <p role="alert" className="error">
          {t("designDocumentsFailed")}
        </p>
      ) : null}
      {docs && docs.length === 0 ? <p>{t("designNoDocuments")}</p> : null}
      <ul className="document-pick">
        {(docs ?? []).map((doc) => (
          <li key={doc.id}>
            <button
              type="button"
              className="document-pick-item"
              disabled={doc.file.status !== "ready"}
              onClick={() => onPick(doc)}
            >
              <Thumbnail doc={doc} />
              <span>{docName(doc)}</span>
            </button>
          </li>
        ))}
      </ul>
      {more ? (
        <div className="actions">
          <button
            type="button"
            className="action-button secondary"
            onClick={() => void load(docs?.length ?? 0)}
          >
            {t("designMore")}
          </button>
        </div>
      ) : null}
    </Modal>
  );
}

/**
 * The design of the selected picture page, in the toolbox (book-designer.md §6.6): its document
 * (chosen from Documents), how it fits, where on the page, and a caption. Each change is saved.
 */
function PageDesigner({
  state,
  checkpoint,
  selected,
  busy,
  onChange,
}: {
  state: ArrangementState | null;
  checkpoint: Checkpoint;
  selected: PictureSelection | null;
  busy: boolean;
  onChange: (insert: string, page: number, design: PageDesign | null) => void;
}) {
  const t = useTranslations("printing");
  const insert = state?.arrangement.inserts.find((i) => i.id === selected?.insert);
  const design = selected
    ? (insert?.designs?.[String(selected.page)] ?? DEFAULT_PAGE_DESIGN)
    : DEFAULT_PAGE_DESIGN;
  const [choosing, setChoosing] = useState(false);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [caption, setCaption] = useState(design.caption);
  const documentId = design.document;
  // The document's details (its type, pages and pixels), when one is chosen.
  useEffect(() => {
    setDoc(null);
    if (!documentId) return;
    let live = true;
    (async () => {
      const res = await fetch(`/api/documents/${documentId}`).catch(() => null);
      if (res?.ok && live) setDoc((await res.json()) as Doc);
    })();
    return () => {
      live = false;
    };
  }, [documentId]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the caption is typed apart, and reset when another page is chosen.
  useEffect(() => setCaption(design.caption), [selected?.insert, selected?.page, design.caption]);
  if (!selected || !insert) return <p className="arrange-design-hint">{t("designSelect")}</p>;
  const change = (c: Partial<PageDesign>) =>
    onChange(selected.insert, selected.page, { ...design, ...c });
  const f = checkpoint.settings.format;
  // The room the document has, in mm: out to the bleed edge, or inside the margins less a
  // caption's lines.
  const box =
    design.area === "bleed"
      ? { width: f.width + 2 * f.bleed, height: f.height + 2 * f.bleed }
      : {
          width: f.width - f.margins.inner - f.margins.outer,
          height:
            f.height -
            f.margins.top -
            f.margins.bottom -
            (design.caption ? 3 * f.fontSize * 0.3528 : 0),
        };
  const pixels =
    doc?.file.width && doc.file.height ? { width: doc.file.width, height: doc.file.height } : null;
  const dpi = pixels ? printedDpi(pixels, box, design.fit) : null;
  const pages = doc?.file.type === "pdf" ? (doc.file.pages ?? 1) : 1;
  return (
    <div className="arrange-design account-form">
      <h3>{t("designHeading")}</h3>
      <div className="arrange-design-document">
        {doc ? (
          <>
            {design.documentPage > 1 ? (
              <DocumentPageImage
                id={doc.id}
                page={design.documentPage}
                className="document-thumb"
              />
            ) : (
              <Thumbnail doc={doc} />
            )}
            <span>{docName(doc)}</span>
          </>
        ) : (
          <span>{documentId ? t("designLoading") : t("designNoDocument")}</span>
        )}
      </div>
      <div className="actions">
        <button
          type="button"
          className="action-button secondary"
          disabled={busy}
          onClick={() => setChoosing(true)}
        >
          {t(documentId ? "designChange" : "designChoose")}
        </button>
        {documentId ? (
          <button
            type="button"
            className="action-button secondary"
            disabled={busy}
            onClick={() => change({ document: null, documentPage: 1 })}
          >
            {t("designClear")}
          </button>
        ) : null}
      </div>
      {pages > 1 ? (
        <label>
          <span>{t("designDocumentPage", { pages })}</span>
          <input
            type="number"
            min={1}
            max={pages}
            step={1}
            value={design.documentPage}
            disabled={busy}
            onChange={(e) => {
              const n = Math.round(Number(e.currentTarget.value));
              if (n >= 1 && n <= pages) change({ documentPage: n });
            }}
          />
        </label>
      ) : null}
      <label>
        <span>{t("designFit")}</span>
        <select
          value={design.fit}
          disabled={busy}
          onChange={(e) => change({ fit: e.currentTarget.value as PageDesign["fit"] })}
        >
          {PAGE_FITS.map((v) => (
            <option key={v} value={v}>
              {t(`designFits.${v}`)}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>{t("designArea")}</span>
        <select
          value={design.area}
          disabled={busy}
          onChange={(e) => change({ area: e.currentTarget.value as PageDesign["area"] })}
        >
          {PAGE_AREAS.map((v) => (
            <option key={v} value={v}>
              {t(`designAreas.${v}`)}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>{t("designCaption")}</span>
        <textarea
          rows={2}
          maxLength={CAPTION_MAX}
          value={caption}
          disabled={busy}
          onChange={(e) => setCaption(e.currentTarget.value)}
          onBlur={() => {
            if (caption !== design.caption) change({ caption });
          }}
        />
      </label>
      {dpi !== null && dpi < MIN_DPI ? (
        <p role="alert" className="warning">
          {t("designLowDpi", { dpi, min: MIN_DPI })}
        </p>
      ) : dpi !== null ? (
        <small>{t("designDpi", { dpi })}</small>
      ) : null}
      {choosing ? (
        <DocumentPicker
          onClose={() => setChoosing(false)}
          onPick={(d) => {
            setChoosing(false);
            change({ document: d.id, documentPage: 1 });
          }}
        />
      ) : null}
    </div>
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
