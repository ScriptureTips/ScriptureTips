import type { CanonId } from "@scripturetips/canon";
import { english } from "@scripturetips/reference";
import { books } from "../reader/api.ts";
import {
  type AvailableBook,
  arrangeBooks,
  type BookSection,
  type BookSectionId,
  readingOrder,
} from "../reader/books.ts";
import type { Compilation } from "./api.ts";
import type { BookTab } from "./BookTabs.tsx";
import { bookSource } from "./sources.ts";

/** What a page needs to show a compilation's books and read a chapter of one. Server only. */

/** The compilation's books with their chapters, cached until its base or rules change. */
export const compilationBooks = (c: Compilation) =>
  books(c.id, [c.base.id, ...c.rules.map((r) => `${r.id}:${r.source.id}`)].join(","));

/**
 * The books arranged by section for the reader's canon, the chapters in reading order, and the
 * book and chapter asked for (else the first chapter of the first book).
 */
export function readingPlace(
  available: readonly AvailableBook[],
  canon: CanonId | null,
  asked: { book?: string | undefined; chapter?: string | undefined },
) {
  const sections = arrangeBooks(available, canon);
  const order = readingOrder(sections);
  const book =
    available.find((b) => b.osis === asked.book) ??
    available.find((b) => b.osis === order[0]?.osis);
  const chapter =
    book?.chapters.find((n) => String(n) === asked.chapter) ?? book?.chapters[0] ?? null;
  return { sections, order, book, chapter };
}

/** The book tabs: each section's books with their sources, each opening at its first chapter. */
export const bookTabsFor = (
  c: Compilation,
  sections: readonly BookSection[],
  {
    label,
    href,
    current,
  }: {
    label: (section: BookSectionId) => string;
    href: (osis: string, chapter: number) => string;
    /** The book being read (OSIS). */
    current: string | undefined;
  },
): BookTab[] =>
  sections.map((section) => ({
    id: section.id,
    label: label(section.id),
    books: section.books.map((b) => {
      const s = bookSource(b.osis, c.rules, c.base);
      return {
        osis: b.osis,
        name: english.name(b.osis, "full", "several"),
        source: s.source.id,
        abbreviation: s.source.abbreviation,
        overridden: s.rule !== undefined,
        href: href(b.osis, b.chapters[0] ?? 1),
        current: b.osis === current,
      };
    }),
  }));

/**
 * What a compilation's composition depends on: each choice and where it takes its verses from.
 * The composition chart counts again when it changes.
 */
export const compositionChoices = (c: Compilation): string =>
  [
    ...c.rules.map((r) => `r${r.id}:${r.source.id}`),
    ...c.verses.map((v) => `v${v.id}:${v.origin}:${v.source?.id ?? ""}`),
  ].join(",");

/** A chapter as the reading area asks for it: "Genesis 1", in the compilation's numbering. */
export const chapterReference = (osis: string, chapter: number): string =>
  `${english.name(osis, "full", "one")} ${chapter}`;
