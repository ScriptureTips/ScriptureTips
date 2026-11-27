/**
 * Lays a passage's verses out for reading: the translation's paragraphs, poetry lines and
 * headings, with each verse number where its text begins, and note marks lettered in reading
 * order. Verses run on inside a paragraph, and a paragraph can run across verses, as printed.
 */

import type { Inline, Note, Verse } from "./api.ts";

/** Text to draw: the API's inline markup, with each note replaced by its lettered mark. */
export type Shown =
  | string
  | { type: "char"; marker: string; content: Shown[]; attributes?: Record<string, string> }
  | { type: "span"; span: string; content: Shown[] }
  | { type: "mark"; letter: string; noteId: string; body: Shown[] }
  /** A source's designation after its verses ("(LEB)"), linked where its license asks. */
  | { type: "designation"; text: string; url?: string };

/** The verse a piece of text is from, for study mode's selections and links. */
export interface VerseUnit {
  /** The canonical verses it holds (`Gen.4.1`). */
  canonical: readonly string[];
  /** In a compilation: the translation the verse was taken from (catalog ID). */
  source?: string;
  /** In a compilation: the wording is the compilation's own (corrected, adapted or written). */
  own: boolean;
}

/** `key`: unique in its block, for React. `unit`: set on a verse's own text, not on a designation. */
export type Piece =
  | { kind: "text"; shown: Shown; key: string; unit?: VerseUnit }
  | { kind: "verse"; label: string; id: string; mark?: VerseMark };

/** How a compilation's verse differs from a translation's: shown by its number. */
export type VerseMark = "correction" | "adaptation" | "own" | "pasted";

/** `key`: unique in the passage, for React. */
export type Block =
  | { kind: "heading"; marker: string; content: Shown[]; key: string }
  | { kind: "block"; marker: string; pieces: Piece[]; key: string };

/** A note with its letter, the verse it's on, and the id its mark links to. */
export interface PlacedNote {
  letter: string;
  id: string;
  verse: string;
  note: Note;
  /** In a compilation: the translation the note's verse came from (catalog ID). */
  source?: string;
  /** In a compilation: the verse's wording is the compilation's own (so are its notes' marks). */
  own?: boolean;
}

export interface Laid {
  blocks: Block[];
  notes: PlacedNote[];
}

/** a, b … z, aa, ab …: letters for note marks, as printed Bibles letter them. */
export function letter(n: number): string {
  return n < 26
    ? String.fromCharCode(97 + n)
    : letter(Math.floor(n / 26) - 1) + String.fromCharCode(97 + (n % 26));
}

const verseLabel = (v: Verse) => v.published ?? (v.to ? `${v.verse}–${v.to}` : String(v.verse));

/** The abbreviation a translation (catalog ID) goes by, to name whose a note is. */
export type SourceName = (id: string) => string | undefined;

/** A note's body for its tip, ending with whose note it is: " (KJV)". */
const noted = (
  note: Pick<Note, "body" | "from">,
  v: Verse,
  nameOf: SourceName,
  fallback?: string,
): Shown[] => {
  const source = v.source ?? fallback;
  const name = note.from ?? (source ? nameOf(source) : undefined);
  return name ? [...noteBody(note.body), ` (${name})`] : noteBody(note.body);
};

/** The designation a verse's text must be followed by, and the site it links to. */
export type DesignationOf = (v: Verse) => { text: string; url?: string } | undefined;

/**
 * `designationOf`: the attribution a license asks for after quoted text (licenses.md §8,
 * `attribution`), placed once after each run of verses from the same source.
 */
