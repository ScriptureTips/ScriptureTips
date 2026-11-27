// Parked (2026-11-27): not a route while the page is redesigned from the owner's wireframes.
import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../../account/api.ts";
import { allMyEditions, myCompilations } from "../../compilations/api.ts";
import { NewEditionForm } from "../../compilations/forms.tsx";
import { ModalButton } from "../../compilations/ModalButton.tsx";
import { Breadcrumbs } from "../../ui/Breadcrumbs.tsx";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("printing"))("title") };
}

/**
 * The signed-in user's editions (book-designer.md §8) as cards, each with the compilation it's
 * based on and its releases (number and name), and under them a button opening the form that
 * adds one. A card opens the edition; a release's row opens that release.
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
  const [editions, compilations] = await Promise.all([allMyEditions(), myCompilations()]);
  const tr = await getTranslations("release");
  return (
    <>
      {crumbs}
      <div className="compilations">
        <h1>{t("title")}</h1>
        <p>{t("intro")}</p>
        {compilations.length === 0 ? (
          <p>
            <a href="/compilations">{t("needCompilation")}</a>
          </p>
        ) : (
          <>
            {editions.length === 0 ? (
              <p>{t("none")}</p>
            ) : (
              <ul className="compilation-cards">
                {editions.map((e) => (
                  <li key={e.id} className="compilation-card">
                    <div className="compilation-card-icon">
                      <Image src="/brand/logo-128.png" width={128} height={128} alt="" />
                    </div>
                    <div className="compilation-card-body">
                      {/* The link covers the whole card (globals.css). */}
                      <a href={`/bible-printing/${e.id}`} className="compilation-card-title">
                        {e.title}
                      </a>
                      <p className="edition-source">
                        {t("basedOn", { title: e.compilation.title })}
                      </p>
                      {e.releases.length > 0 ? (
                        <div className="edition-releases">
                          <h2 id={`releases-${e.id}`}>{t("releases")}</h2>
                          <ul aria-labelledby={`releases-${e.id}`}>
                            {e.releases.map((r) => (
                              <li key={r.id}>
                                <a href={`/bible-printing/${e.id}/releases/${r.id}`}>
                                  {tr("heading", { number: r.number, title: r.title })}
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="list-add">
              <ModalButton label={t("newButton")} title={t("new")} closeLabel={t("close")}>
                <NewEditionForm compilations={compilations} />
              </ModalButton>
            </div>
          </>
        )}
      </div>
    </>
  );
}
