/**
 * The queue of the remote workers' jobs (`pdf_job`), and the work as one does it over HTTPS
 * (worker.controller.ts, book-designer.md §9): full builds, and, behind a finished one, its text
 * set mirrored (packages/book `MirrorJob`). A full build is queued `preparing`: the server's
 * `api-jobs` process writes its `book.json` (../prepare/prepare.ts) and makes it `waiting`. A
 * mirrored text uses the build's, so it's queued `waiting`, and taken only when no full build is.
 * Then:
 *
 * 1. `claim`: the next waiting job is locked to the worker, as a new attempt.
 * 2. It downloads the job's assets (`book.json`), says it has `started`, and sends a heartbeat
 *    every `HEARTBEAT_SECONDS` until it's done. A job whose heartbeat stops for `LEASE_SECONDS`
 *    goes back in the queue for any worker; after `MAX_ATTEMPTS` lost attempts it fails.
 * 3. `complete`: it reports the result and declares its files (name, size, SHA-256), and is given
 *    where to upload each and the chunk size. It sends each file in chunks of that size (the last
 *    one shorter), so no request is larger than a CDN in front of the app takes (Cloudflare:
 *    100 MB); `putChunk` keeps each one, and on a file's last chunk joins them into the file,
 *    hashing it as it goes.
 * 4. `uploaded`: every file declared has arrived with its size and hash, so the job is done; or
 *    the ones that haven't are named, to send again.
 *
 * Every call names the attempt it's for, and one that isn't the job's latest (a machine that slept
 * through losing its job) is refused, so a stale worker can't overwrite a newer build's files.
 * The queue side (`pgJobQueue`) is the `JobQueue` the release build service uses.
 */

import { createHash } from "node:crypto";
import { Readable, Transform } from "node:stream";
import {
  BUILD_FILES,
  type BuildFile,
  buildPrefix,
  type FullJob,
  type FullResult,
  MIRROR_FILES,
  type MirrorJob,
  type MirrorResult,
  REQUIRED_PDF_FILES,
} from "@scripturetips/book";
import { and, type Database, eq, pdfJob, pdfWorker, sql } from "@scripturetips/db";
import type { FileStore } from "@scripturetips/storage";
import type { JobQueue, JobState } from "../pdf-builds/settings.ts";
import { PREPARE_LEASE_SECONDS } from "../prepare/prepare.ts";
import type { WorkerRow } from "./registry.ts";
import { MAX_FILE_BYTES } from "./settings.ts";

export const HEARTBEAT_SECONDS = 30;
/** How long a claimed job is kept without a heartbeat. */
export const LEASE_SECONDS = 180;
export const MAX_ATTEMPTS = 3;
/** The files a full build uploads: its PDFs, and the Typst sources it was compiled from. */
export const UPLOADS = [
  "print.pdf",
  "cover.pdf",
  "read.pdf",
  "text.pdf",
  "text-read.pdf",
  "pages.json",
  "book.typ",
  "page.typ",
  "stamp.typ",
  "cover.typ",
  "booklets.typ",
] as const;
/** The files only some builds make: a saddle-stitched book's sheets. */
export const OPTIONAL_UPLOADS = ["booklets.pdf"] as const;
/** Every file a job may upload. */
export const ALL_UPLOADS = [...UPLOADS, ...OPTIONAL_UPLOADS, ...MIRROR_FILES] as const;

/** Each kind's files: what it reads, what it must upload, and what it may. */
const KINDS = {
  full: { assets: ["book.json"], required: UPLOADS, optional: OPTIONAL_UPLOADS },
  mirror: { assets: ["book.json", "pages.json"], required: MIRROR_FILES, optional: [] },
} as const;

type JobRow = typeof pdfJob.$inferSelect;

export interface DeclaredFile {
  readonly name: string;
  readonly size: number;
  readonly sha256: string;
}

/** A declared file as the job keeps it: with the chunk size it's uploaded in, fixed at `complete`. */
interface StoredFile extends DeclaredFile {
  readonly chunkBytes: number;
}

/** A file's upload: the chunks kept so far, or, once joined and checked, its size and hash. */
type Upload = { chunks: number[] } | { size: number; sha256: string };

/** Where a job's chunks are kept until they're joined (the attempt's own folder). */
const chunksPrefix = (id: string, attempt?: number) =>
  `worker-uploads/${id}/${attempt === undefined ? "" : `${attempt}/`}`;
const chunkKey = (id: string, attempt: number, name: string, index: number) =>
  `${chunksPrefix(id, attempt)}${name}/${String(index).padStart(5, "0")}`;

