"use client";

import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { parseOsisRef } from "@scripturetips/passage";
import { formatPassage } from "@scripturetips/reference";
import { useTranslations } from "next-intl";
import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { Collapse } from "../ui/Collapse.tsx";
import type { ContentChoice, ImportChoices, PageNotes, ReleaseContentView } from "./api.ts";
import {
  annotationWords,
  type BookChoice,
  bookOrder,
  includedBooks,
  leftOut,
  noteWords,
  OPEN_SECTIONS,
  openSectionsKey,
  pageWords,
  readOpenSections,
  sortedInto,
  tickOf,
} from "./buildEditor.ts";

/** The *Content* tool's own tools. */
export type ContentPanel = "books" | "annotations" | "notes" | "page";

/**
 * The pages the preview shows, for *Notes on this page*: its book and the chapters on them, or
 * why there are none (`waiting`: no preview yet; `old`: made before previews kept them).
 */
export type ShownPages =
  | { readonly state: "ready"; readonly book: string; readonly from: number; readonly to: number }
  | { readonly state: "waiting" | "old" | "none" };

/** What an import adds, to leave out of the settings shown (`withLeftOut`). */
export type Imported = Pick<ContentChoice, "notes" | "annotations">;

const label = (start: string, end: string) => {
  try {
    return formatPassage(
      { start: parseOsisRef(start), end: parseOsisRef(end) },
      { style: "short" },
    );
  } catch {
    return start;
  }
};

/**
 * The build editor's *Content* tool (book-designer.md §8): what of the release is printed, ticked
 * under each heading (the Old Testament, the New Testament and the Additional writings; each
 * collection; each translation's notes), each heading ticking or unticking all of its own. Books
 * are sorted within their section by a handle, into the order they're printed. The ticks and the
 * order are settings: they show after *Regenerate preview*. A draft can import a collection, or
 * another translation's notes.
 */
