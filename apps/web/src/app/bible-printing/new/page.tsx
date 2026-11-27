import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { CompositionChart } from "../../../compilations/Composition.tsx";
import { printingAccount } from "../../../editions/access.ts";
import { compilationChoices } from "../../../editions/api.ts";
import { ChooseButton } from "../../../editions/ChooseButton.tsx";
import { Breadcrumbs } from "../../../ui/Breadcrumbs.tsx";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("printing"))("chooseTitle") };
}

const SECTIONS = ["ot", "nt", "additional"] as const;

/**
 * *Choose compilation* (book-designer.md §8): the one way to make an edition. Each of the user's
 * compilations as a card: what it's based on, where its text comes from, and its books,
 * chapters and words by section; *Select* asks for the new edition's name.
 */
export default async function ChooseCompilation() {
  await printingAccount();
  const [t, tr, choices] = await Promise.all([
    getTranslations("printing"),
    getTranslations("reader"),
    compilationChoices(),
  ]);
  return (
    <>
      <Breadcrumbs
        trail={[{ label: t("title"), href: "/bible-printing" }, { label: t("chooseTitle") }]}
      />
      <h1>{t("chooseTitle")}</h1>
      <p>{t("chooseIntro")}</p>
      {!choices ? (
        <p className="error">{t("unavailable")}</p>
      ) : choices.length === 0 ? (
        <p>
          <a href="/compilations">{t("needCompilation")}</a>
        </p>
      ) : (
        <div className="choose-cards">
          {choices.map((c) => (
            <article key={c.slug} className="choose-card">
              <div className="choose-card-head">
                <Image src="/brand/logo-128.png" width={64} height={64} alt="" />
                <div>
                  <h2>{c.title}</h2>
                  <div>{t("basedOn", { title: c.base.abbreviation })}</div>
                </div>
              </div>
              <div className="choose-card-body">
                <CompositionChart slug={c.slug} base={c.base.id} choices="" />
                <ul>
                  {SECTIONS.map((s) => {
                    const size = c.sections[s];
                    return (
                      <li key={s}>
                        {tr(`section.${s}`)}:{" "}
                        {size ? t("sectionSize", { ...size }) : t("notApplicable")}
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div className="choose-card-foot">
                <ChooseButton slug={c.slug} title={c.title} />
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
