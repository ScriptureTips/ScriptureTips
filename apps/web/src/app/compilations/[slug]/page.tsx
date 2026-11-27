import { canCompile } from "@scripturetips/licenses";
import type { Metadata } from "next";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../../../account/api.ts";
import { myCompilation } from "../../../compilations/api.ts";
import { BookTabs } from "../../../compilations/BookTabs.tsx";
import { CompilationMenu } from "../../../compilations/CompilationMenu.tsx";
import { CompositionChart } from "../../../compilations/Composition.tsx";
import { PublishForm } from "../../../compilations/forms.tsx";
import { ModalButton } from "../../../compilations/ModalButton.tsx";
import { READING_MODES, ReadingArea, readingHref } from "../../../compilations/ReadingArea.tsx";
import {
  bookTabsFor,
  compilationBooks,
  compositionChoices,
  readingPlace,
} from "../../../compilations/reading.ts";
import { LocalDate } from "../../../dates.tsx";
import { myPublication, publicationPath } from "../../../publications/api.ts";
import { translations } from "../../../reader/api.ts";
import { translationOptions } from "../../../translations/menu.ts";
import { Breadcrumbs } from "../../../ui/Breadcrumbs.tsx";

interface Props {
  params: Promise<{ slug: string }>;
  /** The reading area's book (OSIS), chapter and mode. */
  searchParams: Promise<{
    book?: string;
    chapter?: string;
    mode?: string;
    read?: string;
    study?: string;
  }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await myCompilation((await params).slug);
  return c ? { title: c.title } : {};
}

/**
 * The compilation editor (vision §3.1): its heading, composition and, under it, the Publish
 * dialog; the books by section with their menus, then the ☰ (settings, delete); and under them
 * the reading area (a chapter, read, compared or edited; `?book=&chapter=&mode=`).
 */
export default async function CompilationEditor({ params, searchParams }: Props) {
  const { slug } = await params;
  const [account, c] = await Promise.all([currentAccount(), myCompilation(slug)]);
  if (!account) redirect("/sign-in");
  if (!c) notFound();
  const t = await getTranslations("compilations");
  const tr = await getTranslations("reader");
  const site = await getTranslations("site");
  const [available, all, published] = await Promise.all([
    compilationBooks(c),
    translations().catch(() => []),
    myPublication(c.slug),
  ]);
  // The reading area: the book and chapter asked for, or the first chapter of the first book.
  const asked = await searchParams;
  const mode = READING_MODES.find((m) => m === asked.mode) ?? "read";
  const study = asked.study === "1";
  // In read mode, a translation read instead of the compilation: one there is.
  const read = mode === "read" ? (all.find((x) => x.id === asked.read)?.id ?? null) : null;
  const { sections, order, book, chapter } = readingPlace(available ?? [], account.canon, asked);
  const compilable = all.filter((s) => canCompile(s.license));
  const sources = translationOptions(compilable, account);
  const tabs = bookTabsFor(c, sections, {
    label: (id) => tr(`section.${id}`),
    href: (osis, n) => readingHref(osis, n, mode, read, study),
    current: book?.osis,
  });
  return (
    <>
      <Breadcrumbs
        trail={[{ label: site("compilations"), href: "/compilations" }, { label: c.title }]}
      />
      <div className="compilation">
        <div className="compilation-top">
          <div className="compilation-top-side">
            <h1 className="compilation-heading">
              <Image
                src="/brand/logo-128.png"
                width={128}
                height={128}
                alt=""
                className="heading-logo"
              />
              {c.title}
            </h1>
            <CompositionChart slug={c.slug} base={c.base.id} choices={compositionChoices(c)} />
            <div className="compilation-actions">
              <ModalButton
                label={t("publishButton")}
                title={t("publishTitle")}
                closeLabel={t("close")}
              >
                <p>{t("publishIntro")}</p>
                <p>
                  {!published
                    ? t("notPublished")
                    : published.visibility === "public"
                      ? t.rich("publishedPublic", {
                          link: (chunks) => (
                            <a href={publicationPath(published.handle, published.slug)}>{chunks}</a>
                          ),
                        })
                      : t("publishedUnlisted")}
                </p>
                <PublishForm
                  slug={c.slug}
                  visibility={published?.visibility ?? null}
                  published={published !== null}
                />
                {published ? (
                  <>
                    <h3>{t("versionsTitle")}</h3>
                    <ol className="versions" reversed>
                      {published.versions.map((v) => (
                        <li key={v.id}>
                          <a href={publicationPath(published.handle, published.slug, "", v.id)}>
                            {t.rich("versionLine", {
                              number: v.number,
                              date: () => <LocalDate at={v.publishedAt} />,
                            })}
                          </a>
                          {v.changedVerses !== null ? (
                            <small> {t("versionChanges", { count: v.changedVerses })}</small>
                          ) : null}
                          {v.changeNote ? <small> {v.changeNote}</small> : null}
                        </li>
                      ))}
                    </ol>
                  </>
                ) : null}
              </ModalButton>
            </div>
          </div>
          <div className="compilation-top-main">
            <BookTabs
              slug={c.slug}
              label={t("bookMenus")}
              sources={sources}
              tabs={tabs}
              end={<CompilationMenu slug={c.slug} title={c.title} abbreviation={c.abbreviation} />}
            />
          </div>
        </div>
        {book && chapter !== null ? (
          <ReadingArea
            c={c}
            osis={book.osis}
            chapter={chapter}
            chapters={book.chapters}
            order={order}
            mode={mode}
            canon={account.canon}
            all={all}
            preferences={account}
            read={read}
            study={study}
            books={
              // On a phone, the sticky head's book list, for changing book while comparing.
              <BookTabs
                slug={c.slug}
                label={t("bookMenus")}
                sources={sources}
                tabs={tabs}
                menus={false}
                idPrefix="picker"
              />
            }
          />
        ) : null}
      </div>
    </>
  );
}
