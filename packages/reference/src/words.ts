// cspell:ignore ivxlc
import { KJV_VERSES } from "./kjv-counts.ts";
import { findReferences } from "./parse.ts";

/**
 * The words in a text, as ScriptureTips counts them for printing (the owner's rule,
 * 2026-12-08): runs of characters with a letter or a number in them, and a reference ("John
 * 3:16", "1 Cor 13:4-7", each one of a list, and whatever is shaped like one, `SHAPES`) as one
 * word of its own, not two or three. The
 * references are found as the light entry finds them (the KJV's numbering and verse counts), so
 * no versification tables are needed: the web app counts on the page.
 */
export function countWords(text: string): number {
  let rest = text;
  // From the last, so each one's place in the text stays as it was found.
  for (const r of findReferences(text, { scheme: "kjv", verses: KJV_VERSES }).reverse())
    rest = `${rest.slice(0, r.start)} ref ${rest.slice(r.end)}`;
  for (const shape of SHAPES) rest = rest.replace(shape, " ref ");
  return rest.split(/\s+/).filter((w) => /\p{L}|\p{N}/u.test(w)).length;
}

/**
 * What's shaped like a reference but isn't read as one (translator's notes cite books outside the
 * canon, other numberings, abbreviations the reader skips as common words, Roman chapters): a
 * capitalized name, with a number before it or not, then a chapter and verse, a range after it or
 * not ("Is 1:4", "1 Enoch 1:9", "Zechariah 1:18–2:17", "Gen. 3.15"); or a Roman chapter and a
 * verse ("Ezra iv. 7"). Each is one word too.
 */
const SHAPES: readonly RegExp[] = [
  /(?<![\p{L}\p{N}])(?:[1-4]\s?)?\p{Lu}\p{L}*\.?\s+\d+[:.]\d+[a-z]?(?:\s?[-–—]\s?\d+(?:[:.]\d+)?[a-z]?)?(?![\p{L}\p{N}])/gu,
  /(?<![\p{L}\p{N}])(?:[1-4]\s?)?\p{Lu}\p{L}*\.?\s+[ivxlc]+\.\s+\d+(?![\p{L}\p{N}])/gu,
];
