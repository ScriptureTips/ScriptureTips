/**
 * Preparing full builds on the server (book-designer.md §9): a full build is queued as
 * `preparing` when the user asks for it, and answered at once; this, in its own process
 * (`main.ts`, the `api-jobs` service), writes the checkpoint's book description (`book.json`) and
 * hands the job on as `waiting`, for a remote worker to build (apps/api/src/workers).
 *
 * The description is made one Bible book at a time, read from the database a book at a time, so
 * memory holds one book's description, never a whole Bible's (some 230 MB, more than the server's
 * API had). Licenses aren't checked again here: a release is refused when it's made if they don't
 * allow its content.
 *
 * Kept free of Nest and of `../workers/jobs.ts`, so it runs from source in development as well.
 */

import { Readable } from "node:stream";
import {
  BUILD_FILES,
  bookOrder,
  checkpointPrefix,
  describeCompilationJson,
  type LayoutSettings,
  layoutSettings,
  type PrintSettings,
  printsBook,
  type SourceBook,
  type SourceVerse,
  withPrint,
} from "@scripturetips/book";
import {
  and,
  asc,
  type Database,
  editionRelease,
  editionReleaseChapter,
  eq,
  releaseCheckpoint,
  sql,
} from "@scripturetips/db";
import type { FileStore } from "@scripturetips/storage";
import { chosenBooks, credited, noteSources } from "../pdf-builds/release-content.ts";
import type { ReleaseContent } from "../pdf-builds/releases.service.ts";

/** How long a job being prepared may go without a sign of life before it's failed. */
export const PREPARE_LEASE_SECONDS = 300;

/**
 * Writes the checkpoint's `book.json`: its release's content, whole, in its settings. `beat` is
 * called after each Bible book.
 */
export async function prepareBook(
  db: Database,
  store: FileStore,
  checkpointId: string,
  beat: () => Promise<void> = async () => {},
): Promise<void> {
  const [found] = await db
    .select({
      settings: releaseCheckpoint.settings,
      print: releaseCheckpoint.print,
      release: editionRelease,
    })
    .from(releaseCheckpoint)
    .innerJoin(editionRelease, eq(editionRelease.id, releaseCheckpoint.releaseId))
    .where(eq(releaseCheckpoint.id, checkpointId));
  if (!found) throw new Error("unknown-checkpoint");
  const content = found.release.content as ReleaseContent;
  const releaseId = found.release.id;
  // Its print settings, where it has its own, over the settings' (they're changed on the checkpoint).
  const layout = layoutSettings(found.settings as LayoutSettings);
  // What it prints of the release (book-designer.md §8, the Content tool): as its previews do,
  // in the order chosen.
  const notes = await noteSources(db, found.release);
  async function* books(): AsyncGenerator<SourceBook> {
    for (const osis of bookOrder(
      layout.content,
      content.contents.map((b) => b.osis),
    )) {
      if (!printsBook(layout.content, osis)) continue;
      const rows = await db
        .select({ chapter: editionReleaseChapter.chapter, verses: editionReleaseChapter.verses })
        .from(editionReleaseChapter)
        .where(
          and(eq(editionReleaseChapter.releaseId, releaseId), eq(editionReleaseChapter.book, osis)),
        )
        .orderBy(asc(editionReleaseChapter.position));
      if (rows.length === 0) continue;
      const [book] = chosenBooks(
        [
          {
            osis,
            chapters: rows.map((r) => ({ chapter: r.chapter, verses: r.verses as SourceVerse[] })),
          },
        ],
        content,
        layout.content,
      );
      if (book) yield book;
      await beat();
    }
  }
  // The pieces as bytes, outside the JavaScript heap: some 30 MB for a whole Bible.
  const pieces: Buffer[] = [];
  let size = 0;
  const pieceOf = describeCompilationJson(
    {
      ...layout,
      format: found.print ? withPrint(layout.format, found.print as PrintSettings) : layout.format,
      parts: "whole",
      title: content.title,
      subtitle: content.abbreviation,
      attributions: credited(content.attributions, notes, layout.content),
    },
    books(),
  );
  for await (const piece of pieceOf) {
    const bytes = Buffer.from(piece);
    pieces.push(bytes);
    size += bytes.byteLength;
  }
  await store.putStream(
    `${checkpointPrefix(checkpointId)}book.json`,
    Readable.from(pieces),
    size,
    BUILD_FILES["book.json"],
  );
}

/**
 * Prepares the next job waiting to be: its `book.json`, then the job handed on as `waiting`.
 * What happened: `idle` when there was none. A job that fails is failed with its error, never
 * tried again (one that brings the process down would only do so again).
 */
export async function prepareNext(
  db: Database,
  store: FileStore,
  log: (line: string) => void = console.log,
): Promise<"idle" | "prepared" | "failed" | "gone"> {
  const rows = await db.execute<{ id: string; checkpoint_id: string }>(sql`
    UPDATE pdf_job SET claimed_at = now(), heartbeat_at = now()
    WHERE id = (
      SELECT id FROM pdf_job WHERE state = 'preparing' AND claimed_at IS NULL
      ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
    RETURNING id, checkpoint_id`);
  const job = rows[0];
  if (!job) return "idle";
  const started = performance.now();
  const beat = async () => {
    await db.execute(sql`
      UPDATE pdf_job SET heartbeat_at = now() WHERE id = ${job.id} AND state = 'preparing'`);
  };
  try {
    await prepareBook(db, store, job.checkpoint_id, beat);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.execute(sql`
      UPDATE pdf_job SET state = 'failed', error = ${`prepare: ${message}`.slice(0, 500)},
        finished_at = now()
      WHERE id = ${job.id} AND state = 'preparing'`);
    log(`prepare ${job.id}: failed: ${message}`);
    return "failed";
  }
  const handed = await db.execute<{ id: string }>(sql`
    UPDATE pdf_job SET state = 'waiting', claimed_at = NULL, heartbeat_at = NULL
    WHERE id = ${job.id} AND state = 'preparing'
    RETURNING id`);
  if (handed.length === 0) {
    // Deleted with its checkpoint, or failed for going quiet, while it was prepared.
    await store.removeAll(`${checkpointPrefix(job.checkpoint_id)}book.json`);
    log(`prepare ${job.id}: gone before it was ready: dropped`);
    return "gone";
  }
  log(`prepare ${job.id}: book.json in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  return "prepared";
}
