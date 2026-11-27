import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import type { Attribution } from "@scripturetips/book";
import {
  annotation,
  annotationCollection,
  annotationCollectionItem,
  asc,
  type edition,
  editionCollection,
  eq,
  inArray,
  scriptureLink,
  translation,
} from "@scripturetips/db";
import { attributionFor, canCompile, canIncludeNotes, canModify } from "@scripturetips/licenses";
import type { User } from "../auth/session.ts";
import { CompilationsService } from "../compilations/compilations.service.ts";
import { DATABASE, type Database } from "../database.ts";
import { checkSnapshot, type Problem } from "../publications/checks.ts";
import { EditionTranslatorNotesService } from "./edition-translator-notes.service.ts";
import { type NoteVerse, regroup } from "./translator-notes.ts";

/** A verse as an edition prints it, with its canonical verses and the notes the edition has. */
export type ContentVerse = NoteVerse & {
  readonly edit?: "correction" | "adaptation";
};

/** What a note says of where it's from: another translation, or the user (`origin` "own"). */
interface NoteFrom {
  readonly from?: string;
  readonly origin?: string;
}

export interface ContentChapter {
  readonly chapter: number;
  readonly verses: ContentVerse[];
}

export interface ContentBook {
  /** OSIS ID. */
  readonly osis: string;
  readonly chapters: ContentChapter[];
}

/** What an edition prints: everything but how it's printed. */
export interface EditionContent {
  readonly title: string;
  /** The compilation's. */
  readonly abbreviation: string;
  readonly books: ContentBook[];
  readonly attributions: Attribution[];
  /** Every translation the text or a note comes from, by catalog ID, for the license checks. */
  readonly sources: { readonly catalogId: string; readonly abbreviation: string }[];
}

/** A collection an edition prints, with its links and annotations as they read. */
export interface ContentCollection {
  readonly title: string;
  readonly description: string | null;
  readonly links: {
    readonly id: string;
    readonly source: { readonly start: string; readonly end: string };
    readonly target: { readonly start: string; readonly end: string };
    readonly quote: string | null;
    readonly anchor: unknown;
    readonly relationshipType: string | null;
    readonly note: string | null;
  }[];
  readonly annotations: {
    readonly id: string;
    readonly source: { readonly start: string; readonly end: string };
    readonly quote: string | null;
    readonly anchor: unknown;
    readonly body: string;
  }[];
}

/** Some of the chapters. */
export interface Chosen {
  readonly books: ReadonlySet<string>;
  has(book: string, chapter: number): boolean;
}

/** Problems that stop even a private PDF: the text may not be used, or not changed, at all. */
const BLOCKING: ReadonlySet<Problem["code"]> = new Set([
  "unknown-license",
  "modification-not-allowed",
]);

/**
 * An edition's content (book-designer.md §8): the compilation's text with the edition's
 * translator's notes and credits, and the collections it prints. A release keeps a copy of it.
 */
