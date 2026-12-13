import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { guide, neighbors } from "../../../guide/guide.ts";
import { KIND_LABEL } from "../../../guide/kinds.ts";
import { Breadcrumbs } from "../../../ui/Breadcrumbs.tsx";

type Params = { params: Promise<{ topic: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { topic } = await params;
  const found = (await guide()).topics.find((x) => x.id === topic);
  return { title: found?.title ?? (await getTranslations("guide"))("title") };
}

/** One topic of the guide, with Previous and Next along the guided path. */
export default async function GuideTopic({ params }: Params) {
  const { topic: id } = await params;
  const t = await getTranslations("guide");
  const g = await guide();
  const topic = g.topics.find((x) => x.id === id);
  const rendered = g.rendered.get(id);
  if (!topic || !rendered) notFound();
  const { previous, next } = neighbors(g, id);
  const at = g.topics.indexOf(topic) + 1;
  return (
    <>
      <Breadcrumbs trail={[{ label: t("title"), href: "/guide" }, { label: topic.title }]} />
      <article className="guide">
        <p className="guide-meta">
          <span className="guide-kind">{t(KIND_LABEL[topic.kind])}</span>{" "}
          {t("step", { n: at, total: g.topics.length })}
        </p>
        <h1>{topic.title}</h1>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the guide's own files in the repository, checked when loaded (src/guide/guide.ts). */}
        <div className="guide-body" dangerouslySetInnerHTML={{ __html: rendered.html }} />
        <p className="guide-checked">{t("checked", { date: topic.checked })}</p>
        <nav className="guide-nav" aria-label={t("path")}>
          {previous ? (
            <a href={`/guide/${previous.id}`} rel="prev">
              ← {t("previous")}: {previous.title}
            </a>
          ) : (
            <span />
          )}
          {next ? (
            <a href={`/guide/${next.id}`} rel="next">
              {t("next")}: {next.title} →
            </a>
          ) : null}
        </nav>
      </article>
    </>
  );
}
