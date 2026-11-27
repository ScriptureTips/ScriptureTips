import type { CanonId } from "@scripturetips/canon";
import { canCompile } from "@scripturetips/licenses";
import { english } from "@scripturetips/reference";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { type PassageResponse, passage, type Translation } from "../reader/api.ts";
import { type ChapterRef, neighbors } from "../reader/books.ts";
import { ChapterBar } from "../reader/ChapterBar.tsx";
import { Passage } from "../reader/Passage.tsx";
import { studyWords } from "../study/api.ts";
import type { NoteListLabels } from "../study/NoteGroups.tsx";
import { StudyLegend } from "../study/StudyLegend.tsx";
import { StudyLinkMarks } from "../study/StudyLinkMarks.tsx";
import { StudyMenu } from "../study/StudyMenu.tsx";
import { StudyNotesList } from "../study/StudyNotesList.tsx";
import { StudyOtherNotes } from "../study/StudyOtherNotes.tsx";
import { StudyPassagePopups } from "../study/StudyPassagePopups.tsx";
import { StudyProvider } from "../study/StudyProvider.tsx";
import { StudySelection } from "../study/StudySelection.tsx";
import { StudyUserNotes } from "../study/StudyUserNotes.tsx";
import type { StudyWords } from "../study/types.ts";
import { strongsIn } from "../study/units.ts";
import { type MenuPreferences, translationOptions } from "../translations/menu.ts";
import { type Compilation, compareView } from "./api.ts";
import { CompareChoice } from "./CompareChoice.tsx";
import { CompareGrid } from "./CompareGrid.tsx";
import { LinkPending } from "./LinkPending.tsx";
import { ReadChoice } from "./ReadChoice.tsx";
import { chapterReference } from "./reading.ts";

export type ReadingMode = "read" | "compare" | "edit";
export const READING_MODES: readonly ReadingMode[] = ["read", "compare", "edit"];

/**
 * The editor's address for a chapter in a mode; in read mode, `read` is the translation read
 * instead of the compilation (catalog ID).
 */
export const readingHref = (
  osis: string,
  chapter: number,
  mode: ReadingMode,
  read?: string | null,
  study?: boolean,
): string =>
  `?${new URLSearchParams({
    book: osis,
    chapter: String(chapter),
    mode,
    ...(mode === "read" && read ? { read } : {}),
    ...(study ? { study: "1" } : {}),
  })}`;

/** What study mode adds to the text it's given: the words, the selection tooltip, links and pop-ups. */
function StudyParts({
  words,
  slug,
  base,
  favorite,
  names,
  labels,
  notesList,
  children,
}: {
  /** The compare and edit views: their notes are listed under the table. */
  notesList?: boolean;
  words: StudyWords;
  /** The headings of the lists of notes. */
  labels: NoteListLabels;
  names: Record<string, string>;
  slug: string;
  base: string;
  favorite: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <StudyProvider words={words} names={names}>
      {children}
      {notesList ? <StudyNotesList labels={labels} /> : null}
      <StudySelection slug={slug} base={base} />
      <StudyLinkMarks slug={slug} />
      <StudyUserNotes labels={labels} base={base} />
      <StudyOtherNotes heading={labels.otherTranslators} />
      <StudyPassagePopups base={base} {...(favorite ? { favorite } : {})} />
    </StudyProvider>
  );
}

/**
 * The compilation editor's reading area: one chapter of the compilation, chosen from the book
 * tabs and the header bar (previous, next, and the chapter number's list), in one of three modes. *Read* shows the text as printed, in
 * columns; *Compare* lines it up verse by verse beside up to three translations; *Edit* does the
 * same and lets their verses be taken into the compilation (`CompareGrid`). With `textOnly` (an
 * edition's page) it only reads the compilation: the chapter bar and the text.
 */
