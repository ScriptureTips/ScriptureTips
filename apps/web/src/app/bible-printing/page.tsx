import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../../account/api.ts";
import { Breadcrumbs } from "../../ui/Breadcrumbs.tsx";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("printing"))("title") };
}

/**
 * A placeholder while *Bible printing* is redesigned from the owner's wireframes. The page it
 * replaces, and the release and build pages, are kept beside their routes as `page.parked.tsx`.
 */
export default async function BiblePrinting() {
  if (!(await currentAccount())) redirect("/sign-in");
  const t = await getTranslations("printing");
  return (
    <>
      <Breadcrumbs trail={[{ label: t("title") }]} />
      <h1>{t("title")}</h1>
      <p>{t("redesign")}</p>
    </>
  );
}
