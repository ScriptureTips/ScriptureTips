// Parked (2026-11-27): not a route while the page is redesigned from the owner's wireframes.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../../../../../account/api.ts";
import {
  editionRelease,
  layoutOptions,
  myEdition,
  releaseBuilds,
} from "../../../../../compilations/api.ts";
import { LocalDate } from "../../../../../dates.tsx";
import { releaseName } from "../../../../../editions/builds.ts";
import { ReleaseBuilds } from "../../../../../editions/ReleaseBuilds.tsx";
import { ReleaseForm } from "../../../../../editions/ReleaseForm.tsx";
import { Breadcrumbs } from "../../../../../ui/Breadcrumbs.tsx";

interface Props {
  params: Promise<{ id: string; release: string }>;
  searchParams: Promise<{ created?: string }>;
}

/** The address of a release that isn't made yet. */
const NEW = "new";

async function find({ id, release }: { id: string; release: string }) {
  const edition = await myEdition(id);
  const found =
    edition && release !== NEW
      ? await editionRelease(edition.compilation.slug, edition.id, release)
      : null;
  return { edition, release: found, missing: !edition || (release !== NEW && !found) };
}

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { release } = await find(await params);
  const t = await getTranslations("release");
  return { title: release ? t("heading", releaseName(release)) : t("title") };
}

/**
 * *Build Release* (book-designer.md §4, §8): an edition's release, both to create one
 * (`…/releases/new`), which copies the edition's content as it is, and to rename one
 * (`…/releases/{id}`), where its builds are added and listed.
 */
export default async function ReleasePage({ params, searchParams }: Props) {
  const asked = await params;
  const [account, { edition, release, missing }, options] = await Promise.all([
    currentAccount(),
    find(asked),
    layoutOptions(),
  ]);
  if (!account) redirect("/sign-in");
  if (!edition || missing) notFound();
  const [t, tp] = await Promise.all([getTranslations("release"), getTranslations("printing")]);
  const heading = release ? t("heading", releaseName(release)) : t("title");
  const builds = release
    ? await releaseBuilds(edition.compilation.slug, edition.id, release.id)
    : null;
  return (
    <>
      <Breadcrumbs
        trail={[
          { label: tp("title"), href: "/bible-printing" },
          { label: edition.title, href: `/bible-printing/${edition.id}` },
          { label: heading },
        ]}
      />
      <h1>{heading}</h1>
      {release?.hasContent ? (
        <p>{t.rich("copied", { date: () => <LocalDate at={release.createdAt} /> })}</p>
      ) : null}
      {release && !release.hasContent ? <p className="warning">{t("noContent")}</p> : null}
      {release ? null : <p>{t("newIntro")}</p>}
      <ReleaseForm
        // Another release is another form, and another list of builds below: both start over.
        // They're siblings, so their keys differ.
        key={`form-${release?.id ?? NEW}`}
        slug={edition.compilation.slug}
        edition={edition.id}
        release={release}
        created={(await searchParams).created !== undefined}
      />
      {release?.hasContent && builds && options ? (
        <ReleaseBuilds
          key={`builds-${release.id}`}
          slug={edition.compilation.slug}
          edition={edition.id}
          release={release}
          initial={builds}
          presets={options.presets}
        />
      ) : null}
      {release?.hasContent && !(builds && options) ? (
        <p className="error">{t("unavailable")}</p>
      ) : null}
    </>
  );
}
