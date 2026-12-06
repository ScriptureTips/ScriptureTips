"use client";

import { choiceDialog, confirmDialog } from "@scripturetips/dialogs";
import { useLocale, useTranslations } from "next-intl";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { send } from "../annotations/requests.ts";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { LocalDate } from "../dates.tsx";
import { useHydrated } from "../hydrated.ts";
import { NameEditor, PencilIcon, TrashIcon } from "../ui/CollectionParts.tsx";
import { Toast } from "../ui/Toast.tsx";
import { DocumentModal } from "./DocumentModal.tsx";
import {
  ACCEPT,
  type Doc,
  type DocCollection,
  docName,
  fileSize,
  uploadFile,
} from "./documents.ts";
import { NewDocumentCollectionModal } from "./NewDocumentCollectionModal.tsx";
import { useSizes } from "./sizes.ts";
import { Thumbnail } from "./Thumbnail.tsx";

interface Sets {
  collections: DocCollection[];
  /** ScriptureTips' own, read-only. */
  library: DocCollection[];
  /** How many are in the default collection (in no other), and in all. */
  unsorted: number;
  total: number;
  /** The storage the user's files take, and their allowance, in bytes. */
  used: number;
  allowance: number;
}

interface List {
  documents: Doc[];
  more: boolean;
}

/** A file being uploaded into a collection: its name, and the share sent so far. */
interface Uploading {
  key: number;
  into: string;
  name: string;
  sent: number;
}

/** A document on its way to another collection: dragged by its handle, or picked. */
interface Carried {
  doc: Doc;
  from: string;
  by: "drag" | "pick";
}

/** The attribute naming the collection a drop lands in (`default`, or a collection's ID). */
const DROP = "data-drop-collection";

/** The collection whose box is at a point on the screen, if any. */
const dropAt = (x: number, y: number): string | null =>
  document.elementFromPoint(x, y)?.closest(`[${DROP}]`)?.getAttribute(DROP) ?? null;

/** The next click anywhere is swallowed (the one a drag's release makes). */
function swallowClick(): void {
  const swallow = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
}

/** How often the open lists are fetched again while a document in them is still being read. */
const POLL_MS = 3000;
/** And for how many times at most, before waiting for the page to be used again. */
const POLLS = 40;

/**
 * The documents page (vision §3.9.1, domain-model §8.1), as the annotations page works (vision
 * §3.7.2): each collection (the default one first) a box that opens to a scrolling list of its
 * documents, one line each with its thumbnail. A line opens the document (`DocumentModal`: its
 * metadata, a download, and its title, caption, rights and credit to change); its trash icon takes
 * it out of that collection (deleting it, once confirmed, from its last one). Its handle, dragged
 * onto another collection, copies, links or moves it there, as the user chooses; pressed instead,
 * it's carried until a collection is chosen. An open collection's *+ Upload* uploads files into
 * it, each showing how much is sent. *+ New collection* makes one; a collection's name is edited
 * where it stands, and its row's trash icon deletes it (its documents stay).
 *
 * The drag and carry are the annotations page's (`AnnotationsBoard`), repeated here rather than
 * shared, so that page, already released, isn't changed.
 */
