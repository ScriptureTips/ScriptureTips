/**
 * A release's annotations and links printed as notes (book-designer.md §5.3, the owner's choice,
 * 2026-12-05): interleaved with the translator's notes, lettered with them in one series a
 * chapter, at the foot of the page. Each is a note on its verse: its mark after the words it was
 * made on, where they're found in the release's wording, or at the verse's end. An annotation
 * prints its text; a link the passage it links to, then its own note. Pure, and free of Nest, as
 * `../prepare` uses it.
 */

import type { ContentChoice, Inline } from "@scripturetips/book";
import { parseOsisRef } from "@scripturetips/passage";
import { formatPassage } from "@scripturetips/reference";
import type { ContentCollection } from "./edition-content.service.ts";

/** Where an item's words are pinned (apps/api `Anchor`): only the verses and offsets are read. */
interface PinnedWords {
  readonly start: { readonly verse: string; readonly offset: number };
  readonly end: { readonly verse: string; readonly offset: number };
}

/** An item to print: its first verse (canonical OSIS), its words, and the note's text. */
export interface PrintedItem {
  readonly id: string;
  readonly start: string;
  readonly quote: string | null;
  readonly anchor: PinnedWords | null;
  readonly text: string;
}

/** A passage as the notes print it: "Jn 1:1–3"; the OSIS as it is if it can't be read. */
function passageName(start: string, end: string): string {
  try {
    return formatPassage(
      { start: parseOsisRef(start), end: parseOsisRef(end) },
      { style: "short" },
    );
  } catch {
    return start;
  }
}

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * The items the choice prints, in the order of their collections and, in each, links then
 * annotations; an item in two collections once. `keyOf`: a collection's key in its release.
 */
export function printedItems(
  collections: readonly ContentCollection[],
  choice: ContentChoice | undefined,
  keyOf: (c: ContentCollection, i: number) => string,
): PrintedItem[] {
  const seen = new Set<string>();
  const items: PrintedItem[] = [];
  collections.forEach((c, i) => {
    const out = new Set(choice?.annotations?.[keyOf(c, i)] ?? []);
    const add = (item: PrintedItem) => {
      if (out.has(item.id) || seen.has(item.id)) return;
      seen.add(item.id);
      items.push(item);
    };
    for (const l of c.links) {
      const to = passageName(l.target.start, l.target.end);
      const note = l.note ? squash(l.note) : "";
      add({
        id: l.id,
        start: l.source.start,
        quote: l.quote,
        anchor: l.anchor as PinnedWords | null,
        text: note ? `${to}; ${note}` : to,
      });
    }
    for (const a of c.annotations)
      add({
        id: a.id,
        start: a.source.start,
        quote: a.quote,
        anchor: a.anchor as PinnedWords | null,
        text: squash(a.body),
      });
  });
  return items.filter((item) => item.text !== "");
}

/** "Gen.1.1" (a part letter after it is ignored) as its book, chapter and verse. */
function verseOf(osis: string): { book: string; chapter: number; verse: number } | null {
  const m = /^([^.]+)\.(\d+)\.(\d+)/.exec(osis);
  return m ? { book: m[1] ?? "", chapter: Number(m[2]), verse: Number(m[3]) } : null;
}

/** A verse's text as the marks count it: its content's words, without its headings. */
function textOf(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => {
      if (typeof n === "string") return n;
      if (n.type === "char" || n.type === "span") return textOf(n.content);
      return "";
    })
    .join("");
}

/**
 * Where in a verse's text a mark goes after the words `quote`: the end of the occurrence nearest
 * `near` (the offset the words were pinned at, when they're pinned in this verse), or of the
 * words' last part when they run on from the verse before. Null when they aren't found.
 */
function afterWords(
  text: string,
  quote: string,
  near: number | null,
  runsOn: boolean,
): number | null {
  // The text with its whitespace squashed, and where each of its characters came from.
  let flat = "";
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (/\s/.test(ch)) {
      if (flat === "" || flat.endsWith(" ")) continue;
      flat += " ";
    } else flat += ch;
    from.push(i);
  }
  const words = squash(quote);
  if (words === "") return null;
  const ends: number[] = [];
  if (runsOn) {
    // The longest start of the verse that ends the words.
    for (let k = Math.min(flat.length, words.length); k > 0; k--)
      if (
        (k === flat.length || /[\s\p{P}]/u.test(flat[k] ?? "")) &&
        flat.slice(0, k).trim() !== "" &&
        words.endsWith(flat.slice(0, k).trimEnd())
      ) {
        ends.push(k);
        break;
      }
  } else
    for (let at = flat.indexOf(words); at >= 0; at = flat.indexOf(words, at + 1))
      ends.push(at + words.length);
  if (ends.length === 0) return null;
  const toText = (k: number) => (from[k - 1] ?? -1) + 1;
  const best =
    near === null
      ? (ends[0] ?? 0)
      : ends.reduce((a, b) => (Math.abs(toText(b) - near) < Math.abs(toText(a) - near) ? b : a));
  return toText(best);
}

