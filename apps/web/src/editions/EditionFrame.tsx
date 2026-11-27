import Image from "next/image";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { myCompilation } from "../compilations/api.ts";
import { CompositionChart } from "../compilations/Composition.tsx";
import { compositionChoices } from "../compilations/reading.ts";
import { Breadcrumbs } from "../ui/Breadcrumbs.tsx";
import { type Edition, editionCollections, editionNoteSources } from "./api.ts";
import { EditionSettings } from "./EditionSettings.tsx";

export type EditionPage = "reader" | "annotations" | "notes" | "releases";

const PAGES: readonly EditionPage[] = ["reader", "annotations", "notes", "releases"];

/** Where each of the edition editor's pages is. */
export const editionHref = (id: string, page: EditionPage | "") =>
  `/bible-printing/${encodeURIComponent(id)}${page ? `/${page}` : ""}`;

/**
 * The edition editor (book-designer.md §8): on the left the edition's name and the composition
 * figure, then the editor's menu (with what the edition prints of annotations and translator's
 * notes) and the cog; on the right the breadcrumbs and the page. The build editor lays both
 * columns out itself (`layout`), with its tools in place of the menu.
 */
export async function EditionFrame({
  edition,
  page,
  trail,
  layout,
  children,
}: {
  edition: Edition;
  /** The menu's page shown; none in the build editor. */
  page?: EditionPage;
  /** The breadcrumbs after the edition's name. */
  trail: { label: string; href?: string }[];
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
        <EditionSettings id={edition.id} title={edition.title} />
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
  const total =
    page === "annotations"
      ? (await editionCollections(id))
          ?.filter((c) => c.included)
          .map((c) => ({ notes: c.links + c.annotations, words: c.words }))
      : page === "notes"
        ? (await editionNoteSources(id))
            ?.filter((s) => s.included)
            .map((s) => ({ notes: s.notes, words: s.words }))
        : undefined;
  if (!total || total.length === 0) return null;
  const notes = total.reduce((n, s) => n + s.notes, 0);
  const words = total.reduce((n, s) => n + s.words, 0);
  return <span className="edition-menu-count">{t("noteWords", { notes, words })}</span>;
}