export async function ReadingArea({
  c,
  osis,
  chapter,
  chapters,
  order,
  mode,
  canon,
  all = [],
  preferences = null,
  books,
  read,
  study = false,
  textOnly,
}: {
  c: Compilation;
  osis: string;
  chapter: number;
  /** The book's chapters, in the compilation's numbering. */
  chapters: number[];
  /** Every chapter in reading order, for previous and next. */
  order: ChapterRef[];
  mode: ReadingMode;
  canon: CanonId | null;
  /** Every translation, for the comparison columns and read mode's choice. */
  all?: Translation[];
  /** The viewer's favorite translations, for the order and "only favorites" in menus. */
  preferences?: MenuPreferences | null;
  /** The book tabs, opened from the book's name on a phone while comparing or editing. */
  books?: React.ReactNode;
  /** In read mode, the translation read instead of the compilation (catalog ID), if any. */
  read?: string | null;
  /** Study mode is on: words with Strong's numbers are drawn as pieces. */
  study?: boolean;
  /**
   * Only the chapter bar and the text, in read mode: no modes, study or choice of translation.
   * `href` is the page's address for a chapter; `load` gets its text, where it isn't the
   * compilation's as it is; `footer` goes under the text, when there is one.
   */
  textOnly?: {
    href: (osis: string, chapter: number) => string;
    load?: (ref: string) => Promise<PassageResponse>;
    footer?: React.ReactNode;
  };
}) {
  const picker = mode !== "read" && books;
  const favorite = preferences?.favoriteTranslations[0];
  const t = await getTranslations("reading");
  const noteLabels: NoteListLabels = {
    translators: t("studyNotes"),
    otherTranslators: t("studyOtherNotes"),
    yours: t("studyYours"),
    defaultCollection: t("studyDefaultCollection"),
    // The compilation's own text goes by its abbreviation.
    ownWording: c.abbreviation,
  };
  const bookName = english.name(osis, "full", "one");
  const ref = chapterReference(osis, chapter);
  const { previous, next } = neighbors(order, osis, chapter, chapter);

  // The comparison columns: those saved with the compilation, or until it has some, three.
  const others = all.filter((x) => x.id !== c.base.id);
  const columnIds = [...c.compareWith];
  for (const x of others) {
    if (columnIds.length >= 3 || c.compareWith.length > 0) break;
    if (!columnIds.includes(x.id)) columnIds.push(x.id);
  }

  // Any translation can be a column, the base too: the compilation's own text can differ from it.
  const options = translationOptions(all, preferences, columnIds);
  const byId = new Map(all.map((x) => [x.id, x]));
  let body: React.ReactNode;
  let footer: React.ReactNode = null;
  if (mode === "read") {
    const result = textOnly?.load ? await textOnly.load(ref) : await passage(read ?? c.id, ref);
    if (result.ok) footer = textOnly?.footer ?? null;
    // What each tagged word is, for study mode: one request for the whole chapter.
    const words =
      study && result.ok
        ? await studyWords([
            ...strongsIn(result.passages.flatMap((p) => p.verses.flatMap((v) => v.content))),
          ])
        : null;
    const text = result.ok ? (
      <div className="reading-columns">
        {result.passages.map((p, i) => (
          <Passage
            key={p.entered}
            passage={p}
            index={i}
            direction={result.translation.direction}
            canon={canon}
            sources={result.sources}
            showLabel={false}
            study={
              words ? { words, wordsIn: result.translation.id, inCompilation: !read } : undefined
            }
          />
        ))}
      </div>
    ) : null;
    body = !text ? (
      <p className="error">{t("unavailable")}</p>
    ) : words ? (
      <StudyParts
        words={words}
        names={Object.fromEntries(all.map((x) => [x.id, x.abbreviation]))}
        labels={noteLabels}
        slug={c.slug}
        base={c.base.id}
        favorite={favorite}
      >
        {text}
      </StudyParts>
    ) : (
      text
    );
  } else {
    const view = await compareView(c.slug, ref, columnIds);
    // What each tagged word is, for study mode: one request for the whole chapter.
    const words =
      study && view
        ? await studyWords([
            ...strongsIn(
              view.rows.flatMap((r) => [r.verse, ...r.compare.flat()].flatMap((v) => v.content)),
            ),
          ])
        : null;
    const grid = view ? (
      <CompareGrid
        key={`${osis}.${chapter}`}
        slug={c.slug}
        view={view}
        mode={mode}
        bookName={bookName}
        abbreviation={c.abbreviation}
        baseId={c.base.id}
        columnIds={view.columns.map((col) => col.id)}
        options={options}
        sourceNames={Object.fromEntries(all.map((x) => [x.id, x.abbreviation]))}
        chapterOsis={`${osis}.${chapter}`}
        sources={translationOptions(
          all.filter((x) => canCompile(x.license)),
          preferences,
        )}
      />
    ) : null;
    body = !grid ? (
      <p className="error">{t("unavailable")}</p>
    ) : words ? (
      <StudyParts
        words={words}
        names={Object.fromEntries(all.map((x) => [x.id, x.abbreviation]))}
        labels={noteLabels}
        notesList
        slug={c.slug}
        base={c.base.id}
        favorite={favorite}
      >
        {grid}
      </StudyParts>
    ) : (
      grid
    );
  }

  /** The mode buttons: in the head, or (on a phone, while study mode is on) in the choice's menu. */
  const modeButtons = (inMenu: boolean) => (
    <nav className={`reading-modes${inMenu ? " in-menu" : ""}`} aria-label={t("modes")}>
      {READING_MODES.map((m) => (
        <Link
          scroll={false}
          key={m}
          href={readingHref(osis, chapter, m, null, study)}
          aria-current={m === mode ? "page" : undefined}
        >
          {t(`mode.${m}`)}
          <LinkPending />
        </Link>
      ))}
    </nav>
  );

  return (
    <section
      className={textOnly ? "reading text-only" : "reading"}
      aria-labelledby="reading-title"
      data-study={study ? "" : undefined}
    >
      {/* The modes and the chapter bar stay at the top of the window while it scrolls. */}
      <div className="reading-head">
        {textOnly ? null : (
          <div className="reading-tools">
            {/* Holds the minimized study window's place at the far left of the head (StudyMenu). */}
            <span className="study-dock" aria-hidden="true" />
            {modeButtons(false)}
            <StudyMenu
              on={study}
              href={readingHref(osis, chapter, mode, read, !study)}
              label={t("studyToggle")}
              closeLabel={t("studyClose")}
              expandLabel={t("studyExpand")}
              names={Object.fromEntries(all.map((x) => [x.id, x.abbreviation]))}
              layerLabels={{
                types: t("studyTypes"),
                typesSwitch: t("studySwitch"),
                notes: t("studyNotes"),
                yours: t("studyYours"),
                noNotes: t("studyNoNotes"),
                defaultCollection: t("studyDefaultCollection"),
                ownWording: c.abbreviation,
              }}
              searchTranslations={
                mode === "read" ? [read ?? c.base.id] : [...new Set([c.base.id, ...columnIds])]
              }
            >
              {/* What the colors mean, beside the switch: grey until word types are shown. */}
              <StudyLegend />
            </StudyMenu>
            {mode === "read" ? null : (
              <CompareChoice
                slug={c.slug}
                chosen={columnIds}
                options={options}
                modes={study ? modeButtons(true) : undefined}
              />
            )}
          </div>
        )}
        <ChapterBar
          osis={osis}
          chapter={chapter}
          chapters={chapters}
          previous={previous}
          next={next}
          href={textOnly?.href ?? ((to, n) => readingHref(to, n, mode, read, study))}
          books={picker ? books : undefined}
        />
        {/* What's being read, under the chapter bar. */}
        {mode === "read" && !textOnly ? (
          <div className="reading-source">
            <ReadChoice
              modes={study ? modeButtons(true) : undefined}
              current={read ?? c.id}
              options={[
                {
                  id: c.id,
                  abbreviation: c.abbreviation,
                  name: c.title,
                  label: `${c.abbreviation}: ${c.title}`,
                  href: readingHref(osis, chapter, "read"),
                },
                ...translationOptions(all, preferences, read ? [read] : []).map((o) => ({
                  ...o,
                  abbreviation: byId.get(o.id)?.abbreviation ?? o.id,
                  name: byId.get(o.id)?.name ?? o.id,
                  href: readingHref(osis, chapter, "read", o.id),
                })),
              ]}
            />
          </div>
        ) : null}
      </div>
      {body}
      {footer}
    </section>
  );
}
