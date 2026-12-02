import { cookies } from "next/headers";
import { cache } from "react";
import type { HeadPosition, NumberPosition } from "./positions.ts";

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
  /** The user's own note of what it's for. */
  description: string | null;
  compilation: { slug: string; title: string };
  /** How many releases it has. */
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

/** One of the user's collections, and whether the edition prints it. */
export interface CollectionChoice {
  id: string;
  title: string;
  links: number;
  annotations: number;
  words: number;
  /** How many chapters its items are in. */
  chapters: number;
  included: boolean;
}

/** A translation with translator's notes, and what an edition does with them. */
export interface NoteSource {
  /** Its catalog ID. */
  id: string;
  abbreviation: string;
  name: string;
  /** The compilation takes text from it. */
  source: boolean;
  /** Its license lets its notes go into an edition. */
  allowed: boolean;
  included: boolean;
  /** How many it has on the passage asked about. */
  count: number | null;
  notes: number;
  words: number;
  /** How many chapters its notes are in. */
  chapters: number;
}

/** A link or an annotation an edition prints on a passage (apps/api `EditionNote`). */
export interface EditionNote {
  kind: "link" | "annotation";
  id: string;
  quote: string | null;
  passage: { osis: string; label: string };
  target: { osis: string; label: string } | null;
  /** An annotation's text, or a link's note. */
  text: string | null;
  collections: string[];
  /** Which end is in the passage asked about. */
  end: "source" | "target";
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
     * `custom`) with its size in mm.
     */
    booklet?: { sheets: number; paper: string; width: number; height: number };
    color: boolean;
    /** Left out at their defaults: top outer, top center. */
    numbers?: NumberPosition;
    head?: HeadPosition;
  };
  fonts: { body: string; hebrew: string };
}

export type { HeadPosition, NumberPosition } from "./positions.ts";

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
  edition: { id: string; title: string; slug: string };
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

export interface Checkpoint {
  id: string;
  settings: LayoutSettings;
  createdAt: string;
  status: BuildStatus;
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
    status: "none" | "queued" | "building" | "done" | "failed";
    error: string | null;
  };
  /** Its PDFs are made, with its arrangement: they may be downloaded. */
  ready: boolean;
  /** How it's printed now: its binding, paper thickness and booklets (not part of its settings' identity). */
  print: {
    binding: LayoutSettings["format"]["binding"];
    caliper: number;
    booklet?: NonNullable<LayoutSettings["format"]["booklet"]>;
  };
  /** Its binding changed what the text is set with: it needs a new build. */
  needsBuild: boolean;
}

export interface ReleaseState {
  release: Release;
  checkpoints: Checkpoint[];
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

/** The user's collections, and how many chapters the chosen ones are in together. */
export const editionCollections = cache(
  (id: string): Promise<{ collections: CollectionChoice[]; chapters: number } | null> =>
    get(`/editions/${encodeURIComponent(id)}/collections`),
);

/** The translations with notes, and how many chapters the chosen ones are in together. */
export const editionNoteSources = cache(
  (id: string): Promise<{ translations: NoteSource[]; chapters: number } | null> =>
    get(`/editions/${encodeURIComponent(id)}/translator-notes`),
);

/** What the edition's collections hold on a canonical passage. */
export async function editionNotes(id: string, ref: string): Promise<EditionNote[] | null> {
  const query = new URLSearchParams({ ref });
  return (
    (await get<{ notes: EditionNote[] }>(`/editions/${encodeURIComponent(id)}/notes?${query}`))
      ?.notes ?? null
  );
}

export const editionReleases = async (id: string): Promise<Release[] | null> =>
  (await get<{ releases: Release[] }>(`/editions/${encodeURIComponent(id)}/releases`))?.releases ??
  null;

export const releaseState = (id: string): Promise<ReleaseState | null> =>
  get<ReleaseState>(`/releases/${encodeURIComponent(id)}`);

export const layoutOptions = (): Promise<LayoutOptions | null> =>
  get<LayoutOptions>("/layout-options");
