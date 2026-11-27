import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { printingAccount } from "../../../../editions/access.ts";
import { myEdition } from "../../../../editions/api.ts";
import { EditionFrame } from "../../../../editions/EditionFrame.tsx";
import { EditionReader, type ReaderAddress } from "../../../../editions/EditionReader.tsx";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<ReaderAddress>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = await myEdition((await params).id);
  return e ? { title: e.title } : {};
}

/** The edition's *Reader* (book-designer.md §8): its text as it prints, a chapter at a time. */
export default async function EditionReaderPage({ params, searchParams }: Props) {
  const account = await printingAccount();
  const { id } = await params;
  const [e, t] = await Promise.all([myEdition(id), getTranslations("printing")]);
  if (!e) notFound();
  return (
    <EditionFrame edition={e} page="reader" trail={[{ label: t("pages.reader") }]}>
      <EditionReader edition={e} canon={account.canon} asked={await searchParams} />
    </EditionFrame>
  );
}
