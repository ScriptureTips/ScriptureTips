import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  and,
  asc,
  compilation,
  compilationRule,
  compilationVerse,
  editionTranslatorNotes,
  eq,
  inArray,
  sql,
  translation,
  translatorNote,
  verseText,
} from "@scripturetips/db";
import { canIncludeNotes } from "@scripturetips/licenses";
import { parseOsisRef, toOrdinalRange } from "@scripturetips/passage";
import type { User } from "../auth/session.ts";
import { CompilationsService } from "../compilations/compilations.service.ts";
import { DATABASE, type Database } from "../database.ts";
import { passageOf } from "../links/words.ts";
import { WORDS } from "./edition-notes.service.ts";
import { EditionsService } from "./editions.service.ts";
import { type NoteVerse, type OtherNote, regroup, withEditionNotes } from "./translator-notes.ts";

/** A translation with translator's notes, and whether an edition has them. */
export interface NoteSource {
  /** Its catalog ID. */
  readonly id: string;
  readonly abbreviation: string;
  readonly name: string;
  /** The compilation takes text from it: its notes go with that text, and are in by default. */
  readonly source: boolean;
  /** Its license lets its notes go into an edition. */
  readonly allowed: boolean;
  readonly included: boolean;
  /** How many notes it has on the passage asked about; null when none was. */
  readonly count: number | null;
  /** How many notes it has in all, their words, and the chapters they're in. */
  readonly notes: number;
  readonly words: number;
  readonly chapters: number;
}

/** The translations with notes for an edition, and how many chapters the chosen ones are in together. */
export interface NoteSources {
  readonly translations: NoteSource[];
  readonly chapters: number;
}

interface Totals {
  readonly notes: number;
  readonly words: number;
  /** Its chapters with notes, as `book.chapter` in its own numbering. */
  readonly chapters: ReadonlySet<string>;
}

type Translation = typeof translation.$inferSelect;

interface Choice {
  readonly t: Translation;
  readonly source: boolean;
  readonly allowed: boolean;
  readonly included: boolean;
}

/**
 * The translator's notes an edition has (domain-model §2.6, §8): those of the translations its
 * compilation takes text from, on that text, unless left out; and those of any other the owner
 * adds, on every verse. Only where the license lets them be included, whatever was saved.
 */
