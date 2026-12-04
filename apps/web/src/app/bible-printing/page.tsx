import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../../account/api.ts";
import { myCompilations } from "../../compilations/api.ts";
import { LocalDate } from "../../dates.tsx";
import {
  compilationChoices,
  layoutOptions,
  myEditions,
  myReleases,
  type Release,
} from "../../editions/api.ts";
import { ChooseCompilation } from "../../editions/ChooseCompilation.tsx";
import { ChooseModal } from "../../editions/ChooseModal.tsx";
import { releaseHref } from "../../editions/hrefs.ts";
import { Breadcrumbs } from "../../ui/Breadcrumbs.tsx";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("printing"))("title") };
}

/**
 * *Bible printing* (book-designer.md §8): a handle first; then a welcome, centered, with a
 * *Get started* card while the user has no editions, else their releases as cards, grouped under
 * each edition's name, each opening its editor, and a **+** card last. *Get started* and the
 * **+** open *Choose compilation* in a modal (`ChooseModal`); with no compilations, *Get started*
 * goes to the compilations page instead.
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
  const [choices, options, releases] = await Promise.all([
    compilationChoices(),
    layoutOptions(),
    myReleases(),
  ]);
  const choose = <ChooseCompilation choices={choices} options={options} unit={account.unit} />;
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
  // As the edition's releases page had them: the name, then a link with the facts, then the date.
  const card = (e: { id: string; title: string }, r: Release) => {
    const name = r.label ?? e.title;
    return (
      <article key={r.id} className="release-card">
        <h3 className="release-label">{name}</h3>
        <div className="release-card-head">
          <a
            href={releaseHref(e.id, r.id)}
            className="release-open"
            aria-label={t("openRelease", { name })}
          >
            <Image src="/brand/logo-128.png" width={48} height={48} alt="" />
            <div>
              {r.publishedAt ? (
                <div className="release-title">
                  {t("releaseTitle", { version: r.version ?? 0, name: r.name ?? "" })}
                </div>
              ) : null}
              {r.card ? (
                <ul className="release-facts">
                  <li>{t("size", { width: r.card.width, height: r.card.height })}</li>
                  {r.card.pages ? <li>{t("pageCount", { pages: r.card.pages })}</li> : null}
                </ul>
              ) : (
                <span>{t("noSettingsYet")}</span>
              )}
            </div>
          </a>
        </div>
        <div className="release-date">
          {r.publishedAt ? t("publishedOn") : t("createdOn")}{" "}
          <LocalDate at={r.publishedAt ?? r.createdAt} />
        </div>
      </article>
    );
  };
  return (
    <>
      {crumbs}
      <h1>{t("title")}</h1>
      <p>{t("editionsText")}</p>
      {releases ? null : <p className="error">{t("unavailable")}</p>}
      {editions.map((e) => {
        const its = releases?.filter((r) => r.edition.id === e.id) ?? [];
        return (
          <section key={e.id} className="edition-releases" aria-labelledby={`edition-${e.id}`}>
            <h2 id={`edition-${e.id}`}>{e.title}</h2>
            <div className="release-cards">{its.map((r) => card(e, r))}</div>
          </section>
        );
      })}
      <div className="edition-cards">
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
