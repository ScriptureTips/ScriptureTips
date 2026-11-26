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

async function get<T>(path: string): Promise<T | null> {
  const cookie = (await cookies()).toString();
  if (!cookie) return null;
  try {
    const res = await fetch(`${API}/compilations${path}`, {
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
  /** The build it reproduces, when it is a rerun. */
  rerunOf: string | null;
  /** The renderer and its version ("typst 0.15.1"). */
  renderer: string | null;
  /** The inner margin it was set with, in mm: widened for the page count. */
  innerMargin: number | null;
  /** The books or chapters it covers, as entered; null for the whole compilation. */
  scope: string | null;
  status: "queued" | "building" | "done" | "failed";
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

export type PdfBuildFile = "book.pdf" | "cover.pdf" | "book.json" | "book.typ" | "cover.typ";

export async function myEditions(slug: string): Promise<Edition[]> {
  return (
    (await get<{ editions: Edition[] }>(`/${encodeURIComponent(slug)}/editions`))?.editions ?? []
  );
}

export async function myPdfBuilds(slug: string): Promise<PdfBuild[]> {
  return (
    (await get<{ builds: PdfBuild[] }>(`/${encodeURIComponent(slug)}/pdf-builds`))?.builds ?? []
  );
}
