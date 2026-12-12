import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  DOCUMENT_TYPES,
  type DocumentType,
  documentJobId,
  largestPaperWithin,
  type PageSize,
  type PaperId,
  PRINT_DPI,
  paperOf,
} from "@scripturetips/book";
import {
  and,
  asc,
  desc,
  document,
  documentCollection,
  documentCollectionItem,
  eq,
  inArray,
  isNull,
  sql,
  storedFile,
} from "@scripturetips/db";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database } from "../database.ts";
import type { BuildSettings } from "../pdf-builds/settings.ts";
import { BUILD_SETTINGS } from "../pdf-builds/tokens.ts";
import { readableBy } from "./access.ts";
import { DOCUMENT_SETTINGS, type DocumentSettings } from "./settings.ts";
import { readUpload, safeFileName } from "./upload.ts";

/** A document collection of the user's, with how many documents are in it. */
export interface DocumentCollectionView {
  readonly id: string;
  readonly title: string;
  readonly count: number;
}

/** The rights statuses a document can have (book-designer.md §10). */
export const RIGHTS = ["own_work", "public_domain", "licensed", "permission_confirmed"] as const;
export type Rights = (typeof RIGHTS)[number];

/** A document as the documents page lists it: its file's metadata, and the collections it's in. */
export interface DocumentView {
  /** One of ScriptureTips' library: read-only. */
  readonly library: boolean;
  readonly id: string;
  readonly title: string | null;
  readonly caption: string | null;
  readonly rights: Rights | null;
  readonly license: string | null;
  readonly credit: string | null;
  readonly collections: readonly string[];
  readonly file: {
    readonly type: DocumentType;
    readonly name: string;
    readonly size: number;
    /** `pending` until the PDF worker has read it, then `ready` or `unreadable`. */
    readonly status: "pending" | "ready" | "unreadable";
    readonly reason: string | null;
    readonly pages: number | null;
    /**
     * A PDF's page sizes in mm, each with how many pages have it and its name ("a4", with
     * `landscape` when wider than tall) when it's a named size; null for an image, or until read.
     */
    readonly pageSizes: readonly NamedPageSize[] | null;
    /**
     * How large an image prints at `PRINT_DPI` (book-designer.md §6.2), in mm, and the largest named
     * size that fits in it (null when none does); null for a PDF, or until read.
     */
    readonly printSize: {
      readonly width: number;
      readonly height: number;
      readonly dpi: number;
      readonly upTo: PaperId | null;
    } | null;
    readonly width: number | null;
    readonly height: number | null;
    readonly colorProfile: boolean | null;
    readonly uploadedAt: string;
  };
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** A page size with its name, if it has one. */
export interface NamedPageSize extends PageSize {
  readonly paper: PaperId | null;
  readonly landscape: boolean;
}

/** Page sizes with their names. */
const named = (sizes: readonly PageSize[]): NamedPageSize[] =>
  sizes.map((s) => {
    const paper = paperOf(s.width, s.height);
    return { ...s, paper: paper?.id ?? null, landscape: s.width > s.height };
  });

/** How large an image of these pixels prints at `PRINT_DPI`, in mm (to 0.1). */
function printSize(width: number, height: number) {
  const mm = (px: number) => Math.round((px / PRINT_DPI) * 25.4 * 10) / 10;
  const w = mm(width);
  const h = mm(height);
  return { width: w, height: h, dpi: PRINT_DPI, upTo: largestPaperWithin(w, h) };
}

/** Which documents the page lists: all of them, the default collection's, or one collection's. */
export type DocumentFilter = "all" | "default" | { readonly collection: string };

/** What can be changed on a document; a field left out isn't changed, null clears it. */
export interface DocumentChanges {
  readonly title?: string | null | undefined;
  readonly caption?: string | null | undefined;
  readonly rights?: Rights | null | undefined;
  readonly license?: string | null | undefined;
  readonly credit?: string | null | undefined;
}

/** How many documents a page of the list has. */
export const PAGE = 100;

/** Where an image of one page of a stored PDF is kept: beside it (page from 1). */
export const pageImageKey = (key: string, page: number) => `${key}.page-${page}.png`;

/** Where a stored file's thumbnail is kept: beside it. */
export const thumbnailKey = (key: string) => `${key}.thumb.png`;

/** Text as kept: trimmed, and none when it's empty. */
const kept = (text: string | null | undefined): string | null => text?.trim() || null;

type FileRow = typeof storedFile.$inferSelect;
type DocumentRow = typeof document.$inferSelect;

/**
 * The user's documents and document collections (domain-model §8.1): uploaded into a collection
 * (or the default one), streamed to the file store and read by the PDF worker afterwards; copied,
 * linked and moved between collections as annotations are; and their stored files deleted, from
 * the file store too, once no document refers to them.
 */
@Injectable()
export class DocumentsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(BUILD_SETTINGS) private readonly builds: BuildSettings,
    @Inject(DOCUMENT_SETTINGS) private readonly settings: DocumentSettings,
  ) {}

  /**
   * The owner's collections (by title), how many documents are in each, in the default collection
   * and in all, and how much of their storage allowance their files take (bytes).
   */
  async collections(owner: User): Promise<{
    collections: DocumentCollectionView[];
    library: DocumentCollectionView[];
    unsorted: number;
    total: number;
    used: number;
    allowance: number;
  }> {
    const rows = await this.db
      .select({
        id: documentCollection.id,
        title: documentCollection.title,
        // Named in full: inside the subquery a bare "id" would be the item's.
        count: sql<number>`(select count(*)::int from ${documentCollectionItem} i where i.collection_id = "document_collection"."id")`,
      })
      .from(documentCollection)
      .where(eq(documentCollection.ownerId, owner.id))
      .orderBy(asc(documentCollection.title));
    const [counts] = await this.db.execute<{ unsorted: number; total: number }>(sql`
      select
        (select count(*)::int from ${document} d where d.owner_id = ${owner.id}
          and not exists (select 1 from ${documentCollectionItem} i where i.document_id = d.id))
          as unsorted,
        (select count(*)::int from ${document} d where d.owner_id = ${owner.id}) as total`);
    const library = await this.db
      .select({
        id: documentCollection.id,
        title: documentCollection.title,
        count: sql<number>`(select count(*)::int from ${documentCollectionItem} i where i.collection_id = "document_collection"."id")`,
      })
      .from(documentCollection)
      .where(isNull(documentCollection.ownerId))
      .orderBy(asc(documentCollection.title));
    return {
      library: library.map((r) => ({ id: r.id, title: r.title, count: Number(r.count) })),
      collections: rows.map((r) => ({ id: r.id, title: r.title, count: Number(r.count) })),
      unsorted: Number(counts?.unsorted ?? 0),
      total: Number(counts?.total ?? 0),
      used: await this.used(owner),
      allowance: this.settings.storageBytes,
    };
  }

  async createCollection(owner: User, title: string): Promise<DocumentCollectionView> {
    const [row] = await this.db
      .insert(documentCollection)
      .values({ ownerId: owner.id, title: title.trim() })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new ConflictException({ code: "collection-exists" });
    return { id: row.id, title: row.title, count: 0 };
  }

  async renameCollection(owner: User, id: string, title: string): Promise<DocumentCollectionView> {
    const [taken] = await this.db
      .select({ id: documentCollection.id })
      .from(documentCollection)
      .where(
        and(eq(documentCollection.ownerId, owner.id), eq(documentCollection.title, title.trim())),
      );
    if (taken && taken.id !== id) throw new ConflictException({ code: "collection-exists" });
    const [row] = await this.db
      .update(documentCollection)
      .set({ title: title.trim(), updatedAt: new Date() })
      .where(and(eq(documentCollection.id, id), eq(documentCollection.ownerId, owner.id)))
      .returning();
    if (!row) throw new NotFoundException({ code: "unknown-collection" });
    const [count] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(documentCollectionItem)
      .where(eq(documentCollectionItem.collectionId, id));
    return { id: row.id, title: row.title, count: Number(count?.n ?? 0) };
  }

  /**
   * Deletes one of the owner's collections. Its documents stay: those in no other collection are
   * in the default one again.
   */
  async removeCollection(owner: User, id: string): Promise<void> {
    const gone = await this.db
      .delete(documentCollection)
      .where(and(eq(documentCollection.id, id), eq(documentCollection.ownerId, owner.id)))
      .returning({ id: documentCollection.id });
    if (gone.length === 0) throw new NotFoundException({ code: "unknown-collection" });
  }

  /**
   * A page of the owner's documents (`PAGE` from `from`), newest first: in a collection, by when
   * they were put in it; otherwise by when they were made. `more` when there are more after it.
   * A collection of the library is listed by title; `all` and `default` are the owner's only.
   */
  async list(
    owner: User,
    filter: DocumentFilter,
    from = 0,
    words?: string,
  ): Promise<{ documents: DocumentView[]; more: boolean }> {
    let ids: string[];
    // Each word typed must be in its title, caption, credit or file name (the owner, 2026-12-12).
    const found = (words ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 8)
      .map((w) => {
        const like = `%${w.replace(/[\\%_]/g, "\\$&")}%`;
        return sql`(${document.title} ilike ${like} or ${document.caption} ilike ${like} or ${document.credit} ilike ${like} or exists (select 1 from ${storedFile} f where f.id = ${document.fileId} and f.file_name ilike ${like}))`;
      });
    if (typeof filter === "object" && (await this.inLibrary(filter.collection))) {
      const rows = await this.db
        .select({ id: document.id })
        .from(documentCollectionItem)
        .innerJoin(document, eq(document.id, documentCollectionItem.documentId))
        .where(
          and(
            eq(documentCollectionItem.collectionId, filter.collection),
            isNull(document.ownerId),
            ...found,
          ),
        )
        .orderBy(asc(document.title), asc(document.id))
        .limit(PAGE + 1)
        .offset(from);
      ids = rows.map((r) => r.id);
    } else if (typeof filter === "object") {
      await this.ownCollections(owner, [filter.collection]);
      const rows = await this.db
        .select({ id: document.id })
        .from(documentCollectionItem)
        .innerJoin(document, eq(document.id, documentCollectionItem.documentId))
        .where(
          and(
            eq(documentCollectionItem.collectionId, filter.collection),
            eq(document.ownerId, owner.id),
            ...found,
          ),
        )
        .orderBy(desc(documentCollectionItem.createdAt), desc(document.id))
        .limit(PAGE + 1)
        .offset(from);
      ids = rows.map((r) => r.id);
    } else {
      const rows = await this.db
        .select({ id: document.id })
        .from(document)
        .where(
          and(
            eq(document.ownerId, owner.id),
            filter === "default"
              ? sql`not exists (select 1 from ${documentCollectionItem} i where i.document_id = ${document.id})`
              : sql`true`,
            ...found,
          ),
        )
        .orderBy(desc(document.createdAt), desc(document.id))
        .limit(PAGE + 1)
        .offset(from);
      ids = rows.map((r) => r.id);
    }
    const listed = ids.slice(0, PAGE);
    const views = await this.views(listed);
    return {
      documents: listed.flatMap((id) => views.get(id) ?? []),
      more: ids.length > PAGE,
    };
  }

  /** One of the owner's documents or the library's, or a 404. */
  async one(owner: User, id: string): Promise<DocumentView> {
    await this.readable(owner, id);
    const view = (await this.views([id])).get(id);
    if (!view) throw new NotFoundException({ code: "unknown-document" });
    return view;
  }

  /**
   * A file uploaded into one of the owner's collections (`default`: in none), `length` bytes read
   * from `source` and streamed to the file store, never held in memory. Refused before a byte is
   * stored when it's too large (`file-too-large`, 413), would go over the owner's allowance
   * (`storage-full`, 413), or isn't a PDF, PNG or JPEG (`unsupported-type`, 415). The same bytes
   * uploaded again reuse the stored file. The PDF worker then reads it and makes its thumbnail.
   */
  async upload(
    owner: User,
    into: string,
    name: string | undefined,
    length: number,
    source: Readable,
  ): Promise<DocumentView> {
    if (length > this.settings.maxFileBytes)
      throw new HttpException({ code: "file-too-large", max: this.settings.maxFileBytes }, 413);
    const collections = into === "default" ? [] : await this.ownCollections(owner, [into]);
    if ((await this.used(owner)) + length > this.settings.storageBytes)
      throw new HttpException({ code: "storage-full", allowance: this.settings.storageBytes }, 413);
    const upload = await readUpload(source);
    if (!upload.type) {
      // Read to its end (no more than its length, checked above), not cut off: a connection
      // closed mid-upload would reach the browser as a network error instead of this answer.
      upload.body.resume();
      throw new HttpException({ code: "unsupported-type" }, 415);
    }
    const type = upload.type;
    const key = `documents/${owner.id}/${randomUUID()}`;
    try {
      await this.builds.store.putStream(key, upload.body, length, DOCUMENT_TYPES[type]);
    } catch {
      throw new HttpException({ code: "upload-incomplete" }, 400);
    }
    const sha256 = upload.sha256();
    const [made] = await this.db
      .insert(storedFile)
      .values({
        ownerId: owner.id,
        key,
        sha256,
        type,
        size: length,
        fileName: safeFileName(name, type),
      })
      .onConflictDoNothing({ target: [storedFile.ownerId, storedFile.sha256] })
      .returning();
    let file: FileRow;
    if (made) {
      file = made;
      await this.queue(file);
    } else {
      // These bytes are stored already: the new copy goes.
      await this.builds.store.removeAll(key);
      const [had] = await this.db
        .select()
        .from(storedFile)
        .where(and(eq(storedFile.ownerId, owner.id), eq(storedFile.sha256, sha256)));
      if (!had) throw new Error("the stored file went while it was uploaded again");
      file = had;
    }
    const [doc] = await this.db
      .insert(document)
      .values({ ownerId: owner.id, fileId: file.id })
      .returning({ id: document.id });
    if (!doc) throw new Error("the document was not saved");
    await this.placeIn(doc.id, collections);
    return this.one(owner, doc.id);
  }

  /** Changes a document's title, caption, rights status, license or credit line. */
  async change(owner: User, id: string, changes: DocumentChanges): Promise<DocumentView> {
    const set: Partial<DocumentRow> = { updatedAt: new Date() };
    if (changes.title !== undefined) set.title = kept(changes.title);
    if (changes.caption !== undefined) set.caption = kept(changes.caption);
    if (changes.rights !== undefined) set.rights = changes.rights;
    if (changes.license !== undefined) set.license = kept(changes.license);
    if (changes.credit !== undefined) set.credit = kept(changes.credit);
    const [row] = await this.db
      .update(document)
      .set(set)
      .where(and(eq(document.id, id), eq(document.ownerId, owner.id)))
      .returning({ id: document.id });
    if (!row) throw new NotFoundException({ code: "unknown-document" });
    return this.one(owner, id);
  }

  /**
   * Puts one of the owner's documents in exactly these collections of theirs (none: the default
   * collection). Linking into a collection, taking out of one and moving are all this.
   */
  async place(owner: User, id: string, collections: readonly string[]): Promise<DocumentView> {
    await this.owned(owner, id);
    await this.placeIn(id, await this.ownCollections(owner, collections));
    return this.one(owner, id);
  }

  /**
   * A copy of one of the owner's documents, of its own (its title, caption, rights and credit
   * edited apart), on the same stored file, in these collections.
   */
  async copy(owner: User, id: string, collections: readonly string[]): Promise<DocumentView> {
    const into = await this.ownCollections(owner, collections);
    const [row] = await this.db
      .select()
      .from(document)
      .where(and(eq(document.id, id), eq(document.ownerId, owner.id)));
    if (!row) throw new NotFoundException({ code: "unknown-document" });
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = row;
    const [made] = await this.db.insert(document).values(rest).returning({ id: document.id });
    if (!made) throw new Error("the copy was not saved");
    await this.placeIn(made.id, into);
    return this.one(owner, made.id);
  }

  /**
   * Takes one of the owner's documents out of a collection (`from`: its ID, or `default`), and
   * deletes it once no collection holds it, with its stored file when no other document refers to
   * that. With `keep`, it's never deleted: one that would be left in no collection is refused
   * (`last-collection`, 409). The document's row is locked first, so two of these for one
   * document run one after the other.
   */
  async takeOut(
    owner: User,
    id: string,
    from: string,
    keep: boolean,
  ): Promise<{ deleted: boolean; collections: string[] }> {
    if (from !== "default") await this.ownCollections(owner, [from]);
    const result = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ id: document.id, fileId: document.fileId })
        .from(document)
        .where(and(eq(document.id, id), eq(document.ownerId, owner.id)))
        .for("update");
      if (!row) throw new NotFoundException({ code: "unknown-document" });
      if (from !== "default")
        await tx
          .delete(documentCollectionItem)
          .where(
            and(
              eq(documentCollectionItem.documentId, id),
              eq(documentCollectionItem.collectionId, from),
            ),
          );
      const left = await tx
        .select({ collection: documentCollectionItem.collectionId })
        .from(documentCollectionItem)
        .where(eq(documentCollectionItem.documentId, id))
        .orderBy(asc(documentCollectionItem.createdAt));
      if (left.length > 0)
        return { deleted: false, collections: left.map((r) => r.collection), orphan: null };
      if (keep) throw new ConflictException({ code: "last-collection" });
      await tx.delete(document).where(eq(document.id, id));
      // The stored file goes too when no other document refers to it (its row locked first, so a
      // copy made at the same moment either sees it or waits for it to go).
      const [file] = await tx
        .select()
        .from(storedFile)
        .where(eq(storedFile.id, row.fileId))
        .for("update");
      const [other] = await tx
        .select({ id: document.id })
        .from(document)
        .where(eq(document.fileId, row.fileId))
        .limit(1);
      if (!file || other) return { deleted: true, collections: [], orphan: null };
      await tx.delete(storedFile).where(eq(storedFile.id, file.id));
      return { deleted: true, collections: [], orphan: file };
    });
    // After the commit: the file store isn't part of the transaction.
    if (result.orphan) await this.removeFile(result.orphan);
    return { deleted: result.deleted, collections: result.collections };
  }

  /** A document's file as a stream, with its type, size and name; or a 404. */
  async file(
    owner: User,
    id: string,
  ): Promise<{ type: string; size: number; name: string; body: Readable }> {
    const file = await this.fileOf(owner, id);
    const found = await this.builds.store.getStream(file.key);
    if (!found) throw new NotFoundException({ code: "unknown-document" });
    return {
      type: DOCUMENT_TYPES[file.type],
      size: found.size,
      name: file.fileName,
      body: found.body,
    };
  }

  /** A document's thumbnail (PNG) as a stream; a 404 while it has none (not read yet, or unreadable). */
  async thumbnail(owner: User, id: string): Promise<{ size: number; body: Readable }> {
    const file = await this.fileOf(owner, id);
    const found =
      file.status === "ready" ? await this.builds.store.getStream(thumbnailKey(file.key)) : null;
    if (!found) throw new NotFoundException({ code: "no-thumbnail" });
    return { size: found.size, body: found.body };
  }

  /**
   * Makes sure the image of one page of the owner's PDF is there (for a picture page's preview):
   * `done` once kept, else queued (the queue ignores a job it still holds) and `waiting`, or
   * `failed`. A 404 for another type of file or a page it doesn't have.
   */
  async pageImage(
    owner: User,
    id: string,
    page: number,
  ): Promise<{ state: "done" | "waiting" | "failed"; error: string | null }> {
    const file = await this.fileOf(owner, id);
    if (file.status !== "ready" || file.type !== "pdf" || page < 1 || page > (file.pages ?? 1))
      throw new NotFoundException({ code: "no-thumbnail" });
    const imageKey = pageImageKey(file.key, page);
    if (await this.builds.store.get(imageKey)) return { state: "done", error: null };
    const queue = this.builds.queues.documentPage;
    const jobId = `${file.id}.page.${page}`;
    const state = await queue.state(jobId);
    if (state?.state === "failed") return { state: "failed", error: state.error };
    await queue.add(jobId, { key: file.key, page, imageKey });
    return { state: "waiting", error: null };
  }

  /** The image of one page of the owner's PDF, as a stream; a 404 while it isn't made. */
  async pagePicture(
    owner: User,
    id: string,
    page: number,
  ): Promise<{ size: number; body: Readable }> {
    const file = await this.fileOf(owner, id);
    const found =
      file.status === "ready"
        ? await this.builds.store.getStream(pageImageKey(file.key, page))
        : null;
    if (!found) throw new NotFoundException({ code: "no-thumbnail" });
    return { size: found.size, body: found.body };
  }

  /** The bytes the owner's stored files take. */
  private async used(owner: User): Promise<number> {
    const [row] = await this.db
      .select({ bytes: sql<number>`coalesce(sum(${storedFile.size}), 0)::bigint` })
      .from(storedFile)
      .where(eq(storedFile.ownerId, owner.id));
    return Number(row?.bytes ?? 0);
  }

  /** The stored file of one of the owner's documents or the library's, or a 404. */
  private async fileOf(owner: User, id: string): Promise<FileRow> {
    const [row] = await this.db
      .select({ file: storedFile })
      .from(document)
      .innerJoin(storedFile, eq(storedFile.id, document.fileId))
      .where(and(eq(document.id, id), readableBy(owner.id)));
    if (!row) throw new NotFoundException({ code: "unknown-document" });
    return row.file;
  }

  /** Queues a stored file for the PDF worker to read and make its thumbnail. */
  private async queue(file: FileRow): Promise<void> {
    await this.builds.queues.document.add(documentJobId(file.id), {
      key: file.key,
      type: file.type,
      thumbnailKey: thumbnailKey(file.key),
    });
  }

  /** A stored file's bytes and thumbnail, gone from the file store, and its job from the queue. */
  private async removeFile(file: FileRow): Promise<void> {
    await this.builds.queues.document.remove(documentJobId(file.id)).catch(() => {});
    // Its key and its thumbnail's start with it, and no other key does (a UUID's length is fixed).
    await this.builds.store.removeAll(file.key);
  }

  /**
   * The stored files still being read, brought up to date from the queue: the worker's result
   * once it has one (read, or unreadable with the reason; a job that failed is unreadable,
   * `damaged`); a job the queue no longer has (forgotten after a week, or lost) is queued again.
   */
  private async refresh(files: readonly FileRow[]): Promise<Map<string, FileRow>> {
    const now = new Map<string, FileRow>();
    for (const file of files) {
      if (file.status !== "pending") continue;
      const state = await this.builds.queues.document.state(documentJobId(file.id));
      if (!state) {
        await this.queue(file);
        continue;
      }
      if (state.state !== "completed" && state.state !== "failed") continue;
      const set: Partial<FileRow> =
        state.state === "failed"
          ? { status: "unreadable", reason: "damaged" }
          : state.result.ok
            ? {
                status: "ready",
                pages: state.result.pages,
                pageSizes: state.result.pageSizes ? [...state.result.pageSizes] : null,
                width: state.result.width,
                height: state.result.height,
                colorProfile: state.result.colorProfile,
              }
            : { status: "unreadable", reason: state.result.reason };
      const [row] = await this.db
        .update(storedFile)
        .set(set)
        .where(and(eq(storedFile.id, file.id), eq(storedFile.status, "pending")))
        .returning();
      if (row) now.set(row.id, row);
    }
    return now;
  }

  /** The documents' views, by ID, their stored files brought up to date first. */
  private async views(ids: readonly string[]): Promise<Map<string, DocumentView>> {
    const found = new Map<string, DocumentView>();
    if (ids.length === 0) return found;
    const rows = await this.db
      .select({ doc: document, file: storedFile })
      .from(document)
      .innerJoin(storedFile, eq(storedFile.id, document.fileId))
      .where(inArray(document.id, [...ids]));
    const fresh = await this.refresh(rows.map((r) => r.file));
    const sets = await this.membership(ids);
    for (const { doc, file: was } of rows) {
      const file = fresh.get(was.id) ?? was;
      found.set(doc.id, {
        id: doc.id,
        library: doc.ownerId === null,
        title: doc.title,
        caption: doc.caption,
        rights: doc.rights,
        license: doc.license,
        credit: doc.credit,
        collections: sets.get(doc.id) ?? [],
        file: {
          type: file.type,
          name: file.fileName,
          size: file.size,
          status: file.status,
          reason: file.reason,
          pages: file.pages,
          pageSizes: file.pageSizes ? named(file.pageSizes) : null,
          printSize:
            file.type !== "pdf" && file.width && file.height
              ? printSize(file.width, file.height)
              : null,
          width: file.width,
          height: file.height,
          colorProfile: file.colorProfile,
          uploadedAt: file.createdAt.toISOString(),
        },
        createdAt: doc.createdAt.toISOString(),
        updatedAt: doc.updatedAt.toISOString(),
      });
    }
    return found;
  }

  /** The collections each of these documents is in (collection IDs, oldest first), by ID. */
  private async membership(ids: readonly string[]): Promise<Map<string, string[]>> {
    const found = new Map<string, string[]>();
    if (ids.length === 0) return found;
    const rows = await this.db
      .select({
        document: documentCollectionItem.documentId,
        collection: documentCollectionItem.collectionId,
      })
      .from(documentCollectionItem)
      .where(inArray(documentCollectionItem.documentId, [...ids]))
      .orderBy(asc(documentCollectionItem.createdAt));
    for (const r of rows) found.set(r.document, [...(found.get(r.document) ?? []), r.collection]);
    return found;
  }

  /** The owner's collections among `ids`, or a 404 naming the first that isn't theirs. */
  private async ownCollections(owner: User, ids: readonly string[]): Promise<string[]> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    const rows = await this.db
      .select({ id: documentCollection.id })
      .from(documentCollection)
      .where(and(eq(documentCollection.ownerId, owner.id), inArray(documentCollection.id, unique)));
    if (rows.length !== unique.length) throw new NotFoundException({ code: "unknown-collection" });
    return unique;
  }

  /** Whether a collection is one of the library's. */
  private async inLibrary(id: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: documentCollection.id })
      .from(documentCollection)
      .where(and(eq(documentCollection.id, id), isNull(documentCollection.ownerId)));
    return Boolean(row);
  }

  /** A 404 unless the document is the owner's or the library's. */
  private async readable(owner: User, id: string): Promise<void> {
    const [row] = await this.db
      .select({ id: document.id })
      .from(document)
      .where(and(eq(document.id, id), readableBy(owner.id)));
    if (!row) throw new NotFoundException({ code: "unknown-document" });
  }

  /** A 404 unless the document is the owner's. */
  private async owned(owner: User, id: string): Promise<void> {
    const [row] = await this.db
      .select({ id: document.id })
      .from(document)
      .where(and(eq(document.id, id), eq(document.ownerId, owner.id)));
    if (!row) throw new NotFoundException({ code: "unknown-document" });
  }

  /**
   * Puts a document (already checked to be the owner's) in exactly these collections (already
   * checked to be the owner's): it joins the ones it isn't in and leaves the others.
   */
  private async placeIn(id: string, collections: readonly string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      const now = await tx
        .select({ collection: documentCollectionItem.collectionId })
        .from(documentCollectionItem)
        .where(eq(documentCollectionItem.documentId, id));
      const had = new Set(now.map((r) => r.collection));
      const leaving = [...had].filter((c) => !collections.includes(c));
      if (leaving.length > 0)
        await tx
          .delete(documentCollectionItem)
          .where(
            and(
              eq(documentCollectionItem.documentId, id),
              inArray(documentCollectionItem.collectionId, leaving),
            ),
          );
      const joining = collections.filter((c) => !had.has(c));
      if (joining.length > 0)
        await tx
          .insert(documentCollectionItem)
          .values(joining.map((collectionId) => ({ collectionId, documentId: id })));
    });
  }
}
