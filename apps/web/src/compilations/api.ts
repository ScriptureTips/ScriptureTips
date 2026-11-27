import { cookies } from "next/headers";
import { cache } from "react";
import { instance } from "../instance.ts";
import type { Verse } from "../reader/api.ts";

/** The signed-in user's compilations (apps/api `CompilationsController`). Server components only. */

export type RuleKind = "section" | "book" | "chapter" | "range";

export interface SourceView {
  id: string;
  abbreviation: string;
  name: string;
}

export interface Rule {
  id: string;
  kind: RuleKind;
  /** The section ID, or OSIS in the compilation's numbering. */
  entered: string;
  label: string;
  source: SourceView;
}

export interface CompilationSummary {
  /** The reader ID, `@handle/slug`. */
  id: string;
  slug: string;
  title: string;
  abbreviation: string;
  base: SourceView;
  language: string;
  direction: "ltr" | "rtl";
}

export type EditKind = "correction" | "adaptation";
/** The user's own wording: `pasted` until they declare it their own. */
export type Rendering = "own" | "pasted";

/** A single-verse choice (domain-model §2.3, CompilationVerse). */
export interface VerseChoice {
  id: string;
  /** OSIS in the compilation's numbering: "Gen.1.3". */
  entered: string;
  label: string;
  origin: "source" | "edited" | Rendering;
  editKind: EditKind | null;
  /** Null for the user's own wording. */
  source: SourceView | null;
  changeNote: string | null;
  /** An edited verse's source has changed since the edit. */
  sourceChanged: boolean;
}

/** A passage of the compilation beside other translations (apps/api `CompareView`). */
export interface CompareView {
  label: string;
  entered: string;
  columns: {
    id: string;
    abbreviation: string;
    name: string;
    direction: "ltr" | "rtl";
    compilable: boolean;
  }[];
  /** `shown`: the translation the user last showed the verse in (catalog ID), if any. */
  rows: { verse: Verse; compare: Verse[][]; shown?: string }[];
}

/** `ref` in the compilation's numbering beside `with` (catalog IDs), or null. */
export function compareView(slug: string, ref: string, ids: string[]): Promise<CompareView | null> {
  const query = new URLSearchParams({ ref, with: ids.join(",") });
  return get<CompareView>(`/${encodeURIComponent(slug)}/compare?${query}`);
}

export interface Compilation extends CompilationSummary {
  /** The translations the editor compares it with (catalog IDs), in column order. */
  compareWith: string[];
  scheme: string;
  rules: Rule[];
  verses: VerseChoice[];
}

/** A translator's note as the compilation has it (domain-model §2.3, `CompilationNote`). */
export interface NoteEdit {
  position: number;
  origin: "original" | "modified" | "own";
  removed: boolean;
  /** Its text now; for a removed note, the source's. */
  text: string;
  /** The source's note, for an original or modified one. */
  sourceText: string | null;
  /** For an own note: how many of the verse's words come before its mark. */
  after: number | null;
}

/** One verse as the compilation has it, and as each translation that may be taken has it. */
export interface VerseEditor {
  label: string;
  entered: string;
  current: {
    origin: VerseChoice["origin"];
    source: SourceView | null;
    edit: EditKind | null;
    text: string;
  };
  choice: VerseChoice | null;
  /** For the user's own wording: its authorship evidence (domain-model §2.3.1). */
  authorship: {
    sessions: number;
    events: number;
    externalPastes: number;
    verified: boolean;
    declaredAt: string | null;
    similarity: { translation: SourceView; score: number; matched: string[] }[];
  } | null;
  /** The version of the declaration statement to show (messages `statement{n}`). */
  statement: number;
  /** Its translator's notes, to change: null unless it's edited or the user's own wording. */
  notes: NoteEdit[] | null;
  /** Its words, as written: an own note is marked after one of them. */
  words: string[];
  options: {
    translation: SourceView;
    text: string;
    modifiable: boolean;
    correctionLimit: number;
  }[];
}

const API = process.env["API_URL"] ?? "http://api:3001/api";

