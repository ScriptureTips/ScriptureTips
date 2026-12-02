"use client";

import { useTranslations } from "next-intl";
import { type CSSProperties, useEffect, useState } from "react";

/**
 * A document's page as an image: its thumbnail for the first page, and for another page of a PDF
 * one the PDF worker makes when it's first asked for (asked about every 1.5 seconds until it's
 * there; the first page's thumbnail stands in if it can't be made).
 */
export function DocumentPageImage({
  id,
  page,
  className,
  style,
}: {
  id: string;
  /** The page, from 1. */
  page: number;
  className?: string;
  style?: CSSProperties;
}) {
  const t = useTranslations("printing");
  const [state, setState] = useState<"waiting" | "done" | "failed">("waiting");
  const own = page > 1;
  useEffect(() => {
    if (!own) return;
    setState("waiting");
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const res = await fetch(`/api/documents/${id}/pages/${page}`, { method: "POST" }).catch(
        () => null,
      );
      const now = res?.ok ? ((await res.json()) as { state: typeof state }).state : "failed";
      if (!live) return;
      setState(now);
      if (now === "waiting") timer = setTimeout(ask, 1500);
    };
    void ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, page, own]);
  if (own && state === "waiting") return <span role="status">{t("flipLoading")}</span>;
  const src =
    own && state === "done"
      ? `/api/documents/${id}/pages/${page}`
      : `/api/documents/${id}/thumbnail`;
  return (
    // biome-ignore lint/performance/noImgElement: a private, per-user image the API serves.
    <img src={src} alt="" className={className} style={style} />
  );
}