export function DocumentsBoard() {
  const t = useTranslations("documents");
  const locale = useLocale();
  const errorText = useErrorText();
  const hydrated = useHydrated();
  const [sets, setSets] = useState<Sets | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [lists, setLists] = useState<Record<string, List>>({});
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [editing, setEditing] = useState<Doc | null>(null);
  const [carried, setCarried] = useState<Carried | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [uploads, setUploads] = useState<Uploading[]>([]);
  const banner = useRef<HTMLParagraphElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pickingFor = useRef<string>("default");
  const uploadKey = useRef(0);

  const openNow = useRef(open);
  useEffect(() => {
    openNow.current = open;
  }, [open]);
  const asked = useRef<Record<string, number>>({});
  const askedSets = useRef(0);
  const carry = useRef(0);

  const loadSets = useCallback(async () => {
    const n = ++askedSets.current;
    const res = await fetch("/api/document-collections").catch(() => null);
    if (!res?.ok) return;
    const body = (await res.json()) as Sets;
    if (n === askedSets.current) setSets(body);
  }, []);
  const loadList = useCallback(async (key: string, from: number) => {
    const n = (asked.current[key] ?? 0) + 1;
    asked.current[key] = n;
    const res = await fetch(`/api/documents?in=${encodeURIComponent(key)}&from=${from}`).catch(
      () => null,
    );
    if (!res || asked.current[key] !== n) return;
    if (!res.ok) {
      if (res.status === 404) setOpen((was) => new Set([...was].filter((k) => k !== key)));
      return;
    }
    const body = (await res.json()) as List;
    if (asked.current[key] !== n) return;
    setLists((was) => ({
      ...was,
      [key]: {
        documents:
          from === 0 ? body.documents : [...(was[key]?.documents ?? []), ...body.documents],
        more: body.more,
      },
    }));
  }, []);
  const reload = useCallback(async () => {
    await Promise.all([loadSets(), ...[...openNow.current].map((k) => loadList(k, 0))]);
  }, [loadSets, loadList]);

  useEffect(() => {
    void loadSets();
  }, [loadSets]);

  // While a document in an open list is still being read, its list is fetched again now and then,
  // so its thumbnail and page count appear when they're ready.
  const reading = [...open].some((k) =>
    lists[k]?.documents.some((d) => d.file.status === "pending"),
  );
  useEffect(() => {
    if (!reading) return;
    let polls = 0;
    const timer = window.setInterval(() => {
      if (++polls > POLLS) return window.clearInterval(timer);
      for (const k of openNow.current) void loadList(k, 0);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [reading, loadList]);

  const openBox = (key: string) => {
    openNow.current = new Set([...openNow.current, key]);
    setOpen(openNow.current);
    void loadList(key, 0);
  };
  const toggle = (key: string) => {
    if (!open.has(key)) openBox(key);
    else setOpen(new Set([...open].filter((k) => k !== key)));
  };

  const done = async (said: string) => {
    setError(null);
    await reload();
    setStatus(said);
  };
  const act = async (request: () => Promise<Response>, said: string): Promise<boolean> => {
    setError(null);
    setStatus(null);
    try {
      const res = await request();
      if (!res.ok) {
        setError(errorText(await errorCode(res)));
        return false;
      }
      await done(said);
      return true;
    } catch {
      setError(errorText("unavailable"));
      return false;
    }
  };

  /** Uploads the files chosen into a collection, one after another, each showing its progress. */
  const upload = async (files: readonly File[], into: string) => {
    setError(null);
    setStatus(null);
    let added = 0;
    let refused: string | null = null;
    for (const file of files) {
      const key = ++uploadKey.current;
      setUploads((was) => [...was, { key, into, name: file.name, sent: 0 }]);
      const res = await uploadFile(file, into, (sent) =>
        setUploads((was) => was.map((u) => (u.key === key ? { ...u, sent } : u))),
      );
      setUploads((was) => was.filter((u) => u.key !== key));
      if (res && res.status === 201) {
        added++;
        continue;
      }
      const code =
        res && typeof res.body === "object" && res.body && "code" in res.body
          ? String((res.body as { code: unknown }).code)
          : "unavailable";
      refused = t("uploadFailed", { name: file.name, reason: errorText(code) });
      break;
    }
    if (added > 0) await done(t("uploaded", { count: added }));
    else await reload();
    // After the reload, which clears the last error: the files uploaded before it stay.
    if (refused) setError(refused);
  };

  const trashDoc = async (doc: Doc, from: string, fromTitle: string) => {
    const stays = from !== "default" && doc.collections.some((c) => c !== from);
    if (!stays) {
      const sure = await confirmDialog({
        title: t("deleteDocumentTitle"),
        message: t("deleteDocumentMessage", { name: docName(doc) }),
        confirmLabel: t("delete"),
        cancelLabel: t("cancel"),
        danger: true,
      });
      if (!sure) return;
    }
    setError(null);
    setStatus(null);
    try {
      const res = await send(
        `/api/documents/${doc.id}?from=${encodeURIComponent(from)}${stays ? "&keep=true" : ""}`,
        "DELETE",
      );
      if (!res.ok) {
        setError(errorText(await errorCode(res)));
        await reload();
        return;
      }
      const { deleted } = (await res.json()) as { deleted: boolean };
      await done(
        deleted
          ? t("deleted")
          : from === "default"
            ? t("stillCollected")
            : t("removed", { collection: fromTitle }),
      );
    } catch {
      setError(errorText("unavailable"));
    }
  };

  const collections = sets?.collections ?? [];
  const nameOf = (to: string) =>
    to === "default" ? t("defaultCollection") : (collections.find((c) => c.id === to)?.title ?? "");

  /**
   * Copies, links or moves a document from one collection into another, as the user chooses, by
   * the annotations page's rules: the default collection holds what's in no other, so a document
   * there can't be linked into another (only moved), and one goes into it only as a copy, or moved
   * out of its only collection; nor is a document linked or moved into a collection it's in.
   */
  const drop = async (doc: Doc, from: string, to: string) => {
    const name = nameOf(to);
    const already = to !== "default" && doc.collections.includes(to);
    const linkable = from !== "default" && to !== "default" && !already;
    const movable =
      to !== from &&
      (to === "default" ? doc.collections.length === 1 && doc.collections[0] === from : !already);
    const choice = await choiceDialog<"copy" | "link" | "move">({
      title: t(linkable ? "dropTitle" : movable ? "dropMoveTitle" : "dropCopyTitle", {
        collection: name,
      }),
      message:
        linkable || movable
          ? ""
          : to === "default"
            ? t("dropDefault")
            : t("dropAlready", { collection: name }),
      choices: [
        { value: "copy", label: t("copy"), description: t("copyMeans", { collection: name }) },
        ...(linkable
          ? [
              {
                value: "link" as const,
                label: t("link"),
                description: t("linkMeans", { collection: name }),
              },
            ]
          : []),
        ...(movable
          ? [
              {
                value: "move" as const,
                label: t("move"),
                description: t("moveMeans", { from: nameOf(from), collection: name }),
              },
            ]
          : []),
      ],
      cancelLabel: t("cancel"),
    });
    if (choice === "copy")
      await act(
        () =>
          send(`/api/documents/${doc.id}/copies`, "POST", {
            collections: to === "default" ? [] : [to],
          }),
        t("copied"),
      );
    else if (choice === "link")
      await act(
        () =>
          send(`/api/documents/${doc.id}/collections`, "PUT", {
            collections: [...doc.collections, to],
          }),
        t("linked"),
      );
    else if (choice === "move")
      await act(
        () =>
          send(`/api/documents/${doc.id}/collections`, "PUT", {
            collections: [
              ...doc.collections.filter((c) => c !== from),
              ...(to === "default" ? [] : [to]),
            ],
          }),
        t("moved"),
      );
  };

  const putDown = useCallback(() => {
    carry.current++;
    setCarried(null);
    setPointer(null);
    setOver(null);
  }, []);

  /** The handle pressed: moved far enough, it's a drag (its release drops it on a collection). */
  const press = (doc: Doc, from: string, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || carried) return;
    e.preventDefault();
    const id = e.pointerId;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const mine = ++carry.current;
    let dragging = false;
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (carry.current !== mine) return stop();
      if (!dragging) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        dragging = true;
        setCarried({ doc, from, by: "drag" });
      }
      setPointer({ x: ev.clientX, y: ev.clientY });
      setOver(dropAt(ev.clientX, ev.clientY));
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop();
      if (!dragging || carry.current !== mine) return;
      swallowClick();
      const to = dropAt(ev.clientX, ev.clientY);
      putDown();
      if (to) window.setTimeout(() => void drop(doc, from, to), 0);
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop();
      if (dragging && carry.current === mine) putDown();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  useEffect(() => {
    if (!carried) return;
    if (carried.by === "pick") banner.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      putDown();
    };
    window.addEventListener("keydown", key);
    document.body.classList.toggle("annotation-dragging", carried.by === "drag");
    return () => {
      window.removeEventListener("keydown", key);
      document.body.classList.remove("annotation-dragging");
    };
  }, [carried, putDown]);

  const boxes = [
    {
      key: "default",
      title: t("defaultCollection"),
      count: sets?.unsorted ?? 0,
      own: false,
      library: false,
    },
    ...collections.map((c) => ({
      key: c.id,
      title: c.title,
      count: c.count,
      own: true,
      library: false,
    })),
    ...(sets?.library ?? []).map((c) => ({
      key: c.id,
      title: c.title,
      count: c.count,
      own: false,
      library: true,
    })),
  ];

  return (
    <div className="annotations-page annotations-board documents-page">
      <h1>{t("title")}</h1>
      <p>{t("intro")}</p>
      <p>
        {t.rich("introDrag", {
          handle: () => (
            <span className="annotation-handle-icon" aria-hidden="true">
              ⠿
            </span>
          ),
        })}
      </p>
      {sets ? (
        <p className="documents-storage">
          {t("storage", {
            used: fileSize(sets.used, locale),
            allowance: fileSize(sets.allowance, locale),
          })}
        </p>
      ) : null}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <Toast message={status} onDone={() => setStatus(null)} />
      {carried?.by === "pick" ? (
        <div className="annotation-picking">
          <p ref={banner} tabIndex={-1}>
            {t("picking", { name: docName(carried.doc) })}
          </p>
          <button type="button" className="action-button secondary" onClick={putDown}>
            {t("cancel")}
          </button>
        </div>
      ) : null}

      <input
        ref={picker}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length > 0) void upload(files, pickingFor.current);
        }}
      />

      <div className="annotation-boxes">
        {boxes.map((b) => (
          <DocumentBox
            key={b.key}
            id={b.key}
            title={b.title}
            count={b.count}
            own={b.own}
            library={b.library}
            expanded={!carried && open.has(b.key)}
            list={lists[b.key]}
            uploads={uploads.filter((u) => u.into === b.key)}
            carrying={carried !== null}
            over={over === b.key}
            hydrated={hydrated}
            onToggle={() => toggle(b.key)}
            onDrop={() => {
              const was = carried;
              putDown();
              if (was) void drop(was.doc, was.from, b.key);
            }}
            onUpload={() => {
              pickingFor.current = b.key;
              picker.current?.click();
            }}
            onMore={() => void loadList(b.key, lists[b.key]?.documents.length ?? 0)}
            onOpen={setEditing}
            onTrash={(doc) => void trashDoc(doc, b.key, b.title)}
            onPress={(doc, e) => press(doc, b.key, e)}
            onPick={(doc) => {
              if (!carried) setCarried({ doc, from: b.key, by: "pick" });
            }}
            onRename={(next) =>
              act(
                () => send(`/api/document-collections/${b.key}`, "PATCH", { title: next }),
                t("saved"),
              )
            }
            onDelete={async () => {
              const sure = await confirmDialog({
                title: t("deleteCollectionTitle"),
                message: t("deleteCollectionMessage", { title: b.title }),
                confirmLabel: t("delete"),
                cancelLabel: t("cancel"),
                danger: true,
              });
              if (!sure) return;
              setOpen(new Set([...open].filter((k) => k !== b.key)));
              await act(() => send(`/api/document-collections/${b.key}`, "DELETE"), t("deleted"));
            }}
          />
        ))}
      </div>
      <div className="list-add annotation-boxes-foot">
        <button
          type="button"
          className="action-button"
          disabled={!hydrated}
          onClick={() => setMaking(true)}
        >
          <span aria-hidden="true">+ </span>
          {t("newCollection")}
        </button>
      </div>

      {carried?.by === "drag" && pointer ? (
        <div
          className="annotation-ghost"
          aria-hidden="true"
          style={{ left: pointer.x, top: pointer.y }}
        >
          {docName(carried.doc)}
        </div>
      ) : null}

      {making ? (
        <NewDocumentCollectionModal
          onClose={() => setMaking(false)}
          onDone={async (said) => {
            setMaking(false);
            await done(said);
          }}
        />
      ) : null}
      {editing ? (
        <DocumentModal
          doc={editing}
          onClose={() => setEditing(null)}
          onDone={async (said) => {
            setEditing(null);
            await done(said);
          }}
        />
      ) : null}
    </div>
  );
}

