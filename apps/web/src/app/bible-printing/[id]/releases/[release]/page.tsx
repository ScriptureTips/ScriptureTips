import { english } from "@scripturetips/reference";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { printingAccount } from "../../../../../editions/access.ts";
import { layoutOptions, myEdition, releaseState } from "../../../../../editions/api.ts";
import { BuildEditor } from "../../../../../editions/BuildEditor.tsx";
import type { BookChoice } from "../../../../../editions/buildEditor.ts";
import { EditionFrame } from "../../../../../editions/EditionFrame.tsx";
import { releaseHref } from "../../../../../editions/hrefs.ts";
import { PublishedRelease } from "../../../../../editions/PublishedRelease.tsx";
import { arrangeBooks } from "../../../../../reader/books.ts";

interface Props {
  params: Promise<{ id: string; release: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = await myEdition((await params).id);
  return e ? { title: e.title } : {};
}

/**
 * A release's editor (book-designer.md §8): what *Bible printing*'s cards open. A draft's is the
 * build editor; a published release's is locked, with its PDFs to download and *Make a copy*.
 */
export default async function ReleaseEditorPage({ params }: Props) {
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
  if (state.release.publishedAt)
    return (
      <EditionFrame edition={e} release={state.release}>
        <PublishedRelease release={state.release} />
      </EditionFrame>
    );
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
      release={state.release}
      layout={({ head, figure, actions, crumbs }) => (
        <BuildEditor
          head={head}
          figure={figure}
          actions={actions}
          crumbs={crumbs}
          state={state}
          options={options}
          sections={sections}
          handle={account.handle}
          unit={account.unit}
          back={releaseHref(e.id, state.release.id)}
        />
      )}
    />
  );
}
