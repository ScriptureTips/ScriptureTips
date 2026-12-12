import {
  type ArrangeJob,
  type ArrangeResult,
  type DocumentJob,
  type DocumentPageJob,
  type DocumentPageResult,
  type DocumentResult,
  type FlipJob,
  type FlipResult,
  type FullJob,
  type FullResult,
  type MirrorJob,
  type MirrorResult,
  PDF_QUEUES,
  type PreviewJob,
  type PreviewResult,
  type ThumbnailJob,
  type ThumbnailResult,
} from "@scripturetips/book";
import { type FileStore, s3Store, settingsFromEnv } from "@scripturetips/storage";
import { Queue } from "bullmq";
import { Redis } from "ioredis";

/** Where a queued job stands; null when the queue no longer has it. */
export type JobState<R> =
  | { readonly state: "waiting" | "active" }
  | { readonly state: "completed"; readonly result: R }
  | { readonly state: "failed"; readonly error: string };

/** One of the PDF queues: BullMQ on Valkey in the stack, memory in tests. */
export interface JobQueue<J, R> {
  /** Queues a job. Does nothing while the queue still holds a job with that ID (`remove`). */
  add(id: string, job: J): Promise<void>;
  /** Forgets a finished or waiting job, so that it can be queued again. */
  remove(id: string): Promise<void>;
  state(id: string): Promise<JobState<R> | null>;
  close(): Promise<void>;
}

/**
 * The queues (book-designer.md §9): full builds, previews, quick previews, the user's documents
 * (read, and a thumbnail made: domain-model §8.1), and built prints arranged again (§6.6).
 */
export interface PdfQueues {
  readonly full: JobQueue<FullJob, FullResult>;
  /** A built text set mirrored (§6.6), by the remote workers too. */
  readonly mirror: JobQueue<MirrorJob, MirrorResult>;
  readonly preview: JobQueue<PreviewJob, PreviewResult>;
  readonly boost: JobQueue<PreviewJob, PreviewResult>;
  readonly document: JobQueue<DocumentJob, DocumentResult>;
  readonly arrange: JobQueue<ArrangeJob, ArrangeResult>;
  readonly flip: JobQueue<FlipJob, FlipResult>;
  readonly documentPage: JobQueue<DocumentPageJob, DocumentPageResult>;
  readonly thumbnail: JobQueue<ThumbnailJob, ThumbnailResult>;
}

/** What PDF builds need besides the database. Tests pass their own (memory store and queues). */
export interface BuildSettings {
  readonly store: FileStore;
  readonly queues: PdfQueues;
  /** Full builds a user may ask for in 24 hours (vision §7.1, fair use); previews don't count. */
  readonly dailyLimit: number;
}

// A finished job is kept long enough for the API to read its result, then removed.
const KEEP = { age: 7 * 24 * 60 * 60 };

function bullmqQueue<J, R>(name: string, url: string): JobQueue<J, R> {
  const connection = new Redis(url, { maxRetriesPerRequest: null });
  const queue = new Queue(name, { connection });
  return {
    async add(id, job) {
      await queue.add("job", job, {
        jobId: id,
        attempts: 1,
        removeOnComplete: KEEP,
        removeOnFail: KEEP,
      });
    },
    async remove(id) {
      await queue.remove(id);
    },
    async state(id) {
      // The state first, then the job: a job read before it finished has no result yet, and
      // asking its state after it finished said "completed" with a result of null. The worker
      // sets the result and the state together, so a job read after it finished has both.
      const state = await queue.getJobState(id);
      if (state === "unknown") return null;
      if (state !== "completed" && state !== "failed")
        return { state: state === "active" ? "active" : "waiting" };
      const job = await queue.getJob(id);
      if (!job) return null;
      return state === "completed"
        ? { state, result: job.returnvalue as R }
        : { state, error: job.failedReason };
    },
    async close() {
      await queue.close();
      // BullMQ leaves a connection it was given open.
      await connection.quit().catch(() => {});
    },
  };
}

/** A queue in memory, for tests: `finish` and `fail` play the worker's part. */
export function memoryQueue<J, R>() {
  const jobs = new Map<string, JobState<R>>();
  const added: { id: string; job: J }[] = [];
  const queue: JobQueue<J, R> & {
    readonly jobs: ReadonlyMap<string, JobState<R>>;
    /** The jobs queued, in order. */
    readonly added: readonly { id: string; job: J }[];
    start(id: string): void;
    finish(id: string, result: R): void;
    fail(id: string, error: string): void;
    lose(id: string): void;
  } = {
    jobs,
    added,
    async add(id, job) {
      // As BullMQ does with a job ID it holds.
      if (jobs.has(id)) return;
      added.push({ id, job });
      jobs.set(id, { state: "waiting" });
    },
    async remove(id) {
      jobs.delete(id);
    },
    async state(id) {
      return jobs.get(id) ?? null;
    },
    async close() {},
    start: (id) => jobs.set(id, { state: "active" }),
    finish: (id, result) => jobs.set(id, { state: "completed", result }),
    fail: (id, error) => jobs.set(id, { state: "failed", error }),
    lose: (id) => jobs.delete(id),
  };
  return queue;
}

/** The queues in memory, for tests. */
export function memoryQueues() {
  return {
    full: memoryQueue<FullJob, FullResult>(),
    mirror: memoryQueue<MirrorJob, MirrorResult>(),
    preview: memoryQueue<PreviewJob, PreviewResult>(),
    boost: memoryQueue<PreviewJob, PreviewResult>(),
    document: memoryQueue<DocumentJob, DocumentResult>(),
    arrange: memoryQueue<ArrangeJob, ArrangeResult>(),
    flip: memoryQueue<FlipJob, FlipResult>(),
    documentPage: memoryQueue<DocumentPageJob, DocumentPageResult>(),
    thumbnail: memoryQueue<ThumbnailJob, ThumbnailResult>(),
  };
}

/**
 * From the environment: `VALKEY_URL`, the file store's `STORAGE_*` (packages/storage), and
 * `PDF_DAILY_BUILDS` (optional, default 10). Previews are queued in Valkey; full builds in the
 * queue given, the database's (`pgJobQueue`, apps/api/src/workers), for remote workers.
 */
export function buildSettingsFromEnv(
  full: JobQueue<FullJob, FullResult>,
  mirror: JobQueue<MirrorJob, MirrorResult>,
): BuildSettings {
  const url = process.env["VALKEY_URL"];
  if (!url) throw new Error("VALKEY_URL isn't set (compose.yaml sets it for development)");
  return {
    store: s3Store(settingsFromEnv()),
    queues: {
      full,
      mirror,
      preview: bullmqQueue(PDF_QUEUES.preview, url),
      boost: bullmqQueue(PDF_QUEUES.boost, url),
      document: bullmqQueue(PDF_QUEUES.document, url),
      arrange: bullmqQueue(PDF_QUEUES.arrange, url),
      flip: bullmqQueue(PDF_QUEUES.flip, url),
      documentPage: bullmqQueue(PDF_QUEUES.documentPage, url),
      thumbnail: bullmqQueue(PDF_QUEUES.thumbnail, url),
    },
    dailyLimit: Number(process.env["PDF_DAILY_BUILDS"] ?? 10),
  };
}
