import { compareRefs, formatOsisRef, parseOsisRef, type VerseRef } from "@scripturetips/passage";

/**
 * The canonical passages (OSIS, one per book) that cover these canonical verses, from the first
 * to the last of each book's. What can't be read as a verse is left out.
 */
export function canonicalSpans(verses: readonly string[]): string[] {
  const books = new Map<string, { first: VerseRef; last: VerseRef }>();
  for (const osis of verses) {
    let ref: VerseRef;
    try {
      ref = parseOsisRef(osis);
    } catch {
      continue;
    }
    const span = books.get(ref.book);
    books.set(ref.book, {
      first: span && compareRefs(span.first, ref) <= 0 ? span.first : ref,
      last: span && compareRefs(span.last, ref) >= 0 ? span.last : ref,
    });
  }
  return [...books.values()].map(({ first, last }) =>
    compareRefs(first, last) === 0
      ? formatOsisRef(first)
      : `${formatOsisRef(first)}-${formatOsisRef(last)}`,
  );
}
