import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import type { Attribution } from "@scripturetips/book";
import {
  and,
  annotation,
  annotationCollection,
  annotationCollectionItem,
  asc,
  eq,
  inArray,
  scriptureLink,
} from "@scripturetips/db";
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
  /** The user's collection it was copied from; none in releases made before it was kept. */
  readonly id?: string;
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

/** What a first release's content is gathered from: its compilation. */
export interface EditionSource {
  readonly compilationId: string;
  /** The compilation's. */
  readonly slug: string;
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
   * The edition's text as it is now, whole. Refuses what a license doesn't let be used or changed
   * at all.
   */
  async gather(owner: User, ed: EditionSource): Promise<EditionContent> {
    const whole = await this.compilations.snapshot(owner, ed.slug);
    const books = whole.books.filter((b) => b.chapters.length > 0);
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
    // The translator's notes of the translations it's from, where their licenses let them in.
    const noted = await this.translatorNotes.apply(
      ed.compilationId,
      books.flatMap((b) => b.chapters.flatMap((ch) => ch.verses)),
    );
    const chapterRuns = regroup(
      noted,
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
      attributions,
      sources: snapshot.sources.map(({ translation: t }) => ({
        catalogId: t.catalogId,
        abbreviation: t.abbreviation,
      })),
    };
  }

  /** The user's collection `id`, each item as it reads now; null if they have none such. */
  async collection(owner: User, id: string): Promise<ContentCollection | null> {
    const found = await this.db
      .select({
        id: annotationCollection.id,
        title: annotationCollection.title,
        description: annotationCollection.description,
      })
      .from(annotationCollection)
      .where(and(eq(annotationCollection.id, id), eq(annotationCollection.ownerId, owner.id)));
    return (await this.copies(found))[0] ?? null;
  }

  /** Copies of all the user's collections, by title, their items as they read now. */
  async ownCollections(owner: User): Promise<ContentCollection[]> {
    const found = await this.db
      .select({
        id: annotationCollection.id,
        title: annotationCollection.title,
        description: annotationCollection.description,
      })
      .from(annotationCollection)
      .where(eq(annotationCollection.ownerId, owner.id))
      .orderBy(asc(annotationCollection.title), asc(annotationCollection.id));
    return this.copies(found);
  }

  /** Copies of collections, their items as they read now, in the order given. */
  private async copies(
    chosen: readonly { id: string; title: string; description: string | null }[],
  ): Promise<ContentCollection[]> {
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
      id,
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