export function layOut(
  verses: readonly Verse[],
  prefix: string,
  designationOf: DesignationOf = () => undefined,
  nameOf: SourceName = () => undefined,
): Laid {
  const blocks: Block[] = [];
  const notes: PlacedNote[] = [];
  let open: Extract<Block, { kind: "block" }> | undefined;

  const start = (marker: string) => {
    open = { kind: "block", marker, pieces: [], key: `b${blocks.length}` };
    blocks.push(open);
  };

  for (const v of verses) {
    let numbered = false;
    const byPosition = new Map(v.notes.map((n) => [n.position, n]));
    const placed = new Set<Note>();

    /** Letters the note at `position` and returns its mark. */
    const mark = (position: number): Shown | undefined => {
      const note = byPosition.get(position);
      if (!note) return undefined;
      placed.add(note);
      const l = note.caller !== "+" && note.caller !== "-" ? note.caller : letter(notes.length);
      const id = `${prefix}-n${notes.length}`;
      notes.push({
        letter: l,
        id,
        verse: `${v.chapter}:${verseLabel(v)}`,
        note,
        ...(v.source ? { source: v.source } : {}),
        ...(v.edit || v.rendering ? { own: true } : {}),
      });
      return { type: "mark", letter: l, noteId: id, body: noted(note, v, nameOf) };
    };
    const show = (nodes: readonly Inline[]): Shown[] =>
      nodes.flatMap((n): Shown[] => {
        if (typeof n === "string") return [n];
        if (n.type === "note") return [mark(n.position)].filter((m): m is Shown => m !== undefined);
        if (n.type === "char") return [{ ...n, content: show(n.content) }];
        if (n.type === "span") return [{ ...n, content: show(n.content) }];
        // A block or heading nested in a span or style isn't produced by the import.
        return [];
      });

    const push = (shown: Shown) => {
      // Verse 0 is a Psalm heading (or the Sirach prologue, which has its own paragraphs).
      if (!open) start(v.verse === 0 ? "d" : "p");
      if (!numbered) {
        numbered = true;
        // A Psalm heading or the Sirach prologue (verse 0) is printed without a number.
        if (v.verse !== 0)
          open?.pieces.push({
            kind: "verse",
            label: verseLabel(v),
            id: `${prefix}-v${v.chapter}-${v.verse}`,
            ...(v.edit || v.rendering ? { mark: v.edit ?? v.rendering } : {}),
          });
      }
      open?.pieces.push({
        kind: "text",
        shown,
        key: `t${open.pieces.length}`,
        unit: {
          canonical: v.canonical,
          ...(v.source ? { source: v.source } : {}),
          own: v.edit !== undefined || v.rendering !== undefined,
        },
      });
    };

    for (const h of v.headings) {
      open = undefined;
      blocks.push({
        kind: "heading",
        marker: h.marker,
        content: show(h.content),
        key: `b${blocks.length}`,
      });
    }
    for (const node of v.content) {
      if (typeof node === "string") {
        if (node.trim() !== "" || numbered) push(node);
      } else if (node.type === "block") {
        start(node.marker);
      } else if (node.type === "heading") {
        open = undefined;
        blocks.push({
          kind: "heading",
          marker: node.marker,
          content: show(node.content),
          key: `b${blocks.length}`,
        });
      } else {
        for (const s of show([node])) push(s);
      }
    }
    // A note the markup doesn't mark is still listed, so none is ever hidden.
    for (const n of v.notes) if (!placed.has(n)) mark(n.position);
    const d = designationOf(v);
    const next = verses[verses.indexOf(v) + 1];
    if (d && open && (!next || designationOf(next)?.text !== d.text))
      open.pieces.push({
        kind: "text",
        shown: { type: "designation", ...d },
        key: `t${open.pieces.length}`,
      });
  }
  return { blocks, notes };
}

/**
 * A note's body as text to draw (a note holds no notes, blocks or headings of its own). The
 * note's own reference (`fr`, "23.2") is left out: the list already shows the verse.
 */
export function noteBody(nodes: readonly Inline[]): Shown[] {
  return nodes.flatMap((n): Shown[] => {
    if (typeof n === "string") return [n];
    if (n.type === "char" && n.marker === "fr") return [];
    if (n.type === "char" || n.type === "span") return [{ ...n, content: noteBody(n.content) }];
    return [];
  });
}

/**
 * One verse's words with its note marks in place, lettered from "a" within the verse (for the
 * compare and edit views, which have no list of notes under the text: the marks' tips hold them).
 * `prefix` makes the marks' ids unique on the page.
 */
export function withNoteMarks(
  verse: Verse,
  prefix: string,
  nameOf: SourceName = () => undefined,
  /** The translation a column's verses are from, when they don't name it themselves. */
  source?: string,
): Shown[] {
  const byPosition = new Map(verse.notes.map((n) => [n.position, n]));
  const placed = new Set<Note>();
  let count = 0;
  const mark = (position: number): Shown | undefined => {
    const note = byPosition.get(position);
    if (!note || placed.has(note)) return undefined;
    placed.add(note);
    const l = note.caller !== "+" && note.caller !== "-" ? note.caller : letter(count);
    const noteId = `${prefix}-n${count++}`;
    return { type: "mark", letter: l, noteId, body: noted(note, verse, nameOf, source) };
  };
  const show = (nodes: readonly Inline[]): Shown[] =>
    nodes.flatMap((n): Shown[] => {
      if (typeof n === "string") return [n];
      if (n.type === "note") return [mark(n.position)].filter((m): m is Shown => m !== undefined);
      if (n.type === "char" || n.type === "span") return [{ ...n, content: show(n.content) }];
      return [];
    });
  const shown = show(verse.content);
  // A note the markup doesn't mark is still shown, so none is ever hidden.
  for (const n of verse.notes) {
    const m = mark(n.position);
    if (m) shown.push(m);
  }
  return shown;
}
