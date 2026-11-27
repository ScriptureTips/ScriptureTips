import type { CanonId } from "@scripturetips/canon";
import { getTranslations } from "next-intl/server";
import { myCompilation } from "../compilations/api.ts";
import { BookTabs } from "../compilations/BookTabs.tsx";
import { CompositionChart } from "../compilations/Composition.tsx";
import { ReadingArea } from "../compilations/ReadingArea.tsx";
import {
  bookTabsFor,
  chapterReference,
  compilationBooks,
  compositionChoices,
  readingPlace,
} from "../compilations/reading.ts";
import { editionText } from "./chapter.ts";
import { EditionChapterCounts } from "./EditionChapterCounts.tsx";
import { EditionNotes } from "./EditionNotes.tsx";
import { EditionSelection } from "./EditionSelection.tsx";

/** The edition page's address says where its text is read. */
export interface ReaderAddress {
  book?: string | undefined;
  chapter?: string | undefined;
}

/**
 * An edition's page, laid out as the compilation editor is: on the left the heading, where the
 * text comes from (the composition chart), what the edition prints beside it
 * (`EditionSelection`) and how much of that is on the chapter shown (`EditionChapterCounts`), on
 * the right the books by section with the edition's ☰ at the end of their tabs, and under both
 * the text (a chapter of the compilation, with the previous and next chapters), then the
 * chapter's links and annotations (`EditionNotes`).
 */
export async function EditionReader({
  id,
  slug,
  canon,
  asked,
  heading,
  menu,
}: {
  /** The edition's. */
  id: string;
  /** The compilation the edition is based on. */
  slug: string;
  canon: CanonId | null;
  asked: ReaderAddress;
  /** What's over the composition chart: the edition's name. */
  heading: React.ReactNode;
  /** The edition's ☰. */
  menu: React.ReactNode;
}) {
  const c = await myCompilation(slug);
  const available = c ? await compilationBooks(c) : null;
  const place = available ? readingPlace(available, canon, asked) : null;
  const [t, tb, ts] = await Promise.all([
    getTranslations("reading"),
    getTranslations("compilations"),
    getTranslations("reader"),
  ]);
  // The chapter shown, if the compilation has one to show.
  const shown =
    place?.book && place.chapter !== null ? chapterReference(place.book.osis, place.chapter) : null;
  const href = (osis: string, chapter: number) =>
    `?${new URLSearchParams({ book: osis, chapter: String(chapter) })}`;
  return (
    <div className="compilation">
      <div className="compilation-top">
        <div className="compilation-top-side">
          {heading}
          {c ? (
            <CompositionChart slug={c.slug} base={c.base.id} choices={compositionChoices(c)} />
          ) : null}
          {c ? <EditionSelection slug={c.slug} id={id} /> : null}
          {c && shown ? <EditionChapterCounts slug={c.slug} id={id} chapter={shown} /> : null}
        </div>
        <div className="compilation-top-main">
          {/* The ☰ stays when there are no books to show, so the edition can still be deleted. */}
          <BookTabs
            slug={slug}
            label={tb("bookMenus")}
            sources={[]}
            tabs={
              c && place
                ? bookTabsFor(c, place.sections, {
                    label: (section) => ts(`section.${section}`),
                    href,
                    current: place.book?.osis,
                  })
                : []
            }
            menus={false}
            idPrefix="edition"
            end={menu}
          />
        </div>
      </div>
      {c && shown && place?.book && place.chapter !== null ? (
        <ReadingArea
          c={c}
          osis={place.book.osis}
          chapter={place.chapter}
          chapters={place.book.chapters}
          order={place.order}
          mode="read"
          canon={canon}
          textOnly={{
            href,
            load: (ref) => editionText(c.slug, id, ref),
            footer: <EditionNotes slug={c.slug} id={id} chapter={shown} />,
          }}
        />
      ) : (
        <p className="error">{t("unavailable")}</p>
      )}
    </div>
  );
}
