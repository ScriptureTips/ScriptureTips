/**
 * The worker in queues mode (./main.ts): previews, quick previews, the users' documents (read,
 * and a thumbnail made) and built prints arranged again (book-designer.md §6.6), from Valkey, one
 * at a time from each, read from and written to the file store. Full builds are queued in the app's database for remote workers instead (./remote.ts).
 */

import {
  type ArrangeJob,
  type ArrangeResult,
  type DocumentJob,
  type DocumentPageJob,
  type DocumentPageResult,
  type DocumentResult,
  type FlipJob,
  type FlipResult,
  PDF_QUEUES,
  type PreviewJob,
  type PreviewResult,
  type ThumbnailJob,
  type ThumbnailResult,
} from "@scripturetips/book";
import { s3Store, settingsFromEnv } from "@scripturetips/storage";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { buildArranged, buildFlip, buildPreview, buildThumbnail } from "./build.ts";
import { buildDocumentPage, readDocument } from "./document.ts";
import type { RenderSettings } from "./render.ts";
import { HEARTBEAT_EVERY } from "./settings.ts";

export async function runQueues(settings: RenderSettings, touch: () => Promise<void>) {
  const valkeyUrl = process.env["VALKEY_URL"];
  if (!valkeyUrl)
    throw new Error("VALKEY_URL is not set (or set PDF_WORKER_APP_URL for remote mode)");
  const store = s3Store(settingsFromEnv());
  const connection = () => new Redis(valkeyUrl, { maxRetriesPerRequest: null });

  // The health check: touched while Valkey answers, so a worker cut off from its queues goes stale.
  const heartbeat = connection();
  const beat = () =>
    heartbeat
      .ping()
      .then(touch)
      .catch((error) => console.error("heartbeat:", error));
  void beat();
  const beating = setInterval(beat, HEARTBEAT_EVERY);
  const seconds = (started: number) => ((performance.now() - started) / 1000).toFixed(1);

  const kinds = ["preview", "boost"] as const;
  const workers = kinds.map(
    (kind) =>
      new Worker<PreviewJob, PreviewResult>(
        PDF_QUEUES[kind],
        async (job) => {
          const started = performance.now();
          const result = await buildPreview(job.data, store, settings);
          console.log(`${kind} ${job.id}: ${result.images} pages in ${seconds(started)} s`);
          return result;
        },
        { connection: connection(), concurrency: 1, lockDuration: 60_000 },
      ),
  );
  // A document's own queue, so a thumbnail never waits behind a whole book's preview.
  const documents = new Worker<DocumentJob, DocumentResult>(
    PDF_QUEUES.document,
    async (job) => {
      const started = performance.now();
      const result = await readDocument(job.data, store, settings);
      console.log(
        `document ${job.id}: ${result.ok ? `${result.pages} pages` : result.reason} in ${seconds(started)} s`,
      );
      return result;
    },
    { connection: connection(), concurrency: 1, lockDuration: 60_000 },
  );
  // Arranging a built print again (book-designer.md §6.6): its own queue, beside the previews.
  const arrange = new Worker<ArrangeJob, ArrangeResult>(
    PDF_QUEUES.arrange,
    async (job) => {
      const started = performance.now();
      const result = await buildArranged(job.data, store, settings);
      console.log(`arrange ${job.id}: ${result.pages} pages in ${seconds(started)} s`);
      return result;
    },
    { connection: connection(), concurrency: 1, lockDuration: 300_000 },
  );
  // Page images of a built text, to flip through before arranging (book-designer.md §6.6).
  const flip = new Worker<FlipJob, FlipResult>(
    PDF_QUEUES.flip,
    async (job) => {
      const started = performance.now();
      const result = await buildFlip(job.data, store);
      console.log(`flip ${job.id}: ${result.images} pages in ${seconds(started)} s`);
      return result;
    },
    { connection: connection(), concurrency: 1, lockDuration: 60_000 },
  );
  // One page of a PDF document as an image, for a picture page's preview.
  const documentPages = new Worker<DocumentPageJob, DocumentPageResult>(
    PDF_QUEUES.documentPage,
    async (job) => {
      const started = performance.now();
      const result = await buildDocumentPage(job.data, store);
      console.log(`document-page ${job.id}: page ${result.page} in ${seconds(started)} s`);
      return result;
    },
    { connection: connection(), concurrency: 1, lockDuration: 60_000 },
  );
  // Picture pages' thumbnails, for the workspace's cards.
  const thumbnails = new Worker<ThumbnailJob, ThumbnailResult>(
    PDF_QUEUES.thumbnail,
    async (job) => {
      const started = performance.now();
      const result = await buildThumbnail(job.data, store, settings);
      console.log(`thumbnail ${job.id}: in ${seconds(started)} s`);
      return result;
    },
    { connection: connection(), concurrency: 1, lockDuration: 60_000 },
  );
  const all = [...workers, documents, arrange, flip, documentPages, thumbnails];
  for (const worker of all)
    worker.on("failed", (job, error) => console.error(`job ${job?.id} failed:`, error));
  console.log(
    `pdf-worker: waiting for jobs on ${[...kinds.map((k) => PDF_QUEUES[k]), PDF_QUEUES.document, PDF_QUEUES.arrange, PDF_QUEUES.flip, PDF_QUEUES.documentPage, PDF_QUEUES.thumbnail].join(", ")}`,
  );

  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.on(signal, async () => {
      clearInterval(beating);
      await Promise.all(all.map((w) => w.close()));
      process.exit(0);
    });
}
