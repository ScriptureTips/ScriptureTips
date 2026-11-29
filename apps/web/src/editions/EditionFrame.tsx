import Image from "next/image";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { myCompilation } from "../compilations/api.ts";
import { CompositionChart } from "../compilations/Composition.tsx";
import { compositionChoices } from "../compilations/reading.ts";
import { Breadcrumbs } from "../ui/Breadcrumbs.tsx";
import { type Edition, editionCollections, editionNoteSources } from "./api.ts";

export type EditionPage = "reader" | "annotations" | "notes" | "releases" | "settings";

const PAGES: readonly EditionPage[] = ["releases", "reader", "annotations", "notes", "settings"];

/** Where each of the edition editor's pages is. */
export const editionHref = (id: string, page: EditionPage | "") =>
  `/bible-printing/${encodeURIComponent(id)}${page ? `/${page}` : ""}`;

/**
 * The edition editor (book-designer.md §8): on the left the edition's name and the composition
 * figure, then the editor's menu (with what the edition prints of annotations and translator's
 * notes); on the right the breadcrumbs and the page. The build editor lays both
 * columns out itself (`layout`), with its tools in place of the menu.
 */
export async function EditionFrame({
  edition,
  page,
  trail,
  subtitle,
  layout,
  children,
}: {
  edition: Edition;
  /** The menu's page shown; none in the build editor. */
  page?: EditionPage;
  /** The breadcrumbs after the edition's name. */
  trail: { label: string; href?: string }[];
  /** Small, under the edition's name: the release's name in the build editor. */
  subtitle?: string | null | undefined;
  /** Lays out the columns, given the name and figure (`head`) and the breadcrumbs. */
  layout?: (parts: { head: ReactNode; crumbs: ReactNode }) => ReactNode;
  children?: ReactNode;
}) {
  const [t, c] = await Promise.all([
    getTranslations("printing"),
    myCompilation(edition.compilation.slug),
  ]);
  const head = (
    <>
      <h1 className="edition-name">
        <Image src="/brand/logo-128.png" width={128} height={128} alt="" className="heading-logo" />
        {edition.title}
      </h1>
      {subtitle ? <p className="edition-subtitle">{subtitle}</p> : null}
      {c ? (
        <CompositionChart slug={c.slug} base={c.base.id} choices={compositionChoices(c)} />
      ) : null}
    </>
  );
  const crumbs = (
    <Breadcrumbs
      trail={[
        { label: t("title"), href: "/bible-printing" },
        { label: edition.title, href: editionHref(edition.id, "") },
        ...trail,
      ]}
    />
  );
  if (layout) return layout({ head, crumbs });
  return (
    <div className="edition-editor">
      <aside className="edition-aside">
        {head}
        <nav className="edition-menu" aria-label={t("editorMenu")}>
          {PAGES.map((p) => (
            <a
              key={p}
              href={editionHref(edition.id, p)}
              aria-current={p === page ? "page" : undefined}
            >
              <span>{t(`pages.${p}`)}</span>
              <MenuCount id={edition.id} page={p} />
            </a>
          ))}
        </nav>
      </aside>
      <div className="edition-main">
        {crumbs}
        {children}
      </div>
    </div>
  );
}

/** What the edition prints of annotations or translator's notes, when it prints any. */
async function MenuCount({ id, page }: { id: string; page: EditionPage }) {
  const t = await getTranslations("printing");
  // The chapters are the API's: a chapter in more than one is counted once.
  const listed =
    page === "annotations"
      ? await editionCollections(id).then(
          (r) =>
            r && {
              chapters: r.chapters,
              each: r.collections
                .filter((c) => c.included)
                .map((c) => ({ notes: c.links + c.annotations, words: c.words })),
            },
        )
      : page === "notes"
        ? await editionNoteSources(id).then(
            (r) =>
              r && {
                chapters: r.chapters,
                each: r.translations.filter((s) => s.included),
              },
          )
        : undefined;
  if (!listed || listed.each.length === 0) return null;
  const notes = listed.each.reduce((n, s) => n + s.notes, 0);
  const words = listed.each.reduce((n, s) => n + s.words, 0);
  return (
    <span className="edition-menu-count">
      {t("noteWords", { notes, chapters: listed.chapters, words })}
    </span>
  );
}
