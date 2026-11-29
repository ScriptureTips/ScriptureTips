import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { printingAccount } from "../../../../editions/access.ts";
import { myEdition } from "../../../../editions/api.ts";
import { EditionFrame } from "../../../../editions/EditionFrame.tsx";
import { EditionSettings } from "../../../../editions/EditionSettings.tsx";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = await myEdition((await params).id);
  return e ? { title: e.title } : {};
}

/** The edition's *Settings* (book-designer.md §8): its name and description, and deleting it. */
export default async function EditionSettingsPage({ params }: Props) {
  await printingAccount();
  const { id } = await params;
  const [e, t] = await Promise.all([myEdition(id), getTranslations("printing")]);
  if (!e) notFound();
  return (
    <EditionFrame edition={e} page="settings" trail={[{ label: t("pages.settings") }]}>
      <EditionSettings id={e.id} title={e.title} description={e.description} />
    </EditionFrame>
  );
}