export function ContentTool({
  panel,
  api,
  sections,
  view,
  value,
  onChange,
  onImported,
  disabled,
  draft,
  pages = { state: "waiting" },
  pageNotes = { notes: null, error: null },
  handle,
}: {
  panel: ContentPanel;
  /** The release's API path. */
  api: string;
  sections: BookChoice[];
  view: ReleaseContentView | null;
  value: ContentChoice;
  onChange: (next: ContentChoice) => void;
  /**
   * After an import: the release's content now, what the import added, and what of it was ticked
   * to import it (printed; the rest is left out).
   */
  onImported: (view: ReleaseContentView, added: Imported, ticked?: Imported) => void;
  disabled: boolean;
  /** Its content can be imported into. */
  draft: boolean;
  /** What the preview shows, for *Notes on this page*. */
  pages?: ShownPages;
  /** The translator's notes on those pages. */
  pageNotes?: LoadedPageNotes;
  /** The user's handle, for what's remembered on this device. */
  handle: string;
}) {
  const t = useTranslations("printing");
  const [openSections, setOpenSections] = useOpenSections(handle);
  const text = useErrorText();
  const choices = useImportChoices(
    api,
    draft && (panel === "notes" || panel === "annotations"),
    view,
  );
  const adding = useAdding(api);
  const names = new Map(sections.flatMap((s) => s.books.map((b) => [b.osis, b.name] as const)));
  const bookName = (osis: string) => names.get(osis) ?? osis;
  if (!view) return <p className="muted">{t("loadingContent")}</p>;
  if (panel === "page")
    return (
      <OnThesePages
        pageNotes={pageNotes}
        view={view}
        pages={pages}
        value={value}
        onChange={onChange}
        disabled={disabled}
        bookName={bookName}
      />
    );
  if (panel === "books") {
    const held = view.books.map((b) => b.osis);
    // Each section's books in the order they're printed.
    const order = bookOrder(value, held);
    return (
      <div className="content-tool">
        {/* In the accordion's heading; here for the phone's modal. */}
        <p className="content-size content-words">
          {t("content.booksCount", includedBooks(view.books, value.books))},{" "}
          {t("content.annotationsSize", includedBooks(view.books, value.books))}
        </p>
        {sections
          .map((s) => {
            const own = new Set(s.books.map((b) => b.osis));
            return { ...s, ids: order.filter((osis) => own.has(osis)) };
          })
          .filter((s) => s.ids.length > 0)
          .map((s) => (
            <Group
              key={s.id}
              name={s.label}
              ids={s.ids}
              out={value.books}
              disabled={disabled}
              onTick={(ids, out) => onChange({ ...value, books: leftOut(value.books, ids, out) })}
              item={(osis) => bookName(osis)}
              toc
              open={openSections[s.id] === true}
              onOpen={(open) => setOpenSections(s.id, open)}
              sort={{
                label: bookName,
                onSort: (sorted) => onChange(sortedInto(value, held, s.ids, sorted)),
              }}
            />
          ))}
      </div>
    );
  }
  // A collection or a translation's notes not in the release yet is listed with those that are,
  // unticked: ticking it, or any of its items, imports it (the owner's design, 2026-12-08).
  const offered = (
    kind: "collections" | "notes",
    id: string,
    ticked?: (view: ReleaseContentView) => Imported,
  ) =>
    void adding.add(kind, id).then((next) => {
      if (!next) return;
      const fresh =
        kind === "notes"
          ? next.notes.find((n) => n.id === id && !view.notes.some((m) => m.id === id))
          : next.collections.find((c) => c.key === id);
      const added: Imported = !fresh
        ? {}
        : "books" in fresh
          ? { notes: { [fresh.id]: fresh.books } }
          : fresh.items.length > 0
            ? { annotations: { [fresh.key]: fresh.items.map((i) => i.id) } }
            : {};
      onImported(next, added, ticked?.(next));
    });
  const busy = adding.busy !== null;
  const status = (
    <>
      {busy ? (
        <p role="status" className="muted">
          {t("content.importing")}
        </p>
      ) : null}
      {adding.error ? (
        <p role="alert" className="error">
          {text(adding.error)}
        </p>
      ) : null}
    </>
  );
  if (panel === "notes") {
    const name = (n: { id: string; abbreviation: string; name: string }) =>
      n.id === "own" ? t("content.own") : `${n.abbreviation} · ${n.name}`;
    // The compilation's own first, then by abbreviation, whether in the release or not, so a row
    // stays where it is when it's ticked in.
    const rows = [
      ...view.notes.map((n) => ({ ...n, held: true as const })),
      ...(draft ? (choices?.translations ?? []) : [])
        .filter((c) => !view.notes.some((n) => n.id === c.id))
        .map((c) => ({ ...c, held: false as const })),
    ].sort(
      (a, b) =>
        Number(b.id === "own") - Number(a.id === "own") ||
        a.abbreviation.localeCompare(b.abbreviation),
    );
    // Translations whose notes it has on their own text, offered on the other translations' too.
    const more = draft
      ? (choices?.translations ?? []).filter((c) => view.notes.some((n) => n.id === c.id))
      : [];
    return (
      <div className="content-tool">
        <p className="content-size content-words">
          {t("content.annotationsSize", { words: noteWords(view.notes, value.notes) })}
        </p>
        {status}
        {rows.length === 0 ? <p className="muted">{t("content.noNotes")}</p> : null}
        {rows.map((n) =>
          n.held ? (
            <Group
              key={n.id}
              name={name(n)}
              ids={n.books}
              out={value.notes?.[n.id]}
              disabled={disabled || busy}
              onTick={(ids, out) =>
                onChange({
                  ...value,
                  notes: { ...value.notes, [n.id]: leftOut(value.notes?.[n.id], ids, out) },
                })
              }
              item={(osis) => bookName(osis)}
              toc
            />
          ) : (
            <div key={n.id} className="content-group content-offer">
              <div className="content-group-head">
                <Tick
                  checked={false}
                  disabled={disabled || busy || !n.allowed}
                  onChange={(on) => {
                    if (on)
                      offered("notes", n.id, (next) => ({
                        notes: { [n.id]: next.notes.find((m) => m.id === n.id)?.books ?? [] },
                      }));
                  }}
                >
                  <span className="content-item">
                    <OneLine
                      text={n.allowed ? name(n) : t("content.notAllowed", { name: name(n) })}
                    />
                  </span>
                  {adding.busy === n.id ? <span className="spinner" aria-hidden="true" /> : null}
                </Tick>
              </div>
            </div>
          ),
        )}
        {more.map((c) => (
          <div key={`more-${c.id}`} className="content-group content-offer">
            <div className="content-group-head">
              <Tick
                checked={false}
                disabled={disabled || busy || !c.allowed}
                onChange={(on) => {
                  if (on) offered("notes", c.id);
                }}
              >
                <span className="content-item">
                  <OneLine text={t("content.notesElsewhere", { name: name(c) })} />
                </span>
                {adding.busy === c.id ? <span className="spinner" aria-hidden="true" /> : null}
              </Tick>
            </div>
          </div>
        ))}
      </div>
    );
  }
  const itemOf = (items: ReleaseContentView["collections"][number]["items"]) => {
    const byId = new Map(items.map((i) => [i.id, i]));
    return (id: string) => {
      const i = byId.get(id);
      if (!i) return id;
      const text =
        i.kind === "link" && i.target
          ? (i.text ?? t("content.link", { target: label(i.target.start, i.target.end) }))
          : i.text;
      return (
        <>
          <strong>{label(i.source.start, i.source.end)}</strong> {text}
        </>
      );
    };
  };
  // The user's collections not in the release yet, listed by title with those that are.
  const collections = [
    ...view.collections.map((c) => ({ ...c, held: true as const })),
    ...(draft ? (choices?.collections ?? []) : [])
      .filter((c) => !view.collections.some((d) => d.key === c.id))
      .map((c) => ({ key: c.id, title: c.title, items: c.items, held: false as const })),
  ].sort((a, b) => a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
  return (
    <div className="content-tool">
      <p className="content-size content-words">
        {t("content.annotationsSize", {
          words: annotationWords(view.collections, value.annotations),
        })}
      </p>
      {status}
      {collections.length === 0 ? <p className="muted">{t("content.noAnnotations")}</p> : null}
      {collections.map((c) => (
        <Group
          key={c.key}
          name={c.title}
          importing={adding.busy === c.key}
          ids={c.items.map((i) => i.id)}
          out={c.held ? value.annotations?.[c.key] : c.items.map((i) => i.id)}
          disabled={disabled || busy || (!c.held && c.items.length === 0)}
          onTick={(ids, out) => {
            if (c.held)
              return onChange({
                ...value,
                annotations: {
                  ...value.annotations,
                  [c.key]: leftOut(value.annotations?.[c.key], ids, out),
                },
              });
            // Not in the release yet: ticking imports it, with what was ticked printed. Its items
            // are as the release now has them, which may have changed since they were listed.
            if (!out)
              offered("collections", c.key, (next) => {
                const now = next.collections.find((d) => d.key === c.key)?.items ?? [];
                return {
                  annotations: { [c.key]: now.filter((i) => ids.includes(i.id)).map((i) => i.id) },
                };
              });
          }}
          item={itemOf(c.items)}
        />
      ))}
    </div>
  );
}

/** The translator's notes on the chapters shown, as far as they've been read. */
export interface LoadedPageNotes {
  readonly notes: PageNotes | null;
  readonly error: string | null;
}

/** Reads the notes on the chapters the preview's pages show, again when they show others. */
export function usePageNotes(api: string, pages: ShownPages): LoadedPageNotes {
  const [notes, setNotes] = useState<PageNotes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const url =
    pages.state === "ready"
      ? `${api}/content/notes/${pages.book}?from=${pages.from}&to=${pages.to}`
      : null;
  useEffect(() => {
    if (!url) return;
    let live = true;
    setError(null);
    fetch(url)
      .then(async (res) => {
        if (!res.ok) throw new Error(await errorCode(res));
        return (await res.json()) as PageNotes;
      })
      .then((n) => {
        if (live) setNotes(n);
      })
      .catch((e: Error) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [url]);
  return { notes, error };
}

/** The release's collections as far as their items are on the chapters shown. */
function pageCollections(
  view: ReleaseContentView,
  { book, from, to }: { book: string; from: number; to: number },
) {
  const on = (osis: string) => {
    const v = chapterVerse(osis);
    return v !== null && v.book === book && v.chapter >= from && v.chapter <= to;
  };
  return view.collections
    .map((c) => ({ ...c, items: c.items.filter((i) => on(i.source.start)) }))
    .filter((c) => c.items.length > 0);
}

/** What *Notes on this page* prints, for its heading; null with no pages shown. */
export function shownPageSize(
  view: ReleaseContentView,
  pages: ShownPages,
  { notes }: LoadedPageNotes,
  value: ContentChoice,
): { book: string; chapters: string; words: number; any: boolean } | null {
  if (pages.state !== "ready") return null;
  const { book, from, to } = pages;
  return {
    book,
    chapters: from === to ? String(from) : `${from}–${to}`,
    words: pageWords(pageCollections(view, pages), notes?.sources ?? [], value, book),
    // Notes or annotations on them at all, ticked or not.
    any: pageCollections(view, pages).length > 0 || (notes?.sources.length ?? 0) > 0,
  };
}

/** A verse "Gen.3.16" as its chapter and verse; null if it can't be read. */
const chapterVerse = (osis: string) => {
  const m = /^[^.]+\.(\d+)\.(\d+)/.exec(osis);
  return m ? { book: osis.split(".")[0] ?? "", chapter: Number(m[1]) } : null;
};

/**
 * *Notes on this page* (the *Content* tool): the translator's notes, by translation, and the
 * annotations and links, by collection, on the chapters the preview's pages show, each ticked to
 * print it. Read again as the preview turns its pages. A note is left out one by one
 * (`ContentChoice.entries`); an item in several collections, from all of them, since it prints
 * once. A translation's notes left out for the whole book can't be ticked here.
 */
function OnThesePages({
  pageNotes,
  view,
  pages,
  value,
  onChange,
  disabled,
  bookName,
}: {
  pageNotes: LoadedPageNotes;
  view: ReleaseContentView;
  pages: ShownPages;
  value: ContentChoice;
  onChange: (next: ContentChoice) => void;
  disabled: boolean;
  bookName: (osis: string) => string;
}) {
  const t = useTranslations("printing");
  const errorText = useErrorText();
  const { notes, error } = pageNotes;
  if (pages.state !== "ready")
    return (
      <div className="content-tool">
        <p className="muted">
          {t(pages.state === "old" ? "content.pageOld" : "content.pageWaiting")}
        </p>
      </div>
    );
  const { book, from, to } = pages;
  const collections = pageCollections(view, pages);
  const entries = value.entries?.[book];
  const sources = notes?.sources ?? [];
  return (
    <div className="content-tool">
      <p className="content-size content-words">
        {t("content.pageSize", {
          book: bookName(book),
          chapters: from === to ? String(from) : `${from}–${to}`,
          words: pageWords(collections, sources, value, book),
        })}
      </p>
      {error ? (
        <p role="alert" className="error">
          {errorText(error)}
        </p>
      ) : null}
      {notes && sources.length === 0 && collections.length === 0 ? (
        <p className="muted">{t("content.pageNone")}</p>
      ) : null}
      {collections.map((c) => {
        const items = new Map(c.items.map((i) => [i.id, i]));
        return (
          <Group
            key={c.key}
            name={c.title}
            ids={c.items.map((i) => i.id)}
            out={value.annotations?.[c.key]}
            disabled={disabled}
            open
            headTick={false}
            toc
            onTick={(ids, out) => {
              // Every collection holding them: an item prints once, from any that has it ticked.
              const annotations = { ...value.annotations };
              for (const d of view.collections) {
                const mine = ids.filter((id) => d.items.some((i) => i.id === id));
                if (mine.length > 0) annotations[d.key] = leftOut(annotations[d.key], mine, out);
              }
              onChange({ ...value, annotations });
            }}
            item={(id) => {
              const i = items.get(id);
              if (!i) return id;
              const text =
                i.kind === "link" && i.target
                  ? (i.text ?? t("content.link", { target: label(i.target.start, i.target.end) }))
                  : i.text;
              return (
                <>
                  <strong>{label(i.source.start, i.source.end)}</strong> {text}
                </>
              );
            }}
          />
        );
      })}
      {sources.map((s) => {
        const name = s.id === "own" ? t("content.own") : `${s.abbreviation} · ${s.name}`;
        const byEntry = new Map(s.notes.map((n) => [n.entry, n]));
        // Left out for the whole book (*Translator's notes*): nothing to tick here.
        const bookOut = value.notes?.[s.id]?.includes(book) ?? false;
        return (
          <Group
            key={s.id}
            name={bookOut ? t("content.bookLeftOut", { name }) : name}
            ids={s.notes.map((n) => n.entry)}
            out={bookOut ? s.notes.map((n) => n.entry) : entries}
            disabled={disabled || bookOut}
            open
            headTick={false}
            toc
            onTick={(ids, out) =>
              onChange({
                ...value,
                entries: { ...value.entries, [book]: leftOut(entries, ids, out) },
              })
            }
            item={(entry) => {
              const n = byEntry.get(entry);
              return n ? (
                <>
                  <strong>{n.ref}</strong> {n.text}
                </>
              ) : (
                entry
              );
            }}
          />
        );
      })}
    </div>
  );
}

/**
 * A heading with its items, folded until opened: a tick for all of them beside its name, and one
 * for each (books as a table of contents: the name, a dotted leader, and the tick at the right),
 * and (`sort`) a handle at the left to sort them by.
 */
function Group({
  name,
  ids,
  out,
  disabled,
  onTick,
  item,
  toc = false,
  sort,
  open: opened = false,
  onOpen,
  headTick = true,
  importing = false,
}: {
  name: string;
  ids: readonly string[];
  out: readonly string[] | undefined;
  disabled: boolean;
  /** `ids` left out (`out`) or put back. */
  onTick: (ids: readonly string[], out: boolean) => void;
  item: (id: string) => ReactNode;
  /** Its items are books, laid out as a table of contents. */
  toc?: boolean;
  /** Its items are sorted by a handle: each one's name, for the handle's, and the new order. */
  sort?: { label: (id: string) => string; onSort: (ids: string[]) => void };
  /** Open to begin with; or open, when `onOpen` is given (its parent holds it). */
  open?: boolean;
  onOpen?: (open: boolean) => void;
  /** A tick beside its name for all its items (*Notes on this page* has none: they're ticked in
   * *Annotations* and *Translator's notes*). */
  headTick?: boolean;
  /** It's being imported: a spinner beside its name. */
  importing?: boolean;
}) {
  const t = useTranslations("printing");
  const [own, setOwn] = useState(opened);
  const open = onOpen ? opened : own;
  const setOpen = (next: boolean) => (onOpen ? onOpen(next) : setOwn(next));
  const state = tickOf(ids, out);
  const row = (id: string) => (
    <Tick
      checked={!out?.includes(id)}
      disabled={disabled}
      onChange={(on) => onTick([id], !on)}
      toc={toc}
    >
      <span className="content-item">{item(id)}</span>
    </Tick>
  );
  return (
    <div className="content-group">
      <div className="content-group-head">
        {headTick ? (
          <Tick
            checked={state !== "none"}
            mixed={state === "some"}
            label={t("content.all", { name })}
            disabled={disabled || ids.length === 0}
            onChange={(on) => onTick(ids, !on)}
          />
        ) : null}
        <button
          type="button"
          className="content-group-name"
          aria-expanded={open}
          aria-label={t("content.open", { name })}
          onClick={() => setOpen(!open)}
        >
          <OneLine text={name} />
          <span className="content-group-count">
            {t("content.items", {
              count: ids.length - ids.filter((id) => out?.includes(id)).length,
            })}
            {" / "}
            {ids.length}
          </span>
          <span className="content-group-fold" aria-hidden="true">
            {open ? "▾" : "▸"}
          </span>
        </button>
        {importing ? <span className="spinner" aria-hidden="true" /> : null}
      </div>
      <Collapse open={open}>
        {sort ? (
          <SortableItems ids={ids} disabled={disabled} label={sort.label} onSort={sort.onSort}>
            {row}
          </SortableItems>
        ) : (
          <ul className="content-items">
            {ids.map((id) => (
              <li key={id}>{row(id)}</li>
            ))}
          </ul>
        )}
      </Collapse>
    </div>
  );
}

/**
 * Items sorted by a handle at the left of each (as the account's favorite translations are):
 * dragged with a mouse or a finger, or with the keyboard (Space picks it up, the arrows move it,
 * Space drops it).
 */
function SortableItems({
  ids,
  disabled,
  label,
  onSort,
  children,
}: {
  ids: readonly string[];
  disabled: boolean;
  label: (id: string) => string;
  onSort: (ids: string[]) => void;
  children: (id: string) => ReactNode;
}) {
  const t = useTranslations("printing");
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const end = (e: DragEndEvent) => {
    const from = ids.indexOf(String(e.active.id));
    const to = e.over ? ids.indexOf(String(e.over.id)) : -1;
    if (from >= 0 && to >= 0 && from !== to) onSort(arrayMove([...ids], from, to));
  };
  // Said to screen readers by the items' names, not their IDs.
  const name = (id: string | number) => label(String(id));
  const announcements: Announcements = {
    onDragStart: ({ active }) => t("content.sortPicked", { name: name(active.id) }),
    onDragOver: ({ active, over }) =>
      over ? t("content.sortOver", { name: name(active.id), over: name(over.id) }) : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? t("content.sortDropped", { name: name(active.id), over: name(over.id) })
        : t("content.sortCancelled", { name: name(active.id) }),
    onDragCancel: ({ active }) => t("content.sortCancelled", { name: name(active.id) }),
  };
  return (
    <DndContext
      id={useId()}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={end}
      accessibility={{ announcements }}
    >
      <SortableContext items={[...ids]} strategy={verticalListSortingStrategy}>
        <ul className="content-items sortable">
          {ids.map((id) => (
            <SortableRow key={id} id={id} label={label(id)} disabled={disabled}>
              {children(id)}
            </SortableRow>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function SortableRow({
  id,
  label,
  disabled,
  children,
}: {
  id: string;
  label: string;
  disabled: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("printing");
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled });
  return (
    <li
      ref={setNodeRef}
      className={`content-row${isDragging ? " dragging" : ""}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="content-handle"
        aria-label={t("content.move", { name: label })}
        disabled={disabled}
        {...attributes}
        {...listeners}
      >
        <span aria-hidden="true">⠿</span>
      </button>
      {children}
    </li>
  );
}

/**
 * A round check, ticked, unticked or (`mixed`) some of a heading's items ticked: before its text,
 * or (`toc`) after it, at the right, a dotted leader between them.
 */
/** How long a finger holds a cut-off name before it scrolls. */
const HOLD_MS = 400;

/**
 * A name kept to one line, cut off with "…"; under the mouse, or a finger held on it, it scrolls
 * across so all of it can be read (the owner, 2026-12-11). Letting go of a held finger doesn't
 * press what it's on.
 */
function OneLine({ text }: { text: string }) {
  const box = useRef<HTMLSpanElement>(null);
  // How far it's cut off, while it scrolls; 0 at rest.
  const [by, setBy] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const scroll = () => {
    const inner = box.current?.firstElementChild;
    if (inner) setBy(Math.max(0, inner.scrollWidth - inner.clientWidth));
  };
  const rest = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setBy(0);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only shows the rest of the name, which is already read in full
    // biome-ignore lint/a11y/useKeyWithClickEvents: the click only swallows the end of a held finger
    <span
      ref={box}
      className="one-line"
      data-scrolling={by > 0 ? "" : undefined}
      style={{ "--by": `${by}px`, "--time": `${2 + by / 40}s` } as CSSProperties}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") scroll();
      }}
      onPointerDown={(e) => {
        held.current = false;
        if (e.pointerType === "mouse") return;
        timer.current = setTimeout(() => {
          held.current = true;
          scroll();
        }, HOLD_MS);
      }}
      onPointerUp={(e) => {
        if (e.pointerType !== "mouse") rest();
      }}
      onPointerCancel={rest}
      onPointerLeave={rest}
      onContextMenu={(e) => {
        if (held.current) e.preventDefault();
      }}
      onClick={(e) => {
        if (!held.current) return;
        held.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <span>{text}</span>
    </span>
  );
}

function Tick({
  checked,
  mixed = false,
  label,
  disabled,
  onChange,
  toc = false,
  children,
}: {
  checked: boolean;
  mixed?: boolean;
  /** Its name, when it has no text of its own (`children`). */
  label?: string;
  disabled: boolean;
  onChange: (on: boolean) => void;
  toc?: boolean;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <label className={toc ? "content-tick content-toc" : "content-tick"}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked && !mixed}
        aria-label={children ? undefined : label}
        disabled={disabled}
        onChange={(e) => onChange(mixed ? true : e.currentTarget.checked)}
      />
      <span className="content-tick-icon" aria-hidden="true">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
        >
          {mixed ? <path d="M6 12h12" /> : <path d="M5 12.5l4.5 4.5L19 7.5" />}
        </svg>
      </span>
      {/* Shown after the text and before the check, which `.content-toc` moves to the right. */}
      {toc ? <span className="content-leader" aria-hidden="true" /> : null}
      {children}
    </label>
  );
}

/**
 * Which of *Books*' sections are open (`openSectionsKey`): the defaults until the page has
 * hydrated, then what this device remembers for the user, saved as it changes.
 */
function useOpenSections(handle: string) {
  // Read before the first drawing: read afterwards, a section left shut would show open and then
  // slide shut. The panel is only drawn in the browser (the editor opens on the workspace).
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    try {
      return readOpenSections(window.localStorage.getItem(openSectionsKey(handle)));
    } catch {
      return { ...OPEN_SECTIONS };
    }
  });
  const set = (id: string, next: boolean) =>
    setOpen((was) => {
      const now = { ...was, [id]: next };
      try {
        window.localStorage.setItem(openSectionsKey(handle), JSON.stringify(now));
      } catch {}
      return now;
    });
  return [open, set] as const;
}

/**
 * The user's collections and the translations' notes the release hasn't, read when the panel
 * shows and again after each import (`view` changes).
 */
function useImportChoices(api: string, on: boolean, view: ReleaseContentView | null) {
  const [choices, setChoices] = useState<ImportChoices | null>(null);
  useEffect(() => {
    if (!on || !view) return;
    let gone = false;
    fetch(`${api}/content/imports`)
      .then(async (res) => (res.ok ? ((await res.json()) as ImportChoices) : null))
      .catch(() => null)
      .then((c) => {
        if (!gone) setChoices(c);
      });
    return () => {
      gone = true;
    };
  }, [api, on, view]);
  return choices;
}

/**
 * Importing a collection or a translation's notes into the draft, one at a time (each import
 * rewrites the release's content): the release's content after it, or null with the error kept.
 */
function useAdding(api: string) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const add = async (
    kind: "collections" | "notes",
    id: string,
  ): Promise<ReleaseContentView | null> => {
    if (running.current) return null;
    running.current = true;
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(
        `${api}/content/${kind === "collections" ? "collections" : "translator-notes"}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(kind === "collections" ? { collection: id } : { translation: id }),
        },
      ).catch(() => null);
      if (!res?.ok) {
        setError(res ? await errorCode(res) : "unavailable");
        return null;
      }
      return (await res.json()) as ReleaseContentView;
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  return { add, busy, error };
}
