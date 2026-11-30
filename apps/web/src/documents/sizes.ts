"use client";

import { useTranslations } from "next-intl";
import type { Doc, PageSize } from "./documents.ts";

/**
 * Words for a document's sizes: a page size by its name ("A4", "A3 landscape") or in mm, a PDF's
 * sizes in a few words for its line, and an image's print size.
 */
export function useSizes() {
  const t = useTranslations("documents");
  const name = (s: PageSize): string =>
    s.paper
      ? `${t(`paper.${s.paper}`)}${s.landscape ? ` ${t("landscape")}` : ""}`
      : t("mmSize", { width: s.width, height: s.height });
  /** A size with its measurements too: "A4 (210 × 297 mm)". */
  const full = (s: PageSize): string =>
    s.paper ? t("namedSize", { name: name(s), width: s.width, height: s.height }) : name(s);
  /** What a line says of a document's size: a PDF's one size (or "Mixed sizes"), an image's print size. */
  const short = (doc: Doc): string | null => {
    const sizes = doc.file.pageSizes;
    const [only, ...more] = sizes ?? [];
    if (only) return more.length > 0 ? t("mixedSizes") : name(only);
    const print = doc.file.printSize;
    if (!print) return null;
    return print.upTo
      ? t("printsUpTo", { size: t(`paper.${print.upTo}`), dpi: print.dpi })
      : t("printsAt", { width: print.width, height: print.height, dpi: print.dpi });
  };
  return { name, full, short };
}
