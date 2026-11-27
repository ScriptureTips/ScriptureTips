import type { CanonId } from "@scripturetips/canon";
import { getTranslations } from "next-intl/server";
import { myCompilation } from "../compilations/api.ts";
import { BookTabs } from "../compilations/BookTabs.tsx";
import { ReadingArea } from "../compilations/ReadingArea.tsx";
import {
  bookTabsFor,
  chapterReference,
  compilationBooks,
  readingPlace,
} from "../compilations/reading.ts";
import type { Edition } from "./api.ts";
import { editionText } from "./chapter.ts";
import { EditionChapterCounts } from "./EditionChapterCounts.tsx";
import { EditionNotes } from "./EditionNotes.tsx";

/** The *Reader*'s address says where its text is read. */
export interface ReaderAddress {
  book?: string | undefined;
  chapter?: string | undefined;
}

/**
 * An edition's text as it prints (book-designer.md §8, *Reader*): the books by section, a
 * chapter at a time with the previous and next, how many links, annotations and translator's
 * notes it puts on it, the text with the translator's notes, and under it the chapter's links and
 * annotations by collection. It shows only what's been chosen; it has no chooser of its own.
 */
export async function EditionReader({
  edition,
  canon,
  asked,
}: {
  edition: Edition;
  canon: CanonId | null;
  asked: ReaderAddress;
}) {
  const c = await myCompilation(edition.compilation.slug);
  const available = c ? await compilationBooks(c) : null;
  const place = available ? readingPlace(available, canon, asked) : null;
  const [t, tb, ts] = await Promise.all([
    getTranslations("reading"),
    getTranslations("compilations"),
    getTranslations("reader"),
  ]);
  const shown =
    place?.book && place.chapter !== null ? chapterReference(place.book.osis, place.chapter) : null;
  const href = (osis: string, chapter: number) =>
    `?${new URLSearchParams({ book: osis, chapter: String(chapter) })}`;
  if (!c || !place || !shown || !place.book || place.chapter === null)
    return <p className="error">{t("unavailable")}</p>;
  return (
    <div className="compilation edition-reader">
      <BookTabs
        slug={c.slug}
        label={tb("bookMenus")}
        sources={[]}
        tabs={bookTabsFor(c, place.sections, {
          label: (section) => ts(`section.${section}`),
          href,
          current: place.book.osis,
        })}
        menus={false}
        idPrefix="edition"
      />
      <EditionChapterCounts id={edition.id} chapter={shown} />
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
          load: (ref) => editionText(edition.id, ref),
          footer: <EditionNotes id={edition.id} chapter={shown} />,
        }}
      />
    </div>
  );
}