@Injectable()
export class EditionContentService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CompilationsService) private readonly compilations: CompilationsService,
    @Inject(EditionTranslatorNotesService)
    private readonly translatorNotes: EditionTranslatorNotesService,
  ) {}

  /**
   * The edition's text as it is now, whole or only the chosen chapters. Refuses what a license
   * doesn't let be used or changed at all.
   */
  async gather(
    owner: User,
    slug: string,
    ed: typeof edition.$inferSelect,
    chosen?: Chosen,
  ): Promise<EditionContent> {
    const whole = await this.compilations.snapshot(owner, slug, chosen?.books);
    // Only the chosen chapters, and only the sources they draw on, are checked and credited.
    const books = whole.books
      .map((b) => ({
        ...b,
        chapters: b.chapters.filter((ch) => !chosen || chosen.has(b.osis, ch.chapter)),
      }))
      .filter((b) => b.chapters.length > 0);
    const used = new Set(
      books.flatMap((b) => b.chapters.flatMap((ch) => ch.verses.map((v) => v.source))),
    );
    const snapshot = {
      ...whole,
      books,
      sources: whole.sources.filter((s) => used.has(s.translation.catalogId)),
    };
    const { problems, attributions } = checkSnapshot(snapshot, []);
    refuse(problems.filter((p) => BLOCKING.has(p.code)));
    // The translator's notes the edition has: what its license lets in, and its owner chose.
    const noted = await this.translatorNotes.apply(
      ed.compilationId,
      ed.id,
      books.flatMap((b) => b.chapters.flatMap((ch) => ch.verses)),
    );
    const chapterRuns = regroup(
      noted.verses,
      books.flatMap((b) => b.chapters.map((ch) => ch.verses)),
    );
    return {
      title: snapshot.compilation.title,
      abbreviation: snapshot.compilation.abbreviation,
      books: books.map((b) => ({
        osis: b.osis,
        chapters: b.chapters.map((ch) => ({
          chapter: ch.chapter,
          verses: chapterRuns.shift() ?? [],
        })),
      })),
      // A translation that supplies only notes is credited too.
      attributions: [
        ...attributions,
        ...noted.noteOnly.flatMap((t) => {
          const a = attributionFor(t.licenseKey);
          return a
            ? [
                {
                  source: t.catalogId,
                  abbreviation: t.abbreviation,
                  designation: a.designation,
                  statement: a.statement,
                  links: a.links,
                },
              ]
            : [];
        }),
      ],
      sources: [...snapshot.sources.map((s) => s.translation), ...noted.noteOnly].map((t) => ({
        catalogId: t.catalogId,
        abbreviation: t.abbreviation,
      })),
    };
  }

  /**
   * The chosen chapters of content kept earlier, credited for what they hold, after checking that
   * each translation's license, as recorded now, still lets its text and notes be used.
   */
  async checked(content: EditionContent, chosen?: Chosen): Promise<EditionContent> {
    const books = content.books
      .map((b) => ({
        ...b,
        chapters: b.chapters.filter((ch) => !chosen || chosen.has(b.osis, ch.chapter)),
      }))
      .filter((b) => b.chapters.length > 0);
    const verses = books.flatMap((b) => b.chapters.flatMap((ch) => ch.verses));
    const ids = content.sources.map((s) => s.catalogId);
    const licenses = new Map(
      ids.length === 0
        ? []
        : (
            await this.db
              .select({ id: translation.catalogId, key: translation.licenseKey })
              .from(translation)
              .where(inArray(translation.catalogId, ids))
          ).map((t) => [t.id, t.key]),
    );
    const used = new Set<string>();
    const problems: Problem[] = [];
    for (const { catalogId, abbreviation: source } of content.sources) {
      const key = licenses.get(catalogId) ?? "";
      const text = verses.filter((v) => v.source === catalogId);
      // Its notes: those on its own text, and those it adds to other verses.
      const notes = verses.some((v) =>
        (v.notes as readonly NoteFrom[]).some((n) =>
          n.from ? n.from === source : v.source === catalogId && n.origin !== "own",
        ),
      );
      if (text.length === 0 && !notes) continue;
      used.add(catalogId);
      if (text.length > 0 && !canCompile(key)) problems.push({ code: "unknown-license", source });
      const changed = text.filter((v) => v.edit).length;
      if (changed > 0 && !canModify(key))
        problems.push({ code: "modification-not-allowed", source, verses: changed });
      if (notes && !canIncludeNotes(key))
        problems.push({ code: "notes-excluded", source, verses: text.length });
    }
    refuse(problems);
    return {
      ...content,
      books,
      attributions: content.attributions.filter((a) => used.has(a.source)),
    };
  }

  /** The collections the edition prints, by title, each item as it reads now. */
  async collections(editionId: string): Promise<ContentCollection[]> {
    const chosen = await this.db
      .select({
        id: annotationCollection.id,
        title: annotationCollection.title,
        description: annotationCollection.description,
      })
      .from(editionCollection)
      .innerJoin(annotationCollection, eq(annotationCollection.id, editionCollection.collectionId))
      .where(eq(editionCollection.editionId, editionId))
      .orderBy(asc(annotationCollection.title));
    if (chosen.length === 0) return [];
    const ids = chosen.map((c) => c.id);
    const links = await this.db
      .select({ collection: annotationCollectionItem.collectionId, item: scriptureLink })
      .from(annotationCollectionItem)
      .innerJoin(scriptureLink, eq(scriptureLink.id, annotationCollectionItem.linkId))
      .where(inArray(annotationCollectionItem.collectionId, ids))
      .orderBy(asc(annotationCollectionItem.createdAt), asc(annotationCollectionItem.id));
    const notes = await this.db
      .select({ collection: annotationCollectionItem.collectionId, item: annotation })
      .from(annotationCollectionItem)
      .innerJoin(annotation, eq(annotation.id, annotationCollectionItem.annotationId))
      .where(inArray(annotationCollectionItem.collectionId, ids))
      .orderBy(asc(annotationCollectionItem.createdAt), asc(annotationCollectionItem.id));
    return chosen.map(({ id, title, description }) => ({
      title,
      description,
      links: links
        .filter((l) => l.collection === id)
        .map(({ item }) => ({
          id: item.id,
          source: { start: item.sourceStart, end: item.sourceEnd },
          target: { start: item.targetStart, end: item.targetEnd },
          quote: item.quote,
          anchor: item.anchor,
          relationshipType: item.relationshipType,
          note: item.note,
        })),
      annotations: notes
        .filter((n) => n.collection === id)
        .map(({ item }) => ({
          id: item.id,
          source: { start: item.sourceStart, end: item.sourceEnd },
          quote: item.quote,
          anchor: item.anchor,
          body: item.body,
        })),
    }));
  }
}

function refuse(problems: Problem[]): void {
  if (problems.length > 0) throw new BadRequestException({ code: "build-not-allowed", problems });
}
