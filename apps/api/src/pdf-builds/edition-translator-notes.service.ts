import { Inject, Injectable } from "@nestjs/common";
import {
  and,
  asc,
  compilation,
  compilationRule,
  compilationVerse,
  eq,
  inArray,
  sql,
  translation,
  translatorNote,
  verseText,
} from "@scripturetips/db";
import { canIncludeNotes } from "@scripturetips/licenses";
import { parseOsisRef, toOrdinalRange } from "@scripturetips/passage";
import { DATABASE, type Database } from "../database.ts";
import { type NoteVerse, type OtherNote, withEditionNotes } from "./translator-notes.ts";

type Translation = typeof translation.$inferSelect;

/**
 * The translator's notes a release copies (domain-model §2.6, book-designer.md §8): those of the
 * translations its compilation takes text from, on that text, where the license lets them be
 * included. Other translations' notes are imported into a release later
 * (`ReleaseContentService`).
 */
@Injectable()
export class EditionTranslatorNotesService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** A compilation's verses with the notes a first release copies. */
  async apply<V extends NoteVerse>(compilationId: string, verses: readonly V[]): Promise<V[]> {
    return withEditionNotes(verses, await this.included(compilationId), []);
  }

  /** The notes of `translations` on the verses' canonical verses, in verse order. */
  async notes(
    translations: readonly Translation[],
    verses: readonly NoteVerse[],
  ): Promise<OtherNote[]> {
    if (translations.length === 0) return [];
    // One range per book, from the first of the verses to the last.
    const books = new Map<string, { start: number; end: number }>();
    for (const canonical of verses.flatMap((v) => v.canonical)) {
      const ref = parseOsisRef(canonical);
      const { start, end } = toOrdinalRange({ start: ref, end: ref });
      const span = books.get(ref.book);
      books.set(ref.book, {
        start: Math.min(start, span?.start ?? start),
        end: Math.max(end, span?.end ?? end),
      });
    }
    if (books.size === 0) return [];
    const names = new Map(translations.map((t) => [t.id, t.abbreviation]));
    const rows = await this.db
      .select({
        translationId: verseText.translationId,
        canonical: verseText.canonical,
        kind: translatorNote.kind,
        category: translatorNote.category,
        body: translatorNote.body,
      })
      .from(translatorNote)
      .innerJoin(verseText, eq(verseText.id, translatorNote.verseTextId))
      .where(
        and(
          inArray(verseText.translationId, [...names.keys()]),
          sql`(${sql.join(
            [...books.values()].map(
              (r) => sql`${verseText.canonicalRange} && int4range(${r.start}, ${r.end}, '[]')`,
            ),
            sql` or `,
          )})`,
        ),
      )
      .orderBy(
        asc(verseText.translationId),
        asc(verseText.chapter),
        asc(verseText.verse),
        asc(translatorNote.position),
      );
    return rows.map((r) => ({
      from: names.get(r.translationId) ?? "",
      canonical: r.canonical,
      kind: r.kind,
      category: r.category,
      body: r.body as unknown[],
    }));
  }

  /**
   * The catalog IDs of the translations the compilation takes text from whose licenses let their
   * notes be included.
   */
  private async included(compilationId: string): Promise<Set<string>> {
    const [c] = await this.db
      .select({ base: compilation.baseTranslationId })
      .from(compilation)
      .where(eq(compilation.id, compilationId));
    const rules = await this.db
      .select({ id: compilationRule.sourceTranslationId })
      .from(compilationRule)
      .where(eq(compilationRule.compilationId, compilationId));
    const picked = await this.db
      .selectDistinct({ id: compilationVerse.sourceTranslationId })
      .from(compilationVerse)
      .where(eq(compilationVerse.compilationId, compilationId));
    const ids = [c?.base, ...rules.map((r) => r.id), ...picked.map((r) => r.id)].filter(
      (id): id is string => typeof id === "string",
    );
    if (ids.length === 0) return new Set();
    const rows = await this.db
      .select({ catalogId: translation.catalogId, licenseKey: translation.licenseKey })
      .from(translation)
      .where(inArray(translation.id, [...new Set(ids)]));
    return new Set(rows.filter((t) => canIncludeNotes(t.licenseKey)).map((t) => t.catalogId));
  }
}