async function get<T>(path: string, root = "/compilations"): Promise<T | null> {
  const cookie = (await cookies()).toString();
  if (!cookie) return null;
  try {
    const res = await fetch(`${API}${root}${path}`, {
      headers: { cookie },
      cache: "no-store",
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function myCompilations(): Promise<CompilationSummary[]> {
  if (!(await instance()).accountsOpen) return [];
  return (await get<{ compilations: CompilationSummary[] }>(""))?.compilations ?? [];
}

/** Fetched once per request: the page's title and the page itself both ask for it. */
export const myCompilation = cache(
  (slug: string): Promise<Compilation | null> => get<Compilation>(`/${encodeURIComponent(slug)}`),
);

/** The verse editor's view of `ref`, or the API's error code for it. */
export async function verseEditor(
  slug: string,
  ref: string,
): Promise<{ ok: true; verse: VerseEditor } | { ok: false; code: string }> {
  const cookie = (await cookies()).toString();
  try {
    const res = await fetch(
      `${API}/compilations/${encodeURIComponent(slug)}/verses?ref=${encodeURIComponent(ref)}`,
      { headers: { cookie }, cache: "no-store" },
    );
    const body = (await res.json().catch(() => ({}))) as { code?: unknown };
    if (res.ok) return { ok: true, verse: body as VerseEditor };
    return { ok: false, code: typeof body.code === "string" ? body.code : "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

/** A PDF build of the compilation (apps/api `PdfBuildsController`). */
export interface PdfBuild {
  id: string;
  /** The edition it was built in, and its title. */
  editionId: string;
  edition: string;
  /** The release it was built from; null for a build without one. */
  releaseId: string | null;
  /** A release's build's layout, fixed once published; null for a build without a release. */
  settings: LayoutSettings | null;
  /** Its PDF was made with other settings than it has now. */
  outdated: boolean;
  /** When it was published, which locks it; null for a draft. */
  publishedAt: string | null;
  /** Its number among its release's published builds (the E of R1E2); null for a draft. */
  number: number | null;
  /** The build it reproduces, when it is a rerun. */
  rerunOf: string | null;
  /** The renderer and its version ("typst 0.15.1"). */
  renderer: string | null;
  /** The inner margin it was set with, in mm: widened for the page count. */
  innerMargin: number | null;
  /** The books or chapters it covers, as entered; null for the whole compilation. */
  scope: string | null;
  /** `unbuilt` until a release's draft has had its PDF asked for. */
  status: "unbuilt" | "queued" | "building" | "done" | "failed";
  pages: number | null;
  /** The cover's spine width, in mm. */
  spine: number | null;
  error: string | null;
  requestedAt: string;
  finishedAt: string | null;
  /** The files that can be downloaded now. */
  files: PdfBuildFile[];
}

/** An edition of the compilation: the format its PDFs are built in (apps/api `EditionsController`). */
export interface Edition {
  id: string;
  title: string;
  /** Trim size, in mm. */
  width: number;
  height: number;
  binding: "perfect" | "case" | "coil" | "saddle";
  /** Paper thickness per page, in mm. */
  caliper: number;
  color: boolean;
  /** Printed past the trim on every side, in mm; 0 for none. */
  bleed: number;
  /** The preset the trim size is (`152x229`, `a5` …); null for a custom size. */
  preset: string | null;
}

/** An edition with the compilation it's based on (apps/api `OwnEditionsController`). */
export interface OwnEdition extends Edition {
  compilation: { slug: string; title: string };
  /** In their order. */
  releases: { id: string; number: number; title: string }[];
}

export type PdfBuildFile = "book.pdf" | "cover.pdf" | "book.json" | "book.typ" | "cover.typ";

export async function myEditions(slug: string): Promise<Edition[]> {
  return (
    (await get<{ editions: Edition[] }>(`/${encodeURIComponent(slug)}/editions`))?.editions ?? []
  );
}

/**
 * All of the user's editions, oldest first. Fetched once per request: an edition page's title and
 * the page itself both ask for them.
 */
export const allMyEditions = cache(
  async (): Promise<OwnEdition[]> =>
    (await get<{ editions: OwnEdition[] }>("", "/editions"))?.editions ?? [],
);

/** One of the user's editions, by ID. */
export const myEdition = async (id: string): Promise<OwnEdition | undefined> =>
  (await allMyEditions()).find((e) => e.id === id);

/** A build's layout (packages/book `LayoutSettings`): mm, and type in points. */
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
    binding: Edition["binding"];
    color: boolean;
  };
  fonts: { body: string; hebrew: string };
}

interface Range {
  min: number;
  max: number;
}

/** What a build's layout form offers (apps/api `LayoutOptions`). */
export interface LayoutOptions {
  presets: { id: string; width: number; height: number }[];
  bindings: Edition["binding"][];
  fonts: { body: string[]; hebrew: string[] };
  limits: Record<
    "width" | "height" | "caliper" | "margin" | "gutter" | "fontSize" | "leading",
    Range
  >;
  /** A new build's settings. */
  defaults: LayoutSettings;
}

/** A release of an edition (apps/api `ReleaseView`). */
export interface Release {
  id: string;
  /** Its number among the edition's releases (the R of R1E2). */
  number: number;
  title: string;
  /** False for a release made before releases kept their content: it can't be built. */
  hasContent: boolean;
  /** When its content was copied from the edition. */
  createdAt: string;
}

/** A release's builds, newest first, with the files each has stored now. */
export async function releaseBuilds(
  slug: string,
  edition: string,
  release: string,
): Promise<PdfBuild[] | null> {
  const path = `/${slug}/editions/${edition}/releases/${release}/builds`;
  return (await get<{ builds: PdfBuild[] }>(path))?.builds ?? null;
}

export const layoutOptions = (): Promise<LayoutOptions | null> =>
  get<LayoutOptions>("", "/layout-options");

/** The release, or null when there's no such one (or it can't be had). */
export async function editionRelease(
  slug: string,
  edition: string,
  id: string,
): Promise<Release | null> {
  const path = `/${slug}/editions/${edition}/releases/${encodeURIComponent(id)}`;
  return (await get<{ release: Release }>(path))?.release ?? null;
}

/** One of the user's link and annotation collections (apps/api `CollectionView`). */
export interface OwnCollection {
  id: string;
  title: string;
  /** How many links and annotations are in it. */
  count: number;
}

/** A link or an annotation an edition prints on a passage (apps/api `EditionNote`). */
export interface EditionNote {
  kind: "link" | "annotation";
  id: string;
  quote: string | null;
  /** The verses its words are in, and (for a link) where it goes. */
  passage: { osis: string; label: string };
  target: { osis: string; label: string } | null;
  /** An annotation's text, or a link's note. */
  text: string | null;
  collections: string[];
  /** Which end is in the passage asked about. */
  end: "source" | "target";
}

/** The user's collections, by title; null when they can't be had. */
export async function myCollections(): Promise<OwnCollection[] | null> {
  return (await get<{ collections: OwnCollection[] }>("", "/collections"))?.collections ?? null;
}

const editionPath = (slug: string, id: string) =>
  `/${encodeURIComponent(slug)}/editions/${encodeURIComponent(id)}`;

/** The IDs of the edition's collections; null when they can't be had. */
export async function editionCollections(slug: string, id: string): Promise<string[] | null> {
  const found = await get<{ collections: string[] }>(`${editionPath(slug, id)}/collections`);
  return found?.collections ?? null;
}

/** A translation with translator's notes, and what an edition does with them (apps/api). */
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
  /** How many notes it has on the passage asked about. */
  count: number | null;
}

/** Whose translator's notes the edition has; null when unknown. */
export async function editionNoteSources(slug: string, id: string): Promise<NoteSource[] | null> {
  const path = `${editionPath(slug, id)}/translator-notes`;
  return (await get<{ translations: NoteSource[] }>(path))?.translations ?? null;
}

/** What the edition's collections hold on a canonical passage; null when it can't be had. */
export async function editionNotes(
  slug: string,
  id: string,
  ref: string,
): Promise<EditionNote[] | null> {
  const query = new URLSearchParams({ ref });
  const found = await get<{ notes: EditionNote[] }>(`${editionPath(slug, id)}/notes?${query}`);
  return found?.notes ?? null;
}

export async function myPdfBuilds(slug: string): Promise<PdfBuild[]> {
  return (
    (await get<{ builds: PdfBuild[] }>(`/${encodeURIComponent(slug)}/pdf-builds`))?.builds ?? []
  );
}
