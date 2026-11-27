import { getTranslations } from "next-intl/server";
import type { EditionNote } from "../compilations/api.ts";
import { editionChapter } from "./chapter.ts";

/**
 * The footer of an edition's text (book-designer.md §5): under each chosen collection's name,
 * the links and annotations it holds on the chapter shown (an item in two is in each). With
 * collections chosen and nothing of theirs on the chapter, there's no footer.
 */
export async function EditionNotes({
  slug,
  id,
  chapter,
}: {
  slug: string;
  id: string;
  /** The chapter's reference, in the compilation's numbering. */
  chapter: string;
}) {
  const t = await getTranslations("printing");
  const found = await editionChapter(slug, id, chapter);
  if (!found) return <p className="error">{t("notesUnavailable")}</p>;
  if (!found.noneChosen && found.groups.length === 0) return null;
  return (
    <div className="notes edition-notes">
      {found.noneChosen ? <p>{t("noneChosen")}</p> : null}
      {found.groups.map((g) => (
        <section
          key={g.id}
          className="note-collection"
          aria-labelledby={`edition-collection-${g.id}`}
        >
          <h3 id={`edition-collection-${g.id}`}>{g.title}</h3>
          <ol>
            {g.notes.map((n) => (
              <Note key={`${n.kind}:${n.id}`} note={n} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/** The verses in this chapter, then an annotation's text, or where a link leads and its note. */
function Note({ note }: { note: EditionNote }) {
  const there = note.end === "source" ? note.target : note.passage;
  const here = note.end === "source" ? note.passage : note.target;
  return (
    <li>
      <span className="note-verse">{here?.label}</span>{" "}
      {/* The words are the source's, so they're quoted only where those are. */}
      {note.quote && note.end === "source" ? `\u201c${note.quote}\u201d ` : null}
      {note.kind === "link" && there ? <>→ {there.label} </> : null}
      {note.text ? <span className="user-note-body">{note.text}</span> : null}
    </li>
  );
}
