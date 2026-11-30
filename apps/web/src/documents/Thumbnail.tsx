"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { Doc } from "./documents.ts";

/**
 * A document's thumbnail (made by the PDF worker after the upload), fitted in a square; until it's
 * made, or when the file is unreadable or the image fails to load, the file's type in its place.
 */
export function Thumbnail({ doc, large = false }: { doc: Doc; large?: boolean }) {
  const t = useTranslations("documents");
  const [failed, setFailed] = useState(false);
  const className = `document-thumb${large ? " document-thumb-large" : ""}`;
  if (doc.file.status !== "ready" || failed)
    return (
      <span
        className={`${className} document-thumb-none`}
        data-status={doc.file.status}
        aria-hidden="true"
      >
        {doc.file.status === "pending" ? "…" : t(`types.${doc.file.type}`)}
      </span>
    );
  return (
    // biome-ignore lint/performance/noImgElement: a private, per-user image the API serves; Next's optimizer would proxy and cache it.
    <img
      className={className}
      src={`/api/documents/${doc.id}/thumbnail`}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
