import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { printingAccount } from "../../../../editions/access.ts";
import { editionNoteSources, myEdition } from "../../../../editions/api.ts";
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
 * The edition's *Translator's Notes* (book-designer.md §8): each translation with notes as a
 * card, with a box that puts them into the edition. One whose license doesn't let its notes go
 * in is greyed and can't be ticked: its text prints without them.
 */
export default async function EditionTranslatorNotes({ params }: Props) {
  await printingAccount();
  const { id } = await params;
  const [e, listed, t] = await Promise.all([
    myEdition(id),
    editionNoteSources(id),
    getTranslations("printing"),
  ]);
  if (!e) notFound();
  const sources = listed?.translations ?? null;
  return (
    <EditionFrame edition={e} page="notes" trail={[{ label: t("pages.notes") }]}>
      {!sources ? (
        <p className="error">{t("unavailable")}</p>
      ) : sources.length === 0 ? (
        <p>{t("noTranslatorNotes")}</p>
      ) : (
        <div className="include-cards">
          {sources.map((s) => (
            <article
              key={s.id}
              className={
                s.allowed ? "include-card select-card" : "include-card select-card excluded"
              }
              aria-disabled={s.allowed ? undefined : true}
            >
              <h2>
                {s.abbreviation} <small>{s.name}</small>
              </h2>
              <div>{t("noteWords", { notes: s.notes, chapters: s.chapters, words: s.words })}</div>
              {s.allowed ? null : <p className="include-why">{t("notesNotAllowed")}</p>}
              <IncludeBox
                url={`/api/editions/${e.id}/translator-notes/${s.id}`}
                included={s.included}
                disabled={!s.allowed}
                label={t("includeNamed", { name: s.abbreviation })}
              />
            </article>
          ))}
        </div>
      )}
    </EditionFrame>
  );
}
