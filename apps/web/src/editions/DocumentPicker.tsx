"use client";

import { useTranslations } from "next-intl";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { type Doc, type DocCollection, docName } from "../documents/documents.ts";
import { Thumbnail } from "../documents/Thumbnail.tsx";

const POLL_MS = 3000;

/** How many pictures across: *+* shows them bigger, fewer to a row (the owner, 2026-12-12). */
const MOST_ACROSS = 4;
const FEWEST_ACROSS = 2;
const ACROSS_KEY = "st-picker-across";

/** A document for a picture page, from the user's own or one of ScriptureTips' collections. */
export function DocumentPicker({
  onPick,
  onClose,
}: {
  onPick: (doc: Doc) => void;
  onClose: () => void;
}) {
  const t = useTranslations("printing");
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  // Null until it's known whether there are collections to choose between.
  const [library, setLibrary] = useState<DocCollection[] | null>(null);
  // Where the list is from; null while its card hasn't been chosen.
  const [from, setFrom] = useState<string | null>(null);
  const [across, setAcross] = useState(MOST_ACROSS);
  // As last chosen on this device; to begin with two on a phone, where four are too small.
  useEffect(() => {
    const kept = Number(window.localStorage.getItem(ACROSS_KEY));
    if (kept >= FEWEST_ACROSS && kept <= MOST_ACROSS) setAcross(kept);
    else if (window.matchMedia("(max-width: 48rem)").matches) setAcross(FEWEST_ACROSS);
  }, []);
  const show = (n: number) => {
    window.localStorage.setItem(ACROSS_KEY, String(n));
    setAcross(n);
  };
  // The latest list asked for: a slow answer for another source is dropped.
  const asked = useRef(0);
  const load = useCallback(
    async (start: number) => {
      if (!from) return;
      const n = ++asked.current;
      const res = await fetch(`/api/documents?in=${from}&from=${start}`).catch(() => null);
      const page = res?.ok ? ((await res.json()) as { documents: Doc[]; more: boolean }) : null;
      if (n !== asked.current) return;
      setFailed(!page);
      if (!page) return;
      setDocs((d) => [...(start === 0 ? [] : (d ?? [])), ...page.documents]);
      setMore(page.more);
    },
    [from],
  );
  useEffect(() => {
    setDocs(null);
    setMore(false);
    void load(0);
  }, [load]);
  // While a listed file is still being read, the pages shown are fetched again, so it can be
  // chosen as soon as it's ready.
  const reading = docs?.some((d) => d.file.status === "pending") ?? false;
  const shown = docs?.length ?? 0;
  useEffect(() => {
    if (!reading) return;
    const again = async () => {
      const n = asked.current;
      const fresh: Doc[] = [];
      let last = false;
      while (fresh.length < shown) {
        const start = fresh.length;
        const res = await fetch(`/api/documents?in=${from}&from=${start}`).catch(() => null);
        if (!res?.ok) break;
        const page = (await res.json()) as { documents: Doc[]; more: boolean };
        fresh.push(...page.documents);
        last = !page.more;
        if (last || page.documents.length === 0) break;
      }
      // Dropped if another source or page was asked for meanwhile.
      if (n !== asked.current || fresh.length === 0) return;
      setDocs(fresh);
      setMore(!last);
    };
    const timer = window.setInterval(() => void again(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [reading, shown, from]);
  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/document-collections").catch(() => null);
      const found = res?.ok ? ((await res.json()) as { library: DocCollection[] }).library : [];
      setLibrary(found);
      // Only your own: nothing to choose between.
      if (found.length === 0) setFrom("all");
    })();
  }, []);
  const sources = [{ id: "all", title: t("designOwn"), count: null }, ...(library ?? [])];
  const source = sources.find((c) => c.id === from);
  return (
    <Modal title={t("designChoose")} closeLabel={t("close")} onClose={onClose}>
      {failed ? (
        <p role="alert" className="error">
          {t("designDocumentsFailed")}
        </p>
      ) : null}
      {!from && library && library.length > 0 ? (
        <ul className="document-sources" aria-label={t("designSource")}>
          {sources.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => setFrom(c.id)}>
                <strong>{c.title}</strong>
                {c.count === null ? null : <small>{t("designCount", { count: c.count })}</small>}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {from ? (
        <div className="document-source">
          {library && library.length > 0 ? (
            <>
              <button
                type="button"
                className="action-button secondary"
                onClick={() => setFrom(null)}
              >
                {t("designBack")}
              </button>
              <h3>{source?.title}</h3>
            </>
          ) : null}
          <span className="document-zoom">
            <button
              type="button"
              className="action-button secondary"
              aria-label={t("designSmaller")}
              title={t("designSmaller")}
              disabled={across >= MOST_ACROSS}
              onClick={() => show(across + 1)}
            >
              −
            </button>
            <button
              type="button"
              className="action-button secondary"
              aria-label={t("designBigger")}
              title={t("designBigger")}
              disabled={across <= FEWEST_ACROSS}
              onClick={() => show(across - 1)}
            >
              +
            </button>
          </span>
        </div>
      ) : null}
      {docs && docs.length === 0 && from === "all" ? <p>{t("designNoDocuments")}</p> : null}
      <ul className="document-pick" hidden={!from} style={{ "--across": across } as CSSProperties}>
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
      {from && more ? (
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
