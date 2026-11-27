/**
 * The PDF worker (book-designer.md §9): takes jobs from the three queues on Valkey (full builds,
 * previews and boost previews), one at a time from each, so a long full build doesn't hold up a
 * preview, and renders them with Typst. Runs in its own container, with Typst and the fonts
 * (infra/docker/pdf-worker).
 *
 * Environment: `VALKEY_URL`, `FONT_PATH` (default /fonts), `TYPST_JOBS` and
 * `TYPST_TIMEOUT_SECONDS` (./settings.ts), and the file store's `STORAGE_*` (packages/storage).
 * While Valkey answers, it touches `HEARTBEAT_FILE` for the container's health check.
 */

import { writeFile } from "node:fs/promises";
import {
  type FullJob,
  type FullResult,
  PDF_QUEUES,
  type PreviewJob,
  type PreviewResult,
} from "@scripturetips/book";
import { s3Store, settingsFromEnv } from "@scripturetips/storage";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { buildFull, buildPreview } from "./build.ts";
import { HEARTBEAT_EVERY, HEARTBEAT_FILE, renderSettings } from "./settings.ts";

const valkeyUrl = process.env["VALKEY_URL"];
if (!valkeyUrl) throw new Error("VALKEY_URL is not set");
const store = s3Store(settingsFromEnv());
const settings = renderSettings(process.env);
const connection = () => new Redis(valkeyUrl, { maxRetriesPerRequest: null });

// The health check: touched while Valkey answers, so a worker cut off from its queues goes stale.
const heartbeat = connection();
const beat = () =>
  heartbeat
    .ping()
    .then(() => writeFile(HEARTBEAT_FILE, new Date().toISOString()))
    .catch((error) => console.error("heartbeat:", error));
void beat();
const beating = setInterval(beat, HEARTBEAT_EVERY);
const seconds = (started: number) => ((performance.now() - started) / 1000).toFixed(1);

const workers = [
  // A whole Bible takes a few minutes and most of a CPU: one at a time.
  new Worker<FullJob, FullResult>(
    PDF_QUEUES.full,
    async (job) => {
      const started = performance.now();
      const result = await buildFull(job.data, store, settings);
      console.log(`full ${job.data.checkpointId}: ${result.pages} pages in ${seconds(started)} s`);
      return result;
    },
    { connection: connection(), concurrency: 1, lockDuration: 60_000 },
  ),
  ...(["preview", "boost"] as const).map(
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
  ),
];
for (const worker of workers)
  worker.on("failed", (job, error) => console.error(`job ${job?.id} failed:`, error));
console.log(`pdf-worker: waiting for jobs on ${Object.values(PDF_QUEUES).join(", ")}`);

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, async () => {
    clearInterval(beating);
    await Promise.all(workers.map((w) => w.close()));
    process.exit(0);
  });
