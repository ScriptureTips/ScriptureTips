import { search } from "@scripturetips/help";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { guide } from "../../guide/guide.ts";
import { KIND_LABEL } from "../../guide/kinds.ts";
import { Breadcrumbs } from "../../ui/Breadcrumbs.tsx";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("guide");
  return { title: t("title") };
}

/** The guide's contents in the order of its path, and its search (`?q=`, answered on the server). */
export default async function Guide({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const t = await getTranslations("guide");
  const { q } = await searchParams;
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? "";
  const g = await guide();
  const hits = query ? search([g.index], query, 20) : [];
  const byId = new Map(g.topics.map((topic) => [topic.id, topic]));
  let n = 0;
  return (
    <>
      <Breadcrumbs trail={[{ label: t("title") }]} />
      <section className="guide">
        <h1>{t("title")}</h1>
        <p>{t("intro")}</p>
        <search>
          <form method="get" action="/guide" className="guide-search">
            <label htmlFor="guide-q">{t("searchLabel")}</label>
            <input
              id="guide-q"
              name="q"
              type="search"
              defaultValue={query}
              placeholder={t("searchPlaceholder")}
            />
            <button type="submit" className="action-button">
              {t("searchGo")}
            </button>
          </form>
        </search>
        {query ? (
          <>
            <h2>{t("results", { query })}</h2>
            {hits.length === 0 ? (
              <p>{t("noResults", { query })}</p>
            ) : (
              <ul className="guide-list">
                {hits.map((hit) => (
                  <li key={hit.topic.id}>
                    <a href={`/guide/${hit.topic.id}${hit.heading ? `#${hit.heading[0]}` : ""}`}>
                      {hit.topic.title}
                    </a>
                    <p>{hit.snippet}</p>
                  </li>
                ))}
              </ul>
            )}
            <p>
              <a href="/guide">{t("clearSearch")}</a>
            </p>
          </>
        ) : (
          g.groups.map((group) => (
            <div key={group.title}>
              <h2>{group.title}</h2>
              <ol className="guide-list" start={n + 1}>
                {group.topics.map((topic) => {
                  n += 1;
                  return (
                    <li key={topic.id}>
                      <a href={`/guide/${topic.id}`}>{topic.title}</a>{" "}
                      <span className="guide-kind">
                        {t(KIND_LABEL[byId.get(topic.id)?.kind ?? "explainer"])}
                      </span>
                      <p>{topic.summary}</p>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))
        )}
      </section>
    </>
  );
}
