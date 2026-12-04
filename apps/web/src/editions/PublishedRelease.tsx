import { getTranslations } from "next-intl/server";
import { LocalDate } from "../dates.tsx";
import type { Release } from "./api.ts";
import { DownloadButton } from "./DownloadButton.tsx";

/**
 * A published release's editor, locked (book-designer.md §8): what it was published as, and its
 * PDFs to download. Its settings can't change; *Make a copy* (in the frame) makes a draft of it.
 */
export async function PublishedRelease({ release }: { release: Release }) {
  const t = await getTranslations("printing");
  const card = release.card;
  return (
    <section className="published-release" aria-labelledby="published-heading">
      <h2 id="published-heading">
        {t("releaseTitle", { version: release.version ?? 0, name: release.name ?? "" })}
      </h2>
      <p>{t("publishedLocked")}</p>
      {card ? (
        <ul className="release-facts">
          <li>{t("size", { width: card.width, height: card.height })}</li>
          <li>
            {t("margins", {
              top: card.margins.top,
              bottom: card.margins.bottom,
              inner: card.margins.inner,
              outer: card.margins.outer,
            })}
          </li>
          {card.pages ? <li>{t("pageCount", { pages: card.pages })}</li> : null}
        </ul>
      ) : null}
      <p className="release-date">
        {t("publishedOn")} <LocalDate at={release.publishedAt ?? release.createdAt} />
      </p>
      <DownloadButton base={`/api/releases/${release.id}/files`} binding={card?.binding} />
    </section>
  );
}
