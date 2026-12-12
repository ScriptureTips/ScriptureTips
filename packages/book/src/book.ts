/**
 * The neutral book description (book-designer.md §9): what to print, with every piece of content
 * resolved, and no engine's syntax in it. The Typst templates (`templates/`) turn it into a PDF,
 * so the engine could be replaced without touching the designer or the data. Measurements are in
 * mm. Stored with each build as `book.json`.
 */

import type { PaperId } from "./paper.ts";

export interface Book {
  title: string;
  subtitle: string;
  format: Format;
  fonts: { body: string; hebrew: string };
  /** The attribution and license page (book-designer.md §3): one paragraph each. */
  credits: string[];
  body: Element[];
}

export interface Format {
  /** Trim size. */
  width: number;
  height: number;
  /** Printed past the trim, for a printer that trims the pages: 0 (none) unless the edition asks. */
  bleed: number;
  margins: { top: number; bottom: number; inner: number; outer: number };
  /** Between the two text columns; wide enough for a center column of notes when used. */
  gutter: number;
  /** Body type size and line spacing, in points. */
  fontSize: number;
  leading: number;
  /** Paper thickness, for the spine width (book-designer.md §6.1). */
  caliper: number;
  /** How it is bound: a coil or a saddle stitch has no spine to speak of. */
  binding: Binding;
  /**
   * A saddle-stitched book's booklets: sheets in each, and their paper. Left out, the defaults
   * (`bookletOf`); ignored for other bindings.
   */
  booklet?: Booklet;
  /**
   * The sheets a book of single leaves (coil, perfect, case) is printed on, a page to a side. Left
   * out, each page of the print PDF is the page itself, with its bleed. Ignored for a saddle stitch.
   */
  sheet?: LeafSheet;
  /** A color interior, or black and white. */
  color: boolean;
  /** Where the page number goes; left out, at the top outer corner (`DEFAULT_NUMBERS`). */
  numbers?: NumberPosition;
  /** Where the running head goes; left out, at the top center (`DEFAULT_HEAD`). */
  head?: HeadPosition;
}

/** Where a page's number is printed (book-designer.md §6.6). */
export const NUMBER_POSITIONS = [
  "top-outer",
  "top-center",
  "bottom-center",
  "bottom-outer",
] as const;
export type NumberPosition = (typeof NUMBER_POSITIONS)[number];
/** Where the running head (the verse range on the page) is printed. */
export const HEAD_POSITIONS = ["top-center", "top-outer"] as const;
export type HeadPosition = (typeof HEAD_POSITIONS)[number];
export const DEFAULT_NUMBERS: NumberPosition = "top-outer";
export const DEFAULT_HEAD: HeadPosition = "top-center";

export type Binding = "perfect" | "case" | "coil" | "saddle";

/** How a saddle-stitched book's booklets are printed (booklet.ts). */
/**
 * Where on its sheet of paper a page (a saddle stitch's two pages) is printed, on the sheet's
 * front; on its back it's mirrored across, so the two sides fall behind each other (the owner,
 * 2026-12-10).
 */
export const SHEET_PLACES = [
  "top-left",
  "top-center",
  "top-right",
  "middle-left",
  "center",
  "middle-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
] as const;
export type SheetPlace = (typeof SHEET_PLACES)[number];
export const DEFAULT_PLACE: SheetPlace = "center";

/** The paper a book of single leaves is printed on, and where the page goes on it. */
export interface LeafSheet {
  /** A named size, or one of the user's own. */
  readonly paper: PaperId | "custom";
  /** The paper's size in mm, either way round (`leafPaper`). */
  readonly width: number;
  readonly height: number;
  /** Left out, the center (`DEFAULT_PLACE`). */
  readonly at?: SheetPlace;
  /**
   * The user's compensation for their printer (the owner, 2026-12-10): what's printed moves this
   * far right and down, in mm, the same on every side as it's looked at. Left out, 0.
   */
  readonly offsetX?: number;
  readonly offsetY?: number;
}

export interface Booklet {
  /** Sheets folded together into each booklet (4 pages each); the last booklet may have fewer. */
  readonly sheets: number;
  /** The paper each sheet is printed on: a named size, or one of the user's own. */
  readonly paper: PaperId | "custom";
  /**
   * The paper's size in mm, either way round (it's printed landscape): a named size's own, or
   * what the user typed for a custom one.
   */
  readonly width: number;
  readonly height: number;
  /** Where the two pages go on each sheet; left out, the center (`DEFAULT_PLACE`). */
  readonly at?: SheetPlace;
  /** The printer compensation, as `LeafSheet`'s. */
  readonly offsetX?: number;
  readonly offsetY?: number;
}

export type Element =
  | { type: "title" }
  | { type: "credits" }
  | {
      type: "scripture";
      /** OSIS ID. */
      book: string;
      /** The book's title ("Psalms"), and its name before a chapter ("Psalm 23:1–6"). */
      name: string;
      headName: string;
      chapters: Chapter[];
      /** Where the translator's notes go: the foot of the column, or a center column. */
      notes: "foot" | "center";
    };

export interface Chapter {
  number: number;
  blocks: Block[];
}

/** A paragraph, a poetry line, a heading or a stanza break, as the translation lays it out. */
export type Block =
  | { kind: "paragraph" | "poetry1" | "poetry2"; runs: Run[] }
  | { kind: "heading"; runs: Run[] }
  | { kind: "break" };

export type Run =
  | { t: "text"; text: string }
  | { t: "style"; style: "italic" | "bold" | "smallcaps"; runs: Run[] }
  /** The LEB's marks around an idiomatic phrase. */
  | { t: "idiom"; runs: Run[] }
  /** A chapter's number, at the start of its first verse. */
  | { t: "chapter"; number: number; mark?: string }
  /** `cv`: "3:16", for the running head. `mark`: how the verse differs from its source (†‡§). */
  | { t: "verse"; label: string; cv: string; mark?: string }
  | { t: "note"; cv: string; body: Run[] }
  /** A source's designation after its verses ("LEB"), as its license asks. */
  | { t: "designation"; text: string };
