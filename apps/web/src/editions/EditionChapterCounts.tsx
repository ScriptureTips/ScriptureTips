import { getTranslations } from "next-intl/server";
import { editionChapter } from "./chapter.ts";

/**
 * Under an edition's selection: how many links, annotations and translator's notes it puts on the
 * chapter shown. Nothing when they can't be had (the text's area says so).
 */
export async function EditionChapterCounts({
  slug,
  id,
  chapter,
}: {
  slug: string;
  id: string;
  /** The chapter's reference, in the compilation's numbering. */
  chapter: string;
}) {
  const found = await editionChapter(slug, id, chapter);
  if (!found) return null;
  const t = await getTranslations("printing");
  const { links, annotations, translatorNotes } = found;
  return (
    <p className="edition-counts">{t("noteCounts", { links, annotations, translatorNotes })}</p>
  );
}
