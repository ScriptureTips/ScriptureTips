/**
 * Loads ScriptureTips' library (domain-model §8.1): the default pictures, as documents and
 * document collections with no owner, which everyone can place and no one can change. The files
 * come from `source-texts/`, each checked against its recorded SHA-256. Safe to run again: what's
 * loaded already is brought up to date, never stored twice. Nothing is ever deleted.
 */

// cspell:words Watercolour
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { DOCUMENT_TYPES, documentJobId } from "@scripturetips/book";
import {
  and,
  type Database,
  document,
  documentCollection,
  documentCollectionItem,
  eq,
  isNull,
  storedFile,
} from "@scripturetips/db";
import { thumbnailKey } from "../documents/documents.service.ts";
import type { BuildSettings } from "../pdf-builds/settings.ts";
import { type CollectionKey, PICTURES } from "./pictures.ts";

/** The library's collections: their titles (UI strings, New Zealand English) and their terms. */
export const COLLECTIONS: Readonly<
  Record<
    CollectionKey,
    {
      readonly title: string;
      readonly rights: "public_domain" | "licensed";
      readonly license: string | null;
      /** Printed on every page that places one of these, where the license asks for it. */
      readonly credit: string | null;
    }
  >
> = {
  watercolors: {
    title: "Watercolour illustrations",
    rights: "public_domain",
    license: null,
    credit: null,
  },
  "maps-atlas": {
    title: "Maps: Bible Mapper Atlas",
    rights: "licensed",
    license: "Non-commercial use only (BibleMapper)",
    credit: "Map © David P. Barrett, biblemapper.com",
  },
  "maps-jr": {
    title: "Maps: Bible Mapper, Jr.",
    rights: "licensed",
    license: "Non-commercial use only (BibleMapper)",
    credit: "Map © David P. Barrett, biblemapper.com",
  },
};

export interface Loaded {
  /** Pictures stored for the first time. */
  readonly added: number;
  /** Pictures there already, brought up to date. */
  readonly kept: number;
  /** Files not found, or not the ones recorded: left out. */
  readonly problems: readonly string[];
}

async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function collectionId(db: Database, title: string): Promise<string> {
  const [had] = await db
    .select({ id: documentCollection.id })
    .from(documentCollection)
    .where(and(isNull(documentCollection.ownerId), eq(documentCollection.title, title)));
  if (had) return had.id;
  const [made] = await db
    .insert(documentCollection)
    .values({ title })
    .returning({ id: documentCollection.id });
  if (!made) throw new Error(`the collection ${title} was not saved`);
  return made.id;
}

export async function loadLibrary(
  { db, builds }: { db: Database; builds: Pick<BuildSettings, "store" | "queues"> },
  root: string,
  pictures: typeof PICTURES = PICTURES,
  log: (line: string) => void = () => {},
): Promise<Loaded> {
  let added = 0;
  let kept = 0;
  const problems: string[] = [];
  const collections = new Map<CollectionKey, string>();
  for (const [collection, path, hash, title] of pictures) {
    const full = join(root, path);
    const size = await stat(full).then(
      (s) => s.size,
      () => null,
    );
    if (size === null || (await sha256(full)) !== hash) {
      problems.push(`${path}: ${size === null ? "not found" : "not the recorded file"}`);
      continue;
    }
    const { title: collectionTitle, ...terms } = COLLECTIONS[collection];
    let into = collections.get(collection);
    if (!into) {
      into = await collectionId(db, collectionTitle);
      collections.set(collection, into);
    }

    // The stored file, by a key made of its hash: one for each of the library's files.
    const key = `library/${hash}`;
    const type = extname(path).toLowerCase() === ".png" ? "png" : "jpeg";
    let [file] = await db.select().from(storedFile).where(eq(storedFile.key, key));
    const stored = !file;
    if (!file) {
      await builds.store.putStream(key, createReadStream(full), size, DOCUMENT_TYPES[type]);
      [file] = await db
        .insert(storedFile)
        .values({ key, sha256: hash, type, size, fileName: basename(path) })
        .returning();
      if (!file) throw new Error(`${path} was not saved`);
    }
    // Queued while unread, so a run that stopped between storing and queuing is put right; one the
    // worker couldn't read is tried again, its finished job removed first.
    if (file.status === "unreadable") {
      await builds.queues.document.remove(documentJobId(file.id)).catch(() => {});
      await db
        .update(storedFile)
        .set({ status: "pending", reason: null })
        .where(eq(storedFile.id, file.id));
    }
    if (file.status !== "ready")
      await builds.queues.document.add(documentJobId(file.id), {
        key,
        type,
        thumbnailKey: thumbnailKey(key),
      });

    const details = { title, ...terms };
    let [doc] = await db
      .select({ id: document.id })
      .from(document)
      .where(and(isNull(document.ownerId), eq(document.fileId, file.id)));
    if (doc)
      await db
        .update(document)
        .set({ ...details, updatedAt: new Date() })
        .where(eq(document.id, doc.id));
    else
      [doc] = await db
        .insert(document)
        .values({ fileId: file.id, ...details })
        .returning({ id: document.id });
    if (!doc) throw new Error(`${path} was not saved`);
    await db
      .insert(documentCollectionItem)
      .values({ collectionId: into, documentId: doc.id })
      .onConflictDoNothing();
    if (stored) added += 1;
    else kept += 1;
    if ((added + kept) % 25 === 0) log(`${added + kept} of ${pictures.length}…`);
  }
  return { added, kept, problems };
}
