/**
 * The PDF worker (book-designer.md §9), in one of two modes, rendering with Typst in its own
 * container (infra/docker/pdf-worker) or on any machine with Typst and the fonts:
 *
 * - **Remote** (`PDF_WORKER_APP_URL` set): takes full builds from the app over HTTPS with its
 *   token (./remote.ts). Needs nothing else: no Valkey, no file store. Runs on any host, such as an
 *   on-demand cloud instance (infra/deploy/README.md, "Remote PDF workers").
 * - **Queues** (otherwise): takes previews and quick previews from Valkey, one at a time from
 *   each, reading and writing the file store. Runs beside the app. Environment: `VALKEY_URL` and
 *   the file store's `STORAGE_*` (packages/storage).
 *
 * Both: `FONT_PATH` (default /fonts), `TYPST_JOBS` and `TYPST_TIMEOUT_SECONDS` (./settings.ts).
 * While the app or Valkey answers, it touches `HEARTBEAT_FILE` for the container's health check.
 */

import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { bookFormat } from "@scripturetips/book/format";
import { buildFull, buildMirror } from "./build.ts";
import { RemoteWorker, remoteSettings } from "./remote.ts";
import { HEARTBEAT_FILE, renderSettings } from "./settings.ts";

const settings = renderSettings(process.env);
const touch = () =>
  writeFile(HEARTBEAT_FILE, new Date().toISOString()).catch((error) =>
    console.error("heartbeat:", error),
  );
const remote = remoteSettings(process.env, bookFormat(), (path) => readFileSync(path, "utf8"));

if (remote) {
  const stop = new AbortController();
  const worker = new RemoteWorker(remote, settings, {
    fetch,
    build: buildFull,
    mirror: buildMirror,
    log: (line) => console.log(line),
    alive: () => void touch(),
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.on(signal, () => {
      // A build in hand is dropped: the app gives it to the next worker once its heartbeat stops.
      stop.abort();
      process.exit(0);
    });
  await worker.run(stop.signal);
} else {
  const { runQueues } = await import("./queues.ts");
  await runQueues(settings, touch);
}
