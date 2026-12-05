"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { type Doc, docName } from "../documents/documents.ts";
import { Thumbnail } from "../documents/Thumbnail.tsx";

/** The documents of the user's, to choose one for a picture page. */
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
