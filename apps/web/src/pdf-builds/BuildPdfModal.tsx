"use client";

import { useTranslations } from "next-intl";
import type { Edition, PdfBuild } from "../compilations/api.ts";
import { ModalButton } from "../compilations/ModalButton.tsx";
import { PdfBuilds } from "./PdfBuilds.tsx";

/**
 * The *Build PDF* button and its modal: a compilation's editions and PDF builds (book-designer.md
 * §8). It's on no page at the moment: it was on the compilation page, and is to be used again on
 * the Bible printing page, in a different way.
 */
export function BuildPdfModal({
  slug,
  builds,
  editions,
}: {
  slug: string;
  builds: PdfBuild[];
  editions: Edition[];
}) {
  const t = useTranslations("pdfBuilds");
  const tc = useTranslations("compilations");
  return (
    <ModalButton label={t("button")} title={t("title")} closeLabel={tc("close")}>
      <p>{t("intro")}</p>
      <PdfBuilds slug={slug} initial={builds} editions={editions} />
    </ModalButton>
  );
}
