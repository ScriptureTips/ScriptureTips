import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../../account/api.ts";
import { myCompilations } from "../../compilations/api.ts";
import { myEditions } from "../../editions/api.ts";
import { editionHref } from "../../editions/EditionFrame.tsx";
import { Breadcrumbs } from "../../ui/Breadcrumbs.tsx";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("printing"))("title") };
}

/**
 * *Bible printing* (book-designer.md §8): a handle first; then a welcome with *Get started*
 * while the user has no editions, else their editions as cards, each opening its editor (at
 * *Publications* once it has a release), and a **+** card last that goes to *Choose
 * compilation*.
 */
export default async function BiblePrinting() {
  const account = await currentAccount();
  if (!account) redirect("/sign-in");
  const t = await getTranslations("printing");
  const crumbs = <Breadcrumbs trail={[{ label: t("title") }]} />;
  if (!account.handle)
    return (
      <>
        {crumbs}
        <h1>{t("title")}</h1>
        <p>
          <a href="/account">{t("needHandle")}</a>
        </p>
      </>
    );
  const editions = await myEditions();
  if (!editions)
    return (
      <>
        {crumbs}
        <h1>{t("title")}</h1>
        <p className="error">{t("unavailable")}</p>
      </>
    );
  if (editions.length === 0) {
    const hasCompilations = (await myCompilations()).length > 0;
    return (
      <>
        {crumbs}
        <div className="printing-welcome">
          <h1>{t("welcome")}</h1>
          <p>{t("welcomeText")}</p>
          <a
            className="action-button"
            href={hasCompilations ? "/bible-printing/new" : "/compilations"}
          >
            {t("getStarted")}
          </a>
        </div>
      </>
    );
  }
  return (
    <>
      {crumbs}
      <h1>{t("title")}</h1>
      <div className="edition-cards">
        {editions.map((e) => (
          <a
            key={e.id}
            className="edition-card"
            href={editionHref(e.id, e.releases > 0 ? "releases" : "annotations")}
          >
            <Image src="/brand/logo-128.png" width={64} height={64} alt="" />
            <h2>{e.title}</h2>
          </a>
        ))}
        <a
          className="edition-card edition-card-new"
          href="/bible-printing/new"
          aria-label={t("newEdition")}
          title={t("newEdition")}
        >
          +
        </a>
      </div>
    </>
  );
}
