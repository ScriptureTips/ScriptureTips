import { getLocale, getTranslations } from "next-intl/server";
import { editionCollections, editionNoteSources, myCollections } from "../compilations/api.ts";
import { EditionChips, type SelectionItem } from "./EditionChips.tsx";

/**
 * What an edition prints beside its text (book-designer.md §5): the link and annotation
 * collections chosen for it and the translations whose translator's notes it has, all together in
 * alphabetical order, to remove or add to.
 */
export async function EditionSelection({ slug, id }: { slug: string; id: string }) {
  const t = await getTranslations("printing");
  const locale = await getLocale();
  const [collections, chosen, translations] = await Promise.all([
    myCollections(),
    editionCollections(slug, id),
    editionNoteSources(slug, id),
  ]);
  if (!collections || !chosen || !translations)
    return <p className="error">{t("selectionUnavailable")}</p>;
  const items: SelectionItem[] = [
    ...collections.map((c) => ({
      kind: "collection" as const,
      id: c.id,
      label: c.title,
      detail: t("items", { count: c.count }),
      selected: chosen.includes(c.id),
      allowed: true,
    })),
    ...translations.map((n) => ({
      kind: "notes" as const,
      id: n.id,
      label: t("notesLabel", { source: n.abbreviation }),
      // Why it can't be added, where its license doesn't let it.
      detail: n.allowed ? n.name : t("notesNotAllowed"),
      selected: n.included,
      allowed: n.allowed,
    })),
  ].sort((a, b) => a.label.localeCompare(b.label, locale, { numeric: true }));
  return <EditionChips slug={slug} id={id} items={items} hasCollections={collections.length > 0} />;
}
