"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { type Doc, type DocCollection, docName } from "../documents/documents.ts";
import { Thumbnail } from "../documents/Thumbnail.tsx";

const POLL_MS = 3000;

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
  const [library, setLibrary] = useState<DocCollection[]>([]);
  const [from, setFrom] = useState("all");
  // The latest list asked for: a slow answer for another source is dropped.
  const asked = useRef(0);
  const load = useCallback(
    async (start: number) => {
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
      if (res?.ok) setLibrary(((await res.json()) as { library: DocCollection[] }).library);
    })();
  }, []);
  return (
    <Modal title={t("designChoose")} closeLabel={t("close")} onClose={onClose}>
      {failed ? (
        <p role="alert" className="error">
          {t("designDocumentsFailed")}
        </p>
      ) : null}
      {library.length > 0 ? (
        <div className="account-form">
          <label>
            <span>{t("designSource")}</span>
            <select value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="all">{t("designOwn")}</option>
              {library.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
      {docs && docs.length === 0 && from === "all" ? <p>{t("designNoDocuments")}</p> : null}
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
