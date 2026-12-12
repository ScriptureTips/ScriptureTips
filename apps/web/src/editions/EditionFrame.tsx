import Image from "next/image";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { myCompilation } from "../compilations/api.ts";
import { CompositionChart } from "../compilations/Composition.tsx";
import { compositionChoices } from "../compilations/reading.ts";
import { Breadcrumbs } from "../ui/Breadcrumbs.tsx";
import type { Edition, Release } from "./api.ts";
import { ReleaseActions } from "./ReleaseActions.tsx";

/**
 * A release's editor (book-designer.md §8): on the left the edition's name, the release's own
 * under it, what can be done to the release (`ReleaseActions`) and the composition figure of the
 * compilation it was made from, while that's there; on the right the breadcrumbs and the page.
 * The build editor lays both columns out itself (`layout`), with its tools under the name, and
 * what can be done to the release in its *Settings* tool (`actions`), not under the name.
 */
export async function EditionFrame({
  edition,
  release,
  layout,
  children,
}: {
  edition: Edition;
  release: Release;
  /**
   * Lays out the columns, given the names beside the logo (`head`), the composition figure, the
   * actions and the breadcrumbs.
   */
  layout?: (parts: {
    head: ReactNode;
    figure: ReactNode;
    actions: ReactNode;
    crumbs: ReactNode;
  }) => ReactNode;
  children?: ReactNode;
}) {
  const [t, c] = await Promise.all([
    getTranslations("printing"),
    edition.compilation ? myCompilation(edition.compilation.slug) : null,
  ]);
  const actions = (
    <ReleaseActions
      id={release.id}
      edition={edition.id}
      title={edition.title}
      label={release.label}
      published={release.publishedAt !== null}
      last={edition.releases <= 1}
    />
  );
  const figure = c ? (
    <CompositionChart slug={c.slug} base={c.base.id} choices={compositionChoices(c)} />
  ) : null;
  const head = (
    <>
      <h1 className="edition-name">
        <Image src="/brand/logo-128.png" width={128} height={128} alt="" className="heading-logo" />
        {edition.title}
      </h1>
      {release.label ? <p className="edition-subtitle">{release.label}</p> : null}
      {actions}
      {figure}
    </>
  );
  const crumbs = (
    <Breadcrumbs
      trail={[
        { label: t("title"), href: "/bible-printing" },
        { label: release.label ? `${edition.title} · ${release.label}` : edition.title },
      ]}
    />
  );
  if (layout) {
    // The build editor's toolbox header (the owner's design, 2026-12-08): the logo beside the
    // edition's name and the release's under it; the figure apart.
    const names = (
      <div className="toolbox-names">
        <Image src="/brand/logo-128.png" width={128} height={128} alt="" className="toolbox-logo" />
        <div>
          <h1 className="edition-name">{edition.title}</h1>
          {release.label ? <p className="edition-subtitle">{release.label}</p> : null}
        </div>
      </div>
    );
    return layout({ head: names, figure, actions, crumbs });
  }
  return (
    <div className="edition-editor">
      {crumbs}
      <aside className="edition-aside">{head}</aside>
      <div className="edition-main">{children}</div>
    </div>
  );
}
