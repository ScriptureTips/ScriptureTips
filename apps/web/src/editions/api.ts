import { cookies } from "next/headers";
import { cache } from "react";
import type { HeadPosition, NumberPosition, SheetPlace } from "./positions.ts";

/**
 * The signed-in user's editions and releases (apps/api `EditionsController`,
 * `ReleasesController`, book-designer.md §8). Server components only; each getter is null (or
 * empty) when it can't be had.
 */

const API = process.env["API_URL"] ?? "http://api:3001/api";

async function get<T>(path: string): Promise<T | null> {
  const cookie = (await cookies()).toString();
  if (!cookie) return null;
  try {
    const res = await fetch(`${API}${path}`, { headers: { cookie }, cache: "no-store" });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export interface Edition {
  id: string;
  title: string;
  /** The compilation it was made from; null once that's deleted (its releases keep their copy). */
  compilation: { slug: string; title: string } | null;
  /** How many releases it has: always one at least, since it goes with its last. */
  releases: number;
  createdAt: string;
}

export interface SectionSize {
  books: number;
  chapters: number;
  words: number;
}

/** A compilation an edition can be made from (apps/api `CompilationChoice`). */
export interface CompilationChoice {
  slug: string;
  title: string;
  base: { id: string; abbreviation: string; name: string };
  sections: { ot: SectionSize | null; nt: SectionSize | null; additional: SectionSize | null };
}

/** An edition build's print settings (packages/book `LayoutSettings`). */
export interface LayoutSettings {
  format: {
    width: number;
    height: number;
    bleed: number;
    margins: { top: number; bottom: number; inner: number; outer: number };
    gutter: number;
    fontSize: number;
    leading: number;
    caliper: number;
    binding: Binding;
    /**
     * A saddle-stitched book's booklets: sheets in each, and their paper (an id of `papers`, or
     * `custom`) with its size in mm; and where the two pages go on it, left out at the center.
     */
    booklet?: {
      sheets: number;
      paper: string;
      width: number;
      height: number;
      at?: SheetPlace;
      offsetX?: number;
      offsetY?: number;
    };
    /**
     * The paper another binding's pages are printed on, one to a side, and where on it; left out,
     * the print PDF's pages are the book's own.
     */
    sheet?: {
      paper: string;
      width: number;
      height: number;
      at?: SheetPlace;
      offsetX?: number;
      offsetY?: number;
    };
    color: boolean;
    /** Left out at their defaults: top outer, top center. */
    numbers?: NumberPosition;
    head?: HeadPosition;
  };
  fonts: { body: string; hebrew: string };
  /** What of the release is left out (the *Content* tool); none when nothing is. */
  content?: ContentChoice;
}

/**
 * What of a release is left out of its print (packages/book `ContentChoice`): books by OSIS ID,
 * translator's notes by translation (`own`: the compilation's) and book, annotations by
 * collection and item. Lists sorted, empty ones left out. `order`: the books in the order
 * they're printed, when it isn't the release's.
 */
export interface ContentChoice {
  books?: string[];
  order?: string[];
  notes?: Record<string, string[]>;
  annotations?: Record<string, string[]>;
  /** Translator's notes left out one by one: by book, `chapter:verse:position`. */
  entries?: Record<string, string[]>;
}

/** apps/api `PageNotes`: a book's translator's notes on some chapters, by translation. */
export interface PageNotes {
  sources: {
    id: string;
    abbreviation: string;
    name: string;
    notes: { entry: string; ref: string; text: string }[];
  }[];
}

/** packages/book `PreviewChapters`: the chapters on each preview image, or null for none. */
export type PreviewChapters = ([number, number] | null)[];

/** apps/api `ContentView`: what a release holds, for the *Content* tool. */
export interface ReleaseContentView {
  /** Its books, in order, with their chapters and words. */
  books: { osis: string; chapters: number; words: number }[];
  /** Each translation's notes, the books they're in, and their words in each book. */
  notes: {
    id: string;
    abbreviation: string;
    name: string;
    books: string[];
    words: Record<string, number>;
  }[];
  collections: {
    key: string;
    title: string;
    items: {
      id: string;
      kind: "link" | "annotation";
      source: { start: string; end: string };
      target: { start: string; end: string } | null;
      text: string | null;
    }[];
  }[];
}

/** apps/api `ImportChoices`: what can be imported into a release. */
export interface ImportChoices {
  /** The user's collections the release hasn't, with their items, shown to tick. */
  collections: {
    id: string;
    title: string;
    items: ReleaseContentView["collections"][number]["items"];
  }[];
  translations: { id: string; abbreviation: string; name: string; allowed: boolean }[];
}

export type { HeadPosition, NumberPosition, SheetPlace } from "./positions.ts";

/** A named paper size, in mm, portrait (apps/api `LayoutOptions.booklet.papers`). */
export interface Paper {
  id: string;
  width: number;
  height: number;
}

export type Binding = "perfect" | "case" | "coil" | "saddle";

/** What the build editor offers (apps/api `LayoutOptions`). */
export interface LayoutOptions {
  presets: readonly { id: string; width: number; height: number }[];
  bindings: readonly Binding[];
  fonts: { body: readonly string[]; hebrew: readonly string[] };
  limits: Record<string, { min: number; max: number }>;
  defaults: LayoutSettings;
  /** A saddle-stitched book's booklets: the papers, and how many sheets each may have. */
  booklet: {
    papers: readonly Paper[];
    sheets: { min: number; max: number };
    /** What a custom paper's sides may be, in mm. */
    paper: { min: number; max: number };
    defaultSheets: number;
  };
}

export interface Release {
  id: string;
  edition: { id: string; title: string; slug: string | null };
  /** Null while it's a draft. */
  version: number | null;
  /** The publication name, given when it was published. */
  name: string | null;
  /** The user's name for it, unlike any other of the edition's; null for older releases. */
  label: string | null;
  /** The paper size chosen when it was made; null for older releases. */
  page: { width: number; height: number } | null;
  createdAt: string;
  publishedAt: string | null;
  books: { osis: string; chapters: number }[];
  /** The settings it was published with, or a draft's latest. */
  card: {
    width: number;
    height: number;
    margins: LayoutSettings["format"]["margins"];
    pages: number | null;
    binding: Binding;
  } | null;
}

export type BuildStatus = "none" | "queued" | "building" | "done" | "failed";

/** A leaf of pictures that moved when the text was set again: from and to the page after it. */
export interface MovedLeaf {
  insert: string;
  anchor: string | null;
  from: number;
  to: number;
}

/**
 * The release's settings and its one build (book-designer.md §8): the settings as last saved
 * (defaults filled in), how it's printed, and the build made with `builtSettings`.
 */
export interface Build {
  settings: LayoutSettings;
  /** How it's printed: its binding, paper thickness, booklets and sheet paper. */
  print: {
    binding: LayoutSettings["format"]["binding"];
    caliper: number;
    booklet?: NonNullable<LayoutSettings["format"]["booklet"]>;
    sheet?: NonNullable<LayoutSettings["format"]["sheet"]>;
  };
  status: BuildStatus;
  /**
   * The text set again with its sides swapped, for the pages after leaves between two books that
   * share a sheet: made in the background after a build.
   */
  mirror: "none" | "queued" | "building" | "done" | "failed";
  /** The settings the pages were generated with; null before the first build. */
  builtSettings: LayoutSettings | null;
  pages: number | null;
  spine: number | null;
  renderer: string | null;
  innerMargin: number | null;
  error: string | null;
  downloaded: boolean;
  /**
   * Its arrangement of the print (book-designer.md §6.6): saves so far, the save its PDFs were
   * made with, and making them again.
   */
  arrangement: {
    revision: number;
    made: number;
    status: "none" | "waiting" | "queued" | "building" | "done" | "failed";
    error: string | null;
  };
  /** Its PDFs are made, with its arrangement: they may be downloaded. */
  ready: boolean;
  /** The settings or binding changed since the pages were generated: they need generating again. */
  needsBuild: boolean;
  /** The picture leaves the last build moved, following their verses. */
  moved: MovedLeaf[];
}

export interface ReleaseState {
  release: Release;
  build: Build;
  /** The declaration wording's current version. */
  declaration: number;
}

export const myEditions = async (): Promise<Edition[] | null> =>
  (await get<{ editions: Edition[] }>("/editions"))?.editions ?? null;

/** Fetched once per request: the layout and the page both ask for it. */
export const myEdition = cache(
  async (id: string): Promise<Edition | null> =>
    (await get<{ edition: Edition }>(`/editions/${encodeURIComponent(id)}`))?.edition ?? null,
);

export const compilationChoices = async (): Promise<CompilationChoice[] | null> =>
  (await get<{ compilations: CompilationChoice[] }>("/editions/compilations"))?.compilations ??
  null;

/** Every release of the user's editions, by edition (oldest first), published ones first. */
export const myReleases = async (): Promise<Release[] | null> =>
  (await get<{ releases: Release[] }>("/releases"))?.releases ?? null;

/** The edition's releases: published ones by version, newest first, then drafts. */
export const editionReleases = async (id: string): Promise<Release[] | null> =>
  (await get<{ releases: Release[] }>(`/editions/${encodeURIComponent(id)}/releases`))?.releases ??
  null;

export const releaseState = (id: string): Promise<ReleaseState | null> =>
  get<ReleaseState>(`/releases/${encodeURIComponent(id)}`);

export const layoutOptions = (): Promise<LayoutOptions | null> =>
  get<LayoutOptions>("/layout-options");
