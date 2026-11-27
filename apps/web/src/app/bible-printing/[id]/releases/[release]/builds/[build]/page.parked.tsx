// Parked (2026-11-27): not a route while the page is redesigned from the owner's wireframes.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../../../../../../../account/api.ts";
import {
  editionRelease,
  layoutOptions,
  myEdition,
  releaseBuilds,
} from "../../../../../../../compilations/api.ts";
import { buildLabel, releaseName } from "../../../../../../../editions/builds.ts";
import { EditionBuildView } from "../../../../../../../editions/EditionBuildView.tsx";
import { Breadcrumbs } from "../../../../../../../ui/Breadcrumbs.tsx";

interface Props {
  params: Promise<{ id: string; release: string; build: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("editionBuild");
  return { title: t("title") };
}

/** One PDF build of an edition's release (book-designer.md §8, `EditionBuild`). */
export default async function EditionBuildPage({ params }: Props) {
  const asked = await params;
  const [account, edition, options] = await Promise.all([
    currentAccount(),
    myEdition(asked.id),
    layoutOptions(),
  ]);
  if (!account) redirect("/sign-in");
  if (!edition) notFound();
  const { slug } = edition.compilation;
  const release = await editionRelease(slug, edition.id, asked.release);
  if (!release) notFound();
  const builds = await releaseBuilds(slug, edition.id, release.id);
  const build = builds?.find((b) => b.id === asked.build);
  if (builds && !build) notFound();
  const [t, tr, tp] = await Promise.all([
    getTranslations("editionBuild"),
    getTranslations("release"),
    getTranslations("printing"),
  ]);
  const releaseUrl = `/bible-printing/${edition.id}/releases/${release.id}`;
  return (
    <>
      <Breadcrumbs
        trail={[
          { label: tp("title"), href: "/bible-printing" },
          { label: edition.title, href: `/bible-printing/${edition.id}` },
          { label: tr("heading", releaseName(release)), href: releaseUrl },
          {
            label:
              build && build.number !== null
                ? buildLabel(release.number, build.number)
                : t("title"),
          },
        ]}
      />
      {build && options ? (
        <EditionBuildView
          // Another build is another page.
          key={build.id}
          slug={slug}
          releaseUrl={releaseUrl}
          buildsUrl={`/api/compilations/${slug}/editions/${edition.id}/releases/${release.id}/builds`}
          releaseNumber={release.number}
          initial={build}
          options={options}
        />
      ) : (
        <p className="error">{t("unavailable")}</p>
      )}
    </>
  );
}