/** Before any paragraph or heading that ends a verse: those open what follows it. */
const isBreak = (node: Inline) =>
  typeof node !== "string" && (node.type === "block" || node.type === "heading");

/**
 * The content with a note's mark put `at` that many characters into its text, or at its end
 * (before the breaks that end it) when `at` is null.
 */
function insertMark(nodes: readonly Inline[], at: number | null, position: number): Inline[] {
  const mark: Inline = { type: "note", position };
  if (at === null) {
    let end = nodes.length;
    while (end > 0 && isBreak(nodes[end - 1] as Inline)) end--;
    return [...nodes.slice(0, end), mark, ...nodes.slice(end)];
  }
  let left = at;
  let done = false;
  const walk = (list: readonly Inline[]): Inline[] =>
    list.flatMap((n): Inline[] => {
      if (done) return [n];
      if (typeof n === "string") {
        if (left <= n.length) {
          done = true;
          return [n.slice(0, left), mark, n.slice(left)].filter((x) => x !== "");
        }
        left -= n.length;
        return [n];
      }
      if (n.type === "char" || n.type === "span") return [{ ...n, content: walk(n.content) }];
      return [n];
    });
  const out = walk(nodes);
  return done ? out : insertMark(nodes, null, position);
}

/** The parts of a release's verse this reads and changes. */
interface ItemVerse {
  /** The canonical verses it stands for (a release's verses have them). */
  readonly canonical?: readonly string[];
  readonly chapter?: number;
  readonly verse?: number;
  readonly to?: number | null;
  readonly content: unknown;
  readonly notes: readonly unknown[];
}

/** Added notes are numbered from here, clear of any a verse already has or marks. */
const ADDED = 2_000_000;

/**
 * The book with the items on its verses as notes, after the translator's notes already on each:
 * an item's verse is the one standing for its first canonical verse, and its mark goes after its
 * words where they're found in the verse (`afterWords`; in the verse they end in when they run on
 * past it), or at the verse's end. Items on verses the book doesn't have aren't printed.
 */
export function withItems<
  B extends {
    readonly osis: string;
    readonly chapters: readonly { readonly verses: readonly ItemVerse[] }[];
  },
>(book: B, items: readonly PrintedItem[]): B {
  const mine = items.filter((item) => verseOf(item.start)?.book === book.osis);
  if (mine.length === 0) return book;
  const find = (osis: string): { c: number; v: number } | null => {
    const ref = verseOf(osis);
    if (!ref || ref.book !== book.osis) return null;
    const plain = `${ref.book}.${ref.chapter}.${ref.verse}`;
    for (const [c, ch] of book.chapters.entries()) {
      const v = ch.verses.findIndex((x) =>
        x.canonical
          ? x.canonical.includes(plain)
          : x.chapter === ref.chapter &&
            x.verse !== undefined &&
            x.verse <= ref.verse &&
            ref.verse <= (x.to ?? x.verse),
      );
      if (v >= 0) return { c, v };
    }
    return null;
  };
  const chapters = book.chapters.map((ch) => ({ ...ch, verses: [...ch.verses] }));
  for (const item of mine) {
    const first = find(item.start);
    if (!first) continue;
    // The mark goes after the words: in the verse they end in when they run on past their first.
    const runsOn = item.anchor !== null && item.anchor.end.verse !== item.anchor.start.verse;
    const last = runsOn && item.anchor ? find(item.anchor.end.verse) : null;
    const at = last ?? first;
    const chapter = chapters[at.c];
    const verse = chapter?.verses[at.v];
    if (!chapter || !verse) continue;
    const notes = verse.notes as readonly { position?: number }[];
    const position = Math.max(ADDED, ...notes.map((n) => (n.position ?? 0) + 1));
    const content = verse.content as readonly Inline[];
    // Where the words were pinned, to choose between their repeats in one verse.
    const near = !runsOn && item.anchor ? item.anchor.end.offset : null;
    const offset = item.quote ? afterWords(textOf(content), item.quote, near, last !== null) : null;
    chapter.verses[at.v] = {
      ...verse,
      content: insertMark(content, offset, position),
      notes: [...verse.notes, { position, body: [item.text] }],
    };
  }
  return { ...book, chapters } as B;
}