@Injectable()
export class EditionTranslatorNotesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(EditionsService) private readonly editions: EditionsService,
    @Inject(CompilationsService) private readonly compilations: CompilationsService,
  ) {}

  /** Every translation with notes, the compilation's sources first; counted on `ref` if given. */
  async list(owner: User, id: string, ref?: string | undefined): Promise<NoteSources> {
    const range = ref ? toOrdinalRange(passageOf(ref)) : undefined;
    const e = await this.editions.own(owner, id);
    const choices = await this.choices(e.compilationId, e.id);
    const counts = range
      ? new Map(
          (
            await this.db
              .select({ id: verseText.translationId, count: sql<number>`count(*)::int` })
              .from(translatorNote)
              .innerJoin(verseText, eq(verseText.id, translatorNote.verseTextId))
              .where(
                sql`${verseText.canonicalRange} && int4range(${range.start}, ${range.end}, '[]')`,
              )
              .groupBy(verseText.translationId)
          ).map((r) => [r.id, r.count]),
        )
      : undefined;
    const totals = await this.totals();
    const together = new Set(
      choices.filter((c) => c.included).flatMap((c) => [...(totals.get(c.t.id)?.chapters ?? [])]),
    );
    const translations = choices.map(({ t, source, allowed, included }) => ({
      id: t.catalogId,
      abbreviation: t.abbreviation,
      name: t.name,
      source,
      allowed,
      included,
      count: counts ? (counts.get(t.id) ?? 0) : null,
      notes: totals.get(t.id)?.notes ?? 0,
      words: totals.get(t.id)?.words ?? 0,
      chapters: totals.get(t.id)?.chapters.size ?? 0,
    }));
    return { translations, chapters: together.size };
  }

  /** Puts a translation's notes into the edition, or leaves them out. */
  async set(owner: User, id: string, catalogId: string, included: boolean): Promise<NoteSources> {
    const e = await this.editions.own(owner, id);
    const found = (await this.choices(e.compilationId, e.id)).find(
      (c) => c.t.catalogId === catalogId,
    );
    if (!found) throw new NotFoundException({ code: "unknown-translation" });
    if (included && !found.allowed) throw new BadRequestException({ code: "notes-excluded" });
    // Only a choice that differs from the default is kept.
    if (included === (found.source && found.allowed))
      await this.db
        .delete(editionTranslatorNotes)
        .where(
          and(
            eq(editionTranslatorNotes.editionId, e.id),
            eq(editionTranslatorNotes.translationId, found.t.id),
          ),
        );
    else
      await this.db
        .insert(editionTranslatorNotes)
        .values({ editionId: e.id, translationId: found.t.id, included })
        .onConflictDoUpdate({
          target: [editionTranslatorNotes.editionId, editionTranslatorNotes.translationId],
          set: { included },
        });
    return this.list(owner, id);
  }

  /** A passage of the compilation with the edition's translator's notes. */
  async passage(owner: User, id: string, reference: string) {
    const e = await this.editions.own(owner, id);
    const read = await this.compilations.passage(owner, e.slug, reference);
    const { verses } = await this.apply(
      e.compilationId,
      e.id,
      read.passages.flatMap((p) => p.verses),
    );
    const runs = regroup(
      verses,
      read.passages.map((p) => p.verses),
    );
    return { ...read, passages: read.passages.map((p, i) => ({ ...p, verses: runs[i] ?? [] })) };
  }

  /**
   * A compilation's verses as an edition has their notes, and the translations that supply notes
   * without supplying text, which need crediting too.
   */
  async apply<V extends NoteVerse>(
    compilationId: string,
    editionId: string,
    verses: readonly V[],
  ): Promise<{ verses: V[]; noteOnly: Translation[] }> {
    const choices = await this.choices(compilationId, editionId);
    const included = new Set(choices.filter((c) => c.included).map((c) => c.t.catalogId));
    const added = choices.filter((c) => c.included && !c.source).map((c) => c.t);
    const others = await this.notes(added, verses);
    const supplying = new Set(others.map((n) => n.from));
    return {
      verses: withEditionNotes(verses, included, others),
      noteOnly: added.filter((t) => supplying.has(t.abbreviation)),
    };
  }

  /** The notes of `translations` on the verses' canonical verses, in verse order. */
  private async notes(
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
   * Each translation's notes, their words and chapters, counted once (translations change only
   * on import).
   */
  private async totals(): Promise<Map<string, Totals>> {
    if (!this.counted)
      this.counted = this.db
        .execute<{ id: string; notes: number; words: number; chapters: string[] }>(sql`
          select v.translation_id as id, count(*)::int as notes,
              sum(${WORDS(sql`n.body::text`)})::int as words,
              array_agg(distinct v.book || '.' || v.chapter) as chapters
            from ${translatorNote} n join ${verseText} v on v.id = n.verse_text_id
            group by v.translation_id`)
        .then(
          (rows) =>
            new Map(
              [...rows].map((r) => [
                r.id,
                { notes: r.notes, words: r.words, chapters: new Set(r.chapters) },
              ]),
            ),
        )
        .catch((error: unknown) => {
          this.counted = undefined;
          throw error;
        });
    return this.counted;
  }

  private counted: Promise<Map<string, Totals>> | undefined;

  /** What the edition does with each translation that has notes. */
  private async choices(compilationId: string, editionId: string): Promise<Choice[]> {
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
    const sources = new Set([c?.base, ...rules.map((r) => r.id), ...picked.map((r) => r.id)]);
    const chosen = new Map(
      (
        await this.db
          .select()
          .from(editionTranslatorNotes)
          .where(eq(editionTranslatorNotes.editionId, editionId))
      ).map((r) => [r.translationId, r.included]),
    );
    const noted = await this.db
      .selectDistinct({ id: verseText.translationId })
      .from(translatorNote)
      .innerJoin(verseText, eq(verseText.id, translatorNote.verseTextId));
    const rows = noted.length
      ? await this.db
          .select()
          .from(translation)
          .where(
            inArray(
              translation.id,
              noted.map((r) => r.id),
            ),
          )
          .orderBy(asc(translation.abbreviation), asc(translation.catalogId))
      : [];
    return rows
      .map((t) => {
        const source = sources.has(t.id);
        const allowed = canIncludeNotes(t.licenseKey);
        return { t, source, allowed, included: allowed && (chosen.get(t.id) ?? source) };
      })
      .sort((a, b) => Number(b.source) - Number(a.source));
  }
}
