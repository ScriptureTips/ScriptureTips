import { cache } from "react";
import {
  type EditionNote,
  editionCollections,
  editionNotes,
  myCollections,
} from "../compilations/api.ts";
import { editionPassage } from "../reader/api.ts";
import { canonicalSpans } from "./spans.ts";

/**
 * A chapter of an edition (book-designer.md §5), read once a request: the text, and the counts
 * beside it and the list under it both come from it. Server only.
 */

/** The chapter's text, with the edition's translator's notes. */
export const editionText = cache(editionPassage);

export interface EditionChapter {
  /** True when no collection is chosen for the edition. */
  noneChosen: boolean;
  /** The chosen collections with something on the chapter, by title, each with its notes. */
  groups: { id: string; title: string; notes: EditionNote[] }[];
  /** How many there are, an item in two collections counted once. */
  links: number;
  annotations: number;
  /** The translator's notes on the text; the compilation's own notes aren't a translator's. */
  translatorNotes: number;
}

/** What the edition prints on a chapter; null when it can't be had. */
export const editionChapter = cache(
  async (slug: string, id: string, ref: string): Promise<EditionChapter | null> => {
    const [text, all, chosen] = await Promise.all([
      editionText(slug, id, ref),
      myCollections(),
      editionCollections(slug, id),
    ]);
    if (!text.ok || !all || !chosen) return null;
    const verses = text.passages.flatMap((p) => p.verses);
    const asked =
      chosen.length > 0
        ? await Promise.all(
            canonicalSpans(verses.flatMap((v) => v.canonical)).map((span) =>
              editionNotes(slug, id, span),
            ),
          )
        : [];
    if (asked.includes(null)) return null;
    const notes = [
      ...new Map(
        asked.flatMap((found) => found ?? []).map((n) => [`${n.kind}:${n.id}`, n]),
      ).values(),
    ];
    const links = notes.filter((n) => n.kind === "link").length;
    return {
      noneChosen: chosen.length === 0,
      groups: all
        .filter((c) => chosen.includes(c.id))
        .map((c) => ({
          id: c.id,
          title: c.title,
          notes: notes.filter((n) => n.collections.includes(c.id)),
        }))
        .filter((c) => c.notes.length > 0),
      links,
      annotations: notes.length - links,
      translatorNotes: verses.flatMap((v) => v.notes).filter((n) => n.origin !== "own").length,
    };
  },
);
