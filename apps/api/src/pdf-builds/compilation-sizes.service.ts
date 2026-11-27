import { Inject, Injectable } from "@nestjs/common";
import { CANONS, type CanonSection, isCanonId } from "@scripturetips/canon";
import { asc, compilation, eq, translation, verseText } from "@scripturetips/db";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database } from "../database.ts";
import { mayPrint } from "./editions.service.ts";

/** A section of a compilation as the *Choose compilation* page counts it. */
export interface SectionSize {
  readonly books: number;
  readonly chapters: number;
  readonly words: number;
}

/** One of the user's compilations, as *Choose compilation* shows it. */
export interface CompilationChoice {
  readonly slug: string;
  readonly title: string;
  readonly base: { readonly id: string; readonly abbreviation: string; readonly name: string };
  /** By section of the user's canon; null where it has none of the section's books. */
  readonly sections: Readonly<Record<CanonSection, SectionSize | null>>;
}

interface BookSize {
  readonly chapters: number;
  readonly words: number;
}

/** The words of a verse's content: its text runs, wherever they're nested. */
export function wordsOf(content: unknown): number {
  let text = "";
  const walk = (node: unknown) => {
    if (typeof node === "string") text += node;
    else if (Array.isArray(node)) for (const n of node) walk(n);
    else if (node && typeof node === "object" && "content" in node) walk(node.content);
  };
  walk(content);
  return text.split(/\s+/).filter((w) => /\p{L}|\p{N}/u.test(w)).length;
}

/**
 * The sizes of the user's compilations by section (book-designer.md §8, *Choose compilation*),
 * counted on each compilation's base translation, whose books and chapters it holds (rules
 * drawing on other translations change the wording, rarely the size). A reader with no canon
 * is counted with the Protestant one; a book outside the canon counts as *Additional writings*.
 */
@Injectable()
export class CompilationSizesService {
  /** Each translation's books, counted once (translations change only on import). */
  private readonly counted = new Map<string, Promise<Map<string, BookSize>>>();

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async list(owner: User): Promise<CompilationChoice[]> {
    mayPrint(owner);
    const rows = await this.db
      .select({
        slug: compilation.slug,
        title: compilation.title,
        baseId: translation.id,
        base: {
          id: translation.catalogId,
          abbreviation: translation.abbreviation,
          name: translation.name,
        },
      })
      .from(compilation)
      .innerJoin(translation, eq(translation.id, compilation.baseTranslationId))
      .where(eq(compilation.ownerId, owner.id))
      .orderBy(asc(compilation.createdAt), asc(compilation.id));
    const canon = CANONS[isCanonId(owner.canon) ? owner.canon : "protestant"];
    const sectionOf = (osis: string): CanonSection =>
      canon.books.find((b) => b.osis === osis)?.section ?? "additional";
    return Promise.all(
      rows.map(async (r) => {
        const sizes: Record<CanonSection, { books: number; chapters: number; words: number }> = {
          ot: { books: 0, chapters: 0, words: 0 },
          nt: { books: 0, chapters: 0, words: 0 },
          additional: { books: 0, chapters: 0, words: 0 },
        };
        for (const [osis, book] of await this.books(r.baseId)) {
          const s = sizes[sectionOf(osis)];
          s.books++;
          s.chapters += book.chapters;
          s.words += book.words;
        }
        const or = (s: SectionSize) => (s.books > 0 ? s : null);
        return {
          slug: r.slug,
          title: r.title,
          base: r.base,
          sections: { ot: or(sizes.ot), nt: or(sizes.nt), additional: or(sizes.additional) },
        };
      }),
    );
  }

  private books(translationId: string): Promise<Map<string, BookSize>> {
    let found = this.counted.get(translationId);
    if (!found) {
      found = this.count(translationId).catch((error: unknown) => {
        this.counted.delete(translationId);
        throw error;
      });
      this.counted.set(translationId, found);
    }
    return found;
  }

  private async count(translationId: string): Promise<Map<string, BookSize>> {
    const rows = await this.db
      .select({ book: verseText.book, chapter: verseText.chapter, content: verseText.content })
      .from(verseText)
      .where(eq(verseText.translationId, translationId));
    const books = new Map<string, { chapters: Set<number>; words: number }>();
    for (const r of rows) {
      let b = books.get(r.book);
      if (!b) {
        b = { chapters: new Set(), words: 0 };
        books.set(r.book, b);
      }
      if (r.chapter > 0) b.chapters.add(r.chapter);
      b.words += wordsOf(r.content);
    }
    return new Map(
      [...books].map(([osis, b]) => [osis, { chapters: b.chapters.size, words: b.words }]),
    );
  }
}
