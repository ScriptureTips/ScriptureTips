import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../../account/api.ts";
import { myCompilations } from "../../compilations/api.ts";
import { compilationChoices, myEditions } from "../../editions/api.ts";
import { ChooseCompilation } from "../../editions/ChooseCompilation.tsx";
import { ChooseModal } from "../../editions/ChooseModal.tsx";
import { editionHref } from "../../editions/EditionFrame.tsx";
import { Breadcrumbs } from "../../ui/Breadcrumbs.tsx";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("printing"))("title") };
}

/**
 * *Bible printing* (book-designer.md §8): a handle first; then a welcome, centered, with a
 * *Get started* card while the user has no editions, else a paragraph about editions and their editions as cards,
 * each opening its editor (at *Releases* once it has a release), and a **+** card last. *Get
 * started* and the **+** open *Choose compilation* in a modal (`ChooseModal`); with no
 * compilations, *Get started* goes to the compilations page instead.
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
  const choices = await compilationChoices();
  const choose = <ChooseCompilation choices={choices} />;
  if (editions.length === 0) {
    const hasCompilations = (await myCompilations()).length > 0;
    return (
      <>
        {crumbs}
        <div className="printing-welcome">
          <h1>{t("welcome")}</h1>
          <p>{t("welcomeText")}</p>
          {hasCompilations ? (
            <ChooseModal className="edition-card edition-card-start" choices={choose}>
              <span className="edition-card-plus" aria-hidden="true">
                +
              </span>
              <span className="edition-card-title">{t("getStarted")}</span>
            </ChooseModal>
          ) : (
            <a className="edition-card edition-card-start" href="/compilations">
              <span className="edition-card-plus" aria-hidden="true">
                +
              </span>
              <span className="edition-card-title">{t("getStarted")}</span>
            </a>
          )}
        </div>
      </>
    );
  }
  return (
    <>
      {crumbs}
      <h1>{t("title")}</h1>
      <p>{t("editionsText")}</p>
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
        <ChooseModal
          className="edition-card edition-card-new"
          label={t("newEdition")}
          choices={choose}
        >
          +
        </ChooseModal>
      </div>
    </>
  );
}
