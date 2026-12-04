import Image from "next/image";
import { getFormatter, getTranslations } from "next-intl/server";
import { CompositionChart } from "../compilations/Composition.tsx";
import type { CompilationChoice, LayoutOptions } from "./api.ts";
import { ChooseButton } from "./ChooseButton.tsx";
import type { MeasureUnit } from "./measure.tsx";

const SECTIONS = ["ot", "nt", "additional"] as const;

/**
 * *Choose compilation*'s content (book-designer.md §8), in its modal (`ChooseModal`): the one way
 * to make an edition. Each of the user's compilations as a card: what it's based on, where its
 * text comes from, and its books, chapters and words by section; *Select* asks for the new
 * edition's name and paper size.
 */
export async function ChooseCompilation({
  choices,
  options,
  unit,
}: {
  choices: CompilationChoice[] | null;
  options: LayoutOptions | null;
  /** The account's preferred unit, for the paper size. */
  unit: MeasureUnit;
}) {
  const [t, tr, format] = await Promise.all([
    getTranslations("printing"),
    getTranslations("reader"),
    getFormatter(),
  ]);
  return (
    <>
      <p className="modal-intro">{t("chooseIntro")}</p>
      {!choices || !options ? (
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
                  <h3>{c.title}</h3>
                  <div>{t("basedOn", { title: c.base.abbreviation })}</div>
                </div>
              </div>
              <div className="choose-card-body">
                <CompositionChart slug={c.slug} base={c.base.id} choices="" />
                <table className="choose-sizes">
                  <caption className="visually-hidden">{t("sizesOf", { title: c.title })}</caption>
                  <thead>
                    <tr>
                      <th scope="col">
                        <span className="visually-hidden">{t("sizeSection")}</span>
                      </th>
                      <th scope="col">{t("sizeBooks")}</th>
                      <th scope="col">{t("sizeChapters")}</th>
                      <th scope="col">{t("sizeWords")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SECTIONS.map((s) => {
                      const size = c.sections[s];
                      return (
                        <tr key={s}>
                          <th scope="row">{tr(`section.${s}`)}</th>
                          {size ? (
                            <>
                              <td>{format.number(size.books)}</td>
                              <td>{format.number(size.chapters)}</td>
                              <td>{format.number(size.words)}</td>
                            </>
                          ) : (
                            <td colSpan={3} className="choose-sizes-none">
                              {t("notApplicable")}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="choose-card-foot">
                <ChooseButton slug={c.slug} title={c.title} options={options} unit={unit} />
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