function DocumentBox({
  id,
  title,
  count,
  own,
  library,
  expanded,
  list,
  uploads,
  carrying,
  over,
  hydrated,
  onToggle,
  onDrop,
  onUpload,
  onMore,
  onOpen,
  onTrash,
  onPress,
  onPick,
  onRename,
  onDelete,
}: {
  id: string;
  title: string;
  count: number;
  /** One of the user's collections (not the default one): its header row renames and deletes it. */
  own: boolean;
  /** One of ScriptureTips' collections: its pictures are only looked at. */
  library: boolean;
  expanded: boolean;
  list: List | undefined;
  /** Files being uploaded into it. */
  uploads: readonly Uploading[];
  carrying: boolean;
  over: boolean;
  hydrated: boolean;
  onToggle: () => void;
  onDrop: () => void;
  onUpload: () => void;
  onMore: () => void;
  onOpen: (doc: Doc) => void;
  onTrash: (doc: Doc) => void;
  onPress: (doc: Doc, e: ReactPointerEvent<HTMLButtonElement>) => void;
  onPick: (doc: Doc) => void;
  onRename: (title: string) => Promise<boolean>;
  onDelete: () => Promise<void>;
}) {
  const t = useTranslations("documents");
  const locale = useLocale();
  const panel = useId();
  const stays = (doc: Doc) => id !== "default" && doc.collections.some((c) => c !== id);
  const [renaming, setRenaming] = useState(false);
  const pencil = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (renaming || !refocus.current) return;
    refocus.current = false;
    pencil.current?.focus();
  }, [renaming]);
  const sizes = useSizes();
  const counted = t("count", { count });
  // A library collection takes nothing dropped on it.
  const target = carrying && !library;
  const classes = ["annotation-box", target ? "drop-target" : "", over ? "drop-over" : ""];
  /** What a line says about the file: its type, size, pages and when it was uploaded. */
  const facts = (doc: Doc) =>
    [
      t(`types.${doc.file.type}`),
      fileSize(doc.file.size, locale),
      doc.file.status === "unreadable"
        ? t(`unreadable.${doc.file.reason ?? "damaged"}`)
        : doc.file.pages === null
          ? null
          : t("pageCount", { count: doc.file.pages }),
      doc.file.status === "ready" ? sizes.short(doc) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <section
      className={classes.filter(Boolean).join(" ")}
      data-drop-collection={library ? undefined : id}
      aria-labelledby={renaming ? undefined : `${panel}-head`}
      aria-label={renaming ? title : undefined}
    >
      <div className="annotation-box-head">
        {renaming ? (
          <NameEditor
            title={title}
            onRename={onRename}
            onClose={(byKey) => {
              refocus.current = byKey;
              setRenaming(false);
            }}
          />
        ) : (
          <>
            <h2>
              <button
                id={`${panel}-head`}
                type="button"
                aria-label={`${title} (${counted})`}
                aria-expanded={expanded}
                aria-controls={expanded ? panel : undefined}
                disabled={!hydrated}
                onClick={target ? onDrop : onToggle}
              >
                <span className="annotation-box-arrow" aria-hidden="true">
                  {target ? "⤓" : expanded ? "▾" : "▸"}
                </span>
                <span className="annotation-box-title">{title}</span>
                {library ? <span className="document-library"> {t("library")}</span> : null}
              </button>
            </h2>
            {own ? (
              <button
                ref={pencil}
                type="button"
                className="annotation-box-icon"
                aria-label={t("renameCollection", { title })}
                title={t("rename")}
                disabled={!hydrated || carrying}
                onClick={() => setRenaming(true)}
              >
                <PencilIcon />
              </button>
            ) : null}
            <span className="annotation-box-count" aria-hidden="true">
              ({counted})
            </span>
          </>
        )}
        {own ? (
          <button
            type="button"
            className="annotation-box-icon annotation-box-delete"
            aria-label={t("deleteNamedCollection", { title })}
            title={t("deleteCollection")}
            disabled={!hydrated || carrying || renaming}
            onClick={() => void onDelete()}
          >
            <TrashIcon />
          </button>
        ) : null}
      </div>
      {expanded ? (
        <div id={panel} className="annotation-box-body">
          <div className="annotation-scroll">
            {!list ? null : list.documents.length === 0 && uploads.length === 0 ? (
              <p className="annotation-empty">{t("none")}</p>
            ) : (
              <ul className="annotation-rows">
                {uploads.map((u) => (
                  <li key={`upload-${u.key}`} className="annotation-row document-row">
                    <span className="document-thumb document-thumb-none" aria-hidden="true">
                      ↑
                    </span>
                    <span className="document-line">
                      <span className="document-name">{u.name}</span>
                      <progress
                        className="document-progress"
                        value={u.sent}
                        max={1}
                        aria-label={t("uploading", { name: u.name })}
                      />
                    </span>
                  </li>
                ))}
                {list.documents.map((doc) => (
                  <li key={doc.id} className="annotation-row document-row">
                    {library ? null : (
                      <button
                        type="button"
                        className="annotation-handle"
                        aria-label={t("handle", { name: docName(doc) })}
                        title={t("handleHint")}
                        onPointerDown={(e) => onPress(doc, e)}
                        onClick={() => onPick(doc)}
                      >
                        <span aria-hidden="true">⠿</span>
                      </button>
                    )}
                    <Thumbnail doc={doc} />
                    <div className="annotation-line document-line">
                      <button
                        type="button"
                        className="annotation-open"
                        aria-labelledby={`${panel}-${doc.id}`}
                        onClick={() => onOpen(doc)}
                      />
                      <span id={`${panel}-${doc.id}`}>
                        <span className="document-name">{docName(doc)}</span>
                        {doc.caption ? (
                          <span className="annotation-line-text"> {doc.caption}</span>
                        ) : null}
                      </span>
                      <span className="document-facts-line">
                        {facts(doc)}
                        {library ? null : (
                          <>
                            {" "}
                            · <LocalDate at={doc.file.uploadedAt} />
                          </>
                        )}
                      </span>
                    </div>
                    {library ? null : (
                      <button
                        type="button"
                        className="annotation-trash"
                        aria-label={
                          stays(doc)
                            ? t("removeDocument", { name: docName(doc), collection: title })
                            : t("deleteDocument", { name: docName(doc) })
                        }
                        title={stays(doc) ? t("removeHint") : t("delete")}
                        onClick={() => onTrash(doc)}
                      >
                        <TrashIcon />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {list?.more ? (
              <button
                type="button"
                className="action-button secondary annotation-more"
                onClick={onMore}
              >
                {t("more")}
              </button>
            ) : null}
          </div>
          {library ? null : (
            <div className="annotation-box-actions">
              <button
                type="button"
                className="action-button"
                aria-label={t("uploadTo", { collection: title })}
                onClick={onUpload}
              >
                {t("upload")}
              </button>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
