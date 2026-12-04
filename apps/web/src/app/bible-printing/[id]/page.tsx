import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { printingAccount } from "../../../editions/access.ts";
import { editionReleases, myEdition } from "../../../editions/api.ts";
import { releaseHref } from "../../../editions/hrefs.ts";
import { Breadcrumbs } from "../../../ui/Breadcrumbs.tsx";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = await myEdition((await params).id);
  return e ? { title: e.title } : {};
}

/**
 * An edition opens at a release's editor (book-designer.md §8): its newest published release, or
 * else its newest draft. It always has one: it goes with its last.
 */
export default async function EditionPage({ params }: Props) {
  await printingAccount();
  const { id } = await params;
  const [e, releases, t] = await Promise.all([
    myEdition(id),
    editionReleases(id),
    getTranslations("printing"),
  ]);
  if (!e) notFound();
  const first = releases?.[0];
  if (first) redirect(releaseHref(e.id, first.id));
  if (releases) notFound();
  return (
    <>
      <Breadcrumbs trail={[{ label: t("title"), href: "/bible-printing" }, { label: e.title }]} />
      <h1>{e.title}</h1>
      <p className="error">{t("unavailable")}</p>
    </>
  );
}