/** A refusal, as an HTTP status and an error code. */
export class JobRefused extends Error {
  constructor(
    readonly status: 404 | 409 | 413 | 422,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/**
 * Jobs whose worker went quiet: back in the queue, or failed after the last attempt; and jobs
 * whose preparation went quiet, failed (never tried again: what stopped it would again).
 */
async function reap(db: Database): Promise<void> {
  await db.execute(sql`
    UPDATE pdf_job SET state = 'failed', error = 'prepare-lost', finished_at = now()
    WHERE state = 'preparing' AND claimed_at IS NOT NULL
      AND heartbeat_at < now() - make_interval(secs => ${PREPARE_LEASE_SECONDS})`);
  await db.execute(sql`
    UPDATE pdf_job SET
      state = CASE WHEN attempt >= ${MAX_ATTEMPTS} THEN 'failed' ELSE 'waiting' END,
      error = CASE WHEN attempt >= ${MAX_ATTEMPTS} THEN 'worker-lost' ELSE error END,
      finished_at = CASE WHEN attempt >= ${MAX_ATTEMPTS} THEN now() ELSE finished_at END,
      worker_id = NULL
    WHERE state = 'active'
      AND heartbeat_at < now() - make_interval(secs => ${LEASE_SECONDS})`);
}

/**
 * A remote workers' queue in PostgreSQL, as the release build service uses it: a full build is
 * added to be prepared, a mirrored text to be taken; both are waiting (queued) until a worker has
 * them.
 */
function pgQueue<J extends { readonly releaseId: string }, R>(
  db: Database,
  kind: "full" | "mirror",
): JobQueue<J, R> {
  return {
    async add(id, job) {
      await db
        .insert(pdfJob)
        .values({
          id,
          kind,
          releaseId: job.releaseId,
          payload: job,
          state: kind === "full" ? "preparing" : "waiting",
        })
        .onConflictDoNothing();
    },
    async remove(id) {
      await db.delete(pdfJob).where(eq(pdfJob.id, id));
    },
    async state(id): Promise<JobState<R> | null> {
      await reap(db);
      const [row] = await db.select().from(pdfJob).where(eq(pdfJob.id, id));
      if (!row) return null;
      if (row.state === "completed") return { state: "completed", result: row.result as R };
      if (row.state === "failed") return { state: "failed", error: row.error ?? "failed" };
      if (row.state === "preparing") return { state: "waiting" };
      return { state: row.state as "waiting" | "active" };
    },
    async close() {},
  };
}

export const pgJobQueue = (db: Database): JobQueue<FullJob, FullResult> => pgQueue(db, "full");
export const pgMirrorQueue = (db: Database): JobQueue<MirrorJob, MirrorResult> =>
  pgQueue(db, "mirror");

const sha256 = /^[0-9a-f]{64}$/;

export class RemoteJobs {
  constructor(
    private readonly db: Database,
    private readonly store: FileStore,
    /** The app's book format (packages/book `bookFormat`): a worker with another gets no work. */
    private readonly format: string,
    /** The largest chunk a file is uploaded in (`WORKER_UPLOAD_CHUNK_MB`). */
    readonly chunkBytes: number,
  ) {}

  /**
   * The next waiting job, locked to the worker as a new attempt; null when there's none, or when
   * the worker's book format isn't the app's (it's of another release).
   */
  async claim(
    worker: WorkerRow,
    request: { format: string; version: string; kinds: readonly string[] },
  ): Promise<JobRow | null> {
    await this.db
      .update(pdfWorker)
      .set({ lastSeenAt: new Date(), format: request.format, version: request.version })
      .where(eq(pdfWorker.id, worker.id));
    const full = request.kinds.includes("full");
    const mirror = request.kinds.includes("mirror");
    if (request.format !== this.format || !(full || mirror)) return null;
    await reap(this.db);
    const rows = await this.db.execute<{ id: string }>(sql`
      UPDATE pdf_job SET
        state = 'active', worker_id = ${worker.id}, attempt = attempt + 1, claimed_at = now(),
        heartbeat_at = now(), started_at = NULL, files = NULL, uploaded = NULL, error = NULL
      WHERE id = (
        SELECT id FROM pdf_job
        WHERE state = 'waiting' AND ((kind = 'full' AND ${full}) OR (kind = 'mirror' AND ${mirror}))
        ORDER BY (kind <> 'full'), created_at FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING id`);
    const id = rows[0]?.id;
    if (!id) return null;
    // An earlier attempt's chunks, from a worker that went quiet while uploading.
    await this.store.removeAll(chunksPrefix(id));
    const [row] = await this.db.select().from(pdfJob).where(eq(pdfJob.id, id));
    return row ?? null;
  }

  /** The job's assets, with their sizes and hashes: what a worker downloads to build it. */
  async assets(row: JobRow): Promise<DeclaredFile[]> {
    const assets: DeclaredFile[] = [];
    for (const name of KINDS[row.kind].assets) {
      const file = await this.store.getStream(`${buildPrefix(row.releaseId)}${name}`);
      if (!file) throw new JobRefused(409, "assets-missing");
      const hash = createHash("sha256");
      for await (const chunk of file.body) hash.update(chunk as Uint8Array);
      assets.push({ name, size: file.size, sha256: hash.digest("hex") });
    }
    return assets;
  }

  /** One of the job's assets, to stream to the worker. */
  async asset(worker: WorkerRow, id: string, attempt: number, name: string) {
    const row = await this.mine(worker, id, attempt);
    if (!(KINDS[row.kind].assets as readonly string[]).includes(name))
      throw new JobRefused(404, "unknown-asset");
    const file = await this.store.getStream(`${buildPrefix(row.releaseId)}${name}`);
    if (!file) throw new JobRefused(409, "assets-missing");
    await this.beat(row);
    return file;
  }

  async started(worker: WorkerRow, id: string, attempt: number): Promise<void> {
    const row = await this.mine(worker, id, attempt);
    await this.db
      .update(pdfJob)
      .set({ startedAt: new Date(), heartbeatAt: new Date() })
      .where(eq(pdfJob.id, row.id));
  }

  async heartbeat(worker: WorkerRow, id: string, attempt: number): Promise<void> {
    await this.beat(await this.mine(worker, id, attempt));
  }

  async failed(worker: WorkerRow, id: string, attempt: number, error: string): Promise<void> {
    const row = await this.mine(worker, id, attempt);
    await this.db
      .update(pdfJob)
      .set({ state: "failed", error: error.slice(0, 500) || "failed", finishedAt: new Date() })
      .where(eq(pdfJob.id, row.id));
    await this.store.removeAll(chunksPrefix(row.id));
  }

  /**
   * The result and the files to come: each of its kind's required files, once, and any of its
   * optional ones (a full build's `UPLOADS` and `OPTIONAL_UPLOADS`), within the size limit.
   * Answers with the chunk size they're to be uploaded in.
   */
  async complete(
    worker: WorkerRow,
    id: string,
    attempt: number,
    result: FullResult | MirrorResult,
    files: readonly DeclaredFile[],
  ): Promise<number> {
    const row = await this.mine(worker, id, attempt);
    const kind = KINDS[row.kind];
    const expected: readonly string[] = kind.required;
    const allowed: readonly string[] = [...kind.required, ...kind.optional];
    const names = files.map((f) => f.name).sort();
    const bad = files.filter(
      (f) =>
        !allowed.includes(f.name) ||
        !Number.isInteger(f.size) ||
        f.size < 1 ||
        f.size > MAX_FILE_BYTES ||
        !sha256.test(f.sha256),
    );
    const required = names.filter((n) => expected.includes(n));
    if (
      bad.length > 0 ||
      new Set(names).size !== names.length ||
      required.join() !== [...expected].sort().join()
    )
      throw new JobRefused(422, "bad-files", { expected });
    const chunkBytes = this.chunkBytes;
    const stored: StoredFile[] = files.map((f) => ({ ...f, chunkBytes }));
    await this.db
      .update(pdfJob)
      .set({ result, files: stored, uploaded: {}, heartbeatAt: new Date() })
      .where(eq(pdfJob.id, row.id));
    return chunkBytes;
  }

  /**
   * Keeps chunk `index` of a declared file: `size` is the request's length, which must be the
   * chunk's (the file's chunk size, or what's left for the last). Chunk 0 starts the file again;
   * a chunk sent again replaces the one kept. When every chunk is kept, they're joined into the
   * file, hashed as they go: a file with another hash isn't recorded, and is to be sent again.
   */
  async putChunk(
    worker: WorkerRow,
    id: string,
    attempt: number,
    name: string,
    index: number,
    body: Readable,
    size: number,
  ): Promise<{ received: number; chunks: number; done: boolean }> {
    const row = await this.mine(worker, id, attempt);
    const declared = (row.files as StoredFile[] | null)?.find((f) => f.name === name);
    if (!declared) throw new JobRefused(404, "undeclared-file");
    const { chunkBytes } = declared;
    const chunks = Math.ceil(declared.size / chunkBytes);
    if (index >= chunks) throw new JobRefused(422, "unknown-chunk", { name, chunks });
    if (size > chunkBytes) throw new JobRefused(413, "chunk-too-large", { name, chunkBytes });
    const expected = Math.min(chunkBytes, declared.size - index * chunkBytes);
    if (size !== expected) throw new JobRefused(422, "wrong-size", { name, index, expected });
    await this.store.putStream(
      chunkKey(row.id, attempt, name, index),
      body,
      size,
      "application/octet-stream",
    );
    const got = ((row.uploaded ?? {}) as Record<string, Upload>)[name];
    const before = index > 0 && got && "chunks" in got ? got.chunks : [];
    const kept = [...new Set([...before, index])].sort((a, b) => a - b);
    if (kept.length < chunks) {
      await this.record(row.id, attempt, name, { chunks: kept });
      return { received: kept.length, chunks, done: false };
    }
    const digest = await this.join(row, attempt, declared, chunks);
    if (digest !== declared.sha256) {
      await this.record(row.id, attempt, name, { chunks: [] });
      throw new JobRefused(422, "wrong-hash", { name });
    }
    await this.record(row.id, attempt, name, { size: declared.size, sha256: digest });
    await this.store.removeAll(`${chunksPrefix(row.id, attempt)}${name}/`);
    return { received: kept.length, chunks, done: true };
  }

  /** Joins a file's chunks, in order, into the file in the store: its SHA-256. */
  private async join(row: JobRow, attempt: number, file: StoredFile, chunks: number) {
    const store = this.store;
    async function* parts() {
      for (let i = 0; i < chunks; i++) {
        const part = await store.getStream(chunkKey(row.id, attempt, file.name, i));
        if (!part) throw new JobRefused(422, "files-missing", { files: [file.name] });
        yield* part.body;
      }
    }
    const hash = createHash("sha256");
    const source = Readable.from(parts());
    const hashing = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        hash.update(chunk);
        done(null, chunk);
      },
    });
    source.on("error", (e) => hashing.destroy(e));
    source.pipe(hashing);
    const type = BUILD_FILES[file.name as BuildFile] ?? "application/octet-stream";
    await store.putStream(`${buildPrefix(row.releaseId)}${file.name}`, hashing, file.size, type);
    return hash.digest("hex");
  }

  /** Records how a file's upload stands, if the attempt is still the job's latest. */
  private async record(id: string, attempt: number, name: string, upload: Upload) {
    await this.db.execute(sql`
      UPDATE pdf_job SET
        uploaded = coalesce(uploaded, '{}'::jsonb) || jsonb_build_object(${name}::text, ${JSON.stringify(upload)}::jsonb),
        heartbeat_at = now()
      WHERE id = ${id} AND attempt = ${attempt}`);
  }

  /**
   * The job done, once every declared file has arrived as declared; otherwise the files to send
   * again. Compares what was recorded as each arrived, so it answers at once.
   */
  async uploaded(worker: WorkerRow, id: string, attempt: number): Promise<void> {
    const row = await this.mine(worker, id, attempt);
    const files = (row.files as DeclaredFile[] | null) ?? [];
    if (files.length === 0) throw new JobRefused(409, "not-completed");
    const got = (row.uploaded ?? {}) as Record<string, Upload>;
    const done = (f: DeclaredFile) => {
      const u = got[f.name];
      return !!u && "sha256" in u && u.size === f.size && u.sha256 === f.sha256;
    };
    const missing = files.filter((f) => !done(f)).map((f) => f.name);
    if (missing.length > 0) throw new JobRefused(422, "files-missing", { files: missing });
    const needed: readonly string[] = row.kind === "full" ? REQUIRED_PDF_FILES : MIRROR_FILES;
    if (!needed.every((f) => files.some((d) => d.name === f && done(d))))
      throw new JobRefused(422, "files-missing");
    await this.db
      .update(pdfJob)
      .set({ state: "completed", finishedAt: new Date() })
      .where(and(eq(pdfJob.id, row.id), eq(pdfJob.attempt, attempt)));
    await this.store.removeAll(chunksPrefix(row.id));
  }

  /** The job, if it's this worker's current attempt and still being worked on. */
  private async mine(worker: WorkerRow, id: string, attempt: number): Promise<JobRow> {
    const [row] = await this.db.select().from(pdfJob).where(eq(pdfJob.id, id));
    if (!row) throw new JobRefused(404, "unknown-job");
    if (row.state !== "active" || row.workerId !== worker.id || row.attempt !== attempt)
      throw new JobRefused(409, "job-not-yours");
    return row;
  }

  private async beat(row: JobRow): Promise<void> {
    await this.db.update(pdfJob).set({ heartbeatAt: new Date() }).where(eq(pdfJob.id, row.id));
  }
}
