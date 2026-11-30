import { english } from "@scripturetips/reference";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { printingAccount } from "../../../../../editions/access.ts";
import { layoutOptions, myEdition, releaseState } from "../../../../../editions/api.ts";
import { type BookChoice, BuildEditor } from "../../../../../editions/BuildEditor.tsx";
import { EditionFrame, editionHref } from "../../../../../editions/EditionFrame.tsx";
import { arrangeBooks } from "../../../../../reader/books.ts";

interface Props {
  params: Promise<{ id: string; release: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("printing"))("buildEditor") };
}

/**
 * A draft release's build editor (book-designer.md §8). A published release isn't opened:
 * viewing its settings is deferred, so it goes back to *Releases*.
 */
export default async function BuildEditorPage({ params }: Props) {
  const account = await printingAccount();
  const { id, release } = await params;
  const [e, state, options, t, tr] = await Promise.all([
    myEdition(id),
    releaseState(release),
    layoutOptions(),
    getTranslations("printing"),
    getTranslations("reader"),
  ]);
  if (!e || !state || state.release.edition.id !== e.id) notFound();
  const back = editionHref(e.id, "releases");
  if (state.release.publishedAt) redirect(back);
  const sections: BookChoice[] = arrangeBooks(
    state.release.books.map((b) => ({
      osis: b.osis,
      chapters: Array.from({ length: b.chapters }, (_, i) => i + 1),
    })),
    account.canon,
  ).map((s) => ({
    id: s.id,
    label: tr(`section.${s.id}`),
    books: s.books.map((b) => ({ osis: b.osis, name: english.name(b.osis, "full", "several") })),
  }));
  if (!options) return <p className="error">{t("unavailable")}</p>;
  return (
    <EditionFrame
      edition={e}
      trail={[{ label: t("pages.releases"), href: back }, { label: t("buildEditor") }]}
      subtitle={state.release.label}
      layout={({ head, crumbs }) => (
        <BuildEditor
          head={head}
          crumbs={crumbs}
          state={state}
          options={options}
          sections={sections}
          handle={account.handle}
          unit={account.unit}
          back={back}
        />
      )}
    />
  );
}
