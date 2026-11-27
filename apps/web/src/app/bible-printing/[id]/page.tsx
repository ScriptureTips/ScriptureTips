import type { Metadata } from "next";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../../../account/api.ts";
import { myEdition } from "../../../compilations/api.ts";
import { EditionMenu } from "../../../editions/EditionMenu.tsx";
import { EditionReader, type ReaderAddress } from "../../../editions/EditionReader.tsx";
import { Breadcrumbs } from "../../../ui/Breadcrumbs.tsx";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<ReaderAddress>;
}

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const e = await myEdition((await params).id);
  return e ? { title: e.title } : {};
}

/**
 * One edition (book-designer.md §8): its name, the ☰ (build a release, delete) and its text to
 * read, laid out as
 * the compilation editor is (`EditionReader`).
 */
export default async function EditionPage({ params, searchParams }: Props) {
  const { id } = await params;
  const [account, e] = await Promise.all([currentAccount(), myEdition(id)]);
  if (!account) redirect("/sign-in");
  if (!e) notFound();
  const t = await getTranslations("printing");
  return (
    <>
      <Breadcrumbs trail={[{ label: t("title"), href: "/bible-printing" }, { label: e.title }]} />
      <EditionReader
        id={e.id}
        slug={e.compilation.slug}
        canon={account.canon}
        asked={await searchParams}
        menu={<EditionMenu slug={e.compilation.slug} id={e.id} title={e.title} />}
        heading={
          <h1 className="compilation-heading">
            <Image
              src="/brand/logo-128.png"
              width={128}
              height={128}
              alt=""
              className="heading-logo"
            />
            {e.title}
          </h1>
        }
      />
    </>
  );
}
