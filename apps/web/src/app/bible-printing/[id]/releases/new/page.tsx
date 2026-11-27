import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { printingAccount } from "../../../../../editions/access.ts";
import { myEdition } from "../../../../../editions/api.ts";
import { EditionFrame, editionHref } from "../../../../../editions/EditionFrame.tsx";
import { NewRelease } from "../../../../../editions/NewRelease.tsx";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("printing"))("buildEditor") };
}

/** A new release: copied from the edition, then its build editor (book-designer.md §8). */
export default async function NewReleasePage({ params }: Props) {
  await printingAccount();
  const { id } = await params;
  const [e, t] = await Promise.all([myEdition(id), getTranslations("printing")]);
  if (!e) notFound();
  const back = editionHref(e.id, "releases");
  return (
    <EditionFrame
      edition={e}
      trail={[{ label: t("pages.releases"), href: back }, { label: t("buildEditor") }]}
      layout={({ head, crumbs }) => (
        <div className="edition-editor">
          <aside className="edition-aside">{head}</aside>
          <div className="edition-main">
            {crumbs}
            <NewRelease edition={e.id} back={back} />
          </div>
        </div>
      )}
    />
  );
}
