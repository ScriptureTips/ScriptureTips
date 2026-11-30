import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LocalDate } from "../../../../dates.tsx";
import { printingAccount } from "../../../../editions/access.ts";
import {
  editionReleases,
  layoutOptions,
  myEdition,
  type Release,
} from "../../../../editions/api.ts";
import { DeleteDraftButton } from "../../../../editions/DeleteDraftButton.tsx";
import { DownloadButton } from "../../../../editions/DownloadButton.tsx";
import { EditionFrame, editionHref } from "../../../../editions/EditionFrame.tsx";
import { NewReleaseButton } from "../../../../editions/NewReleaseButton.tsx";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = await myEdition((await params).id);
  return e ? { title: e.title } : {};
}

/**
 * The edition's *Releases* (book-designer.md §8), each card headed by the release's name: the
 * published ones, each with its version, publication name, size, margins and pages, and its PDFs
 * to download; the drafts, each opening its build editor, with a trash icon; and a button for a
 * new release.
 */
export default async function EditionReleases({ params }: Props) {
  const account = await printingAccount();
  const { id } = await params;
  const [e, releases, options, t] = await Promise.all([
    myEdition(id),
    editionReleases(id),
    layoutOptions(),
    getTranslations("printing"),
  ]);
  if (!e) notFound();
  const published = releases?.filter((r) => r.publishedAt) ?? [];
  const drafts = releases?.filter((r) => !r.publishedAt) ?? [];
  const facts = async (r: Release) => {
    if (!r.card) return null;
    const m = r.card.margins;
    return (
      <ul className="release-facts">
        <li>{t("size", { width: r.card.width, height: r.card.height })}</li>
        <li>{t("margins", { top: m.top, bottom: m.bottom, inner: m.inner, outer: m.outer })}</li>
        {r.card.pages ? <li>{t("pageCount", { pages: r.card.pages })}</li> : null}
      </ul>
    );
  };
  return (
    <EditionFrame edition={e} page="releases" trail={[{ label: t("pages.releases") }]}>
      <p>{t("releasesText")}</p>
      {releases && releases.length === 0 ? <p>{t("firstRelease")}</p> : null}
      {!releases ? <p className="error">{t("unavailable")}</p> : null}
      {published.length > 0 ? (
        <section aria-labelledby="published">
          <h2 id="published">{t("published")}</h2>
          <div className="release-cards">
            {published.map(async (r) => (
              <article key={r.id} className="release-card">
                {r.label ? <h3 className="release-label">{r.label}</h3> : null}
                <div className="release-card-head">
                  <Image src="/brand/logo-128.png" width={48} height={48} alt="" />
                  <div>
                    <div className="release-title">
                      {t("releaseTitle", { version: r.version ?? 0, name: r.name ?? "" })}
                    </div>
                    {await facts(r)}
                  </div>
                  <DownloadButton base={`/api/releases/${r.id}/files`} binding={r.card?.binding} />
                </div>
                <div className="release-date">
                  {t("publishedOn")} <LocalDate at={r.publishedAt ?? r.createdAt} />
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}
      {/* The drafts, and the + card last, which makes a new one (as on *Bible printing*). */}
      <section aria-labelledby={drafts.length > 0 ? "drafts" : undefined}>
        {drafts.length > 0 ? <h2 id="drafts">{t("drafts")}</h2> : null}
        <div className="release-cards">
          {drafts.map(async (r) => (
            <article key={r.id} className="release-card">
              {r.label ? <h3 className="release-label">{r.label}</h3> : null}
              <div className="release-card-head">
                <a
                  href={`${editionHref(e.id, "releases")}/${r.id}`}
                  className="release-open"
                  aria-label={r.label ? t("openNamedDraft", { name: r.label }) : t("openDraft")}
                >
                  <Image src="/brand/logo-128.png" width={48} height={48} alt="" />
                  {(await facts(r)) ?? <span>{t("noSettingsYet")}</span>}
                </a>
                <DeleteDraftButton id={r.id} />
              </div>
              <div className="release-date">
                {t("createdOn")} <LocalDate at={r.createdAt} />
              </div>
            </article>
          ))}
          {options ? (
            <NewReleaseButton
              edition={e.id}
              back={editionHref(e.id, "releases")}
              options={options}
              unit={account.unit}
            />
          ) : null}
        </div>
      </section>
      {options ? null : <p className="error">{t("unavailable")}</p>}
    </EditionFrame>
  );
}
