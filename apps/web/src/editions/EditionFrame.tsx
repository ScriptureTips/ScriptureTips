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
 * The build editor lays both columns out itself (`layout`), with its tools under the name.
 */
export async function EditionFrame({
  edition,
  release,
  layout,
  children,
}: {
  edition: Edition;
  release: Release;
  /** Lays out the columns, given the name and figure (`head`) and the breadcrumbs. */
  layout?: (parts: { head: ReactNode; crumbs: ReactNode }) => ReactNode;
  children?: ReactNode;
}) {
  const [t, c] = await Promise.all([
    getTranslations("printing"),
    edition.compilation ? myCompilation(edition.compilation.slug) : null,
  ]);
  const head = (
    <>
      <h1 className="edition-name">
        <Image src="/brand/logo-128.png" width={128} height={128} alt="" className="heading-logo" />
        {edition.title}
      </h1>
      {release.label ? <p className="edition-subtitle">{release.label}</p> : null}
      <ReleaseActions
        id={release.id}
        edition={edition.id}
        title={edition.title}
        label={release.label}
        published={release.publishedAt !== null}
        last={edition.releases <= 1}
      />
      {c ? (
        <CompositionChart slug={c.slug} base={c.base.id} choices={compositionChoices(c)} />
      ) : null}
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
  if (layout) return layout({ head, crumbs });
  return (
    <div className="edition-editor">
      {crumbs}
      <aside className="edition-aside">{head}</aside>
      <div className="edition-main">{children}</div>
    </div>
  );
}
