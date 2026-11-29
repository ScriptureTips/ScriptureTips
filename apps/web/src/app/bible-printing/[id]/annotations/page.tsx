import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { printingAccount } from "../../../../editions/access.ts";
import { editionCollections, myEdition } from "../../../../editions/api.ts";
import { EditionFrame } from "../../../../editions/EditionFrame.tsx";
import { IncludeBox } from "../../../../editions/IncludeBox.tsx";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = await myEdition((await params).id);
  return e ? { title: e.title } : {};
}

/**
 * The edition's *Annotations* (book-designer.md §8): the user's collections as cards, each with
 * a box that puts its links and annotations into the edition.
 */
export default async function EditionAnnotations({ params }: Props) {
  await printingAccount();
  const { id } = await params;
  const [e, chosen, t] = await Promise.all([
    myEdition(id),
    editionCollections(id),
    getTranslations("printing"),
  ]);
  if (!e) notFound();
  const collections = chosen?.collections ?? null;
  return (
    <EditionFrame edition={e} page="annotations" trail={[{ label: t("pages.annotations") }]}>
      {!collections ? (
        <p className="error">{t("unavailable")}</p>
      ) : collections.length === 0 ? (
        <p>{t("noAnnotations")}</p>
      ) : (
        <div className="include-cards">
          {collections.map((c) => (
            <article key={c.id} className="include-card select-card">
              <h2>{c.title}</h2>
              <div>
                {t("linkWords", {
                  links: c.links,
                  annotations: c.annotations,
                  chapters: c.chapters,
                  words: c.words,
                })}
              </div>
              <IncludeBox
                url={`/api/editions/${e.id}/collections/${c.id}`}
                included={c.included}
                label={t("includeNamed", { name: c.title })}
              />
            </article>
          ))}
        </div>
      )}
    </EditionFrame>
  );
}
