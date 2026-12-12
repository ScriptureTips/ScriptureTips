/**
 * The worker in remote mode (book-designer.md §9, apps/api/src/workers): on any machine, it asks
 * the app for work every `PDF_WORKER_POLL_SECONDS`, over HTTPS with its token (a full build, or a
 * built text to set mirrored), and does it:
 *
 * 1. claims the next job (204: nothing to do, so it waits);
 * 2. downloads its assets, checking each one's size and SHA-256, and says it has started;
 * 3. builds it, sending a heartbeat every so often; if the app answers that the job isn't its
 *    own any more (404, 409: it went quiet too long and another worker has it), Typst is stopped
 *    and the job dropped;
 * 4. completes it, declaring its files' sizes and hashes, uploads each where it's told in chunks
 *    of the size the app gives (so each request passes a CDN's body limit, such as Cloudflare's
 *    100 MB), and says they're uploaded; the app checks them and acks, or names files to send
 *    again. A chunk whose request fails on the network is sent again, twice.
 *
 * Paths in the app's answers are resolved against `PDF_WORKER_APP_URL`, and the token is sent
 * nowhere else. No Valkey and no file store: the app is all it talks to.
 */

import { createHash } from "node:crypto";
import {
  buildPrefix,
  type FullJob,
  type FullResult,
  MIRROR_FILES,
  type MirrorJob,
  type MirrorResult,
} from "@scripturetips/book";
import { type FileStore, memoryStore } from "@scripturetips/storage";
import type { RenderSettings } from "./render.ts";

/**
 * The files a full build uploads (apps/api/src/workers/jobs.ts `UPLOADS`), and those only some
 * make (`OPTIONAL_UPLOADS`: a saddle-stitched book's sheets).
 */
const UPLOADS = [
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
const OPTIONAL_UPLOADS = ["booklets.pdf"] as const;

export interface RemoteSettings {
  readonly appUrl: URL;
  readonly token: string;
  readonly pollSeconds: number;
  /** The worker's book format and release, which the app checks before giving it work. */
  readonly format: string;
  readonly version: string;
}

export interface Claimed {
  readonly job: {
    readonly id: string;
    readonly kind: string;
    readonly attempt: number;
    readonly releaseId: string;
    /** A mirrored text's: the mm the inner margin was widened by when the text was set. */
    readonly innerExtra?: number;
  };
  readonly heartbeatSeconds: number;
  readonly assets: readonly { name: string; url: string; size: number; sha256: string }[];
  readonly urls: Readonly<
    Record<"started" | "heartbeat" | "failed" | "complete" | "uploaded", string>
  >;
}

/** What the loop is given: how to build, talk and tell. Tests pass their own. */
export interface RemoteDeps {
  readonly fetch: typeof fetch;
  readonly build: (job: FullJob, store: FileStore, settings: RenderSettings) => Promise<FullResult>;
  readonly mirror: (
    job: MirrorJob,
    store: FileStore,
    settings: RenderSettings,
  ) => Promise<MirrorResult>;
  readonly log: (line: string) => void;
  /** Called whenever the app answers: the health check's heartbeat. */
  readonly alive: () => void;
}

/** The job isn't this worker's any more: stop and drop it. */
class JobLost extends Error {}

const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/;

/**
 * Settings from the environment: `PDF_WORKER_APP_URL` (https, or http for a loopback address or
 * with `PDF_WORKER_ALLOW_HTTP=true` on a private network), `PDF_WORKER_TOKEN` or
 * `PDF_WORKER_TOKEN_FILE`, `PDF_WORKER_POLL_SECONDS` (default 60) and `PDF_WORKER_VERSION`.
 */
export function remoteSettings(
  env: Record<string, string | undefined>,
  format: string,
  readFile: (path: string) => string,
): RemoteSettings | null {
  const url = env["PDF_WORKER_APP_URL"];
  if (!url) return null;
  const appUrl = new URL(url);
  if (
    appUrl.protocol !== "https:" &&
    !(
      appUrl.protocol === "http:" &&
      (LOOPBACK.test(appUrl.hostname) || env["PDF_WORKER_ALLOW_HTTP"] === "true")
    )
  )
    throw new Error(
      "PDF_WORKER_APP_URL must be https (http only for a loopback address, or with PDF_WORKER_ALLOW_HTTP=true)",
    );
  const file = env["PDF_WORKER_TOKEN_FILE"];
  const token = (env["PDF_WORKER_TOKEN"] || (file ? readFile(file) : "")).trim();
  if (!token)
    throw new Error("Set PDF_WORKER_TOKEN or PDF_WORKER_TOKEN_FILE to the worker's token");
  const poll = Number(env["PDF_WORKER_POLL_SECONDS"] || 60);
  if (!Number.isInteger(poll) || poll < 1)
    throw new Error("PDF_WORKER_POLL_SECONDS must be a whole number above 0");
  return {
    appUrl,
    token,
    pollSeconds: poll,
    format,
    version: env["PDF_WORKER_VERSION"] || "unknown",
  };
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/**
 * A response's body for the log: the app's JSON error as it is, anything else (a proxy's HTML
 * error page, which can carry the worker's own IP address) cut to its first line, at most 200
 * characters.
 */
export async function brief(res: Response): Promise<string> {
  const text = (await res.text().catch(() => "")).trim();
  if (/^[{[]/.test(text) && text.length <= 500) return text;
  const line = /<title>([^<]*)<\/title>/i.exec(text)?.[1] ?? text.split("\n", 1)[0] ?? "";
  return line.trim().slice(0, 200);
}

export class RemoteWorker {
  private readonly remote: RemoteSettings;
  private readonly render: RenderSettings;
  private readonly deps: RemoteDeps;

  constructor(remote: RemoteSettings, render: RenderSettings, deps: RemoteDeps) {
    this.remote = remote;
    this.render = render;
    this.deps = deps;
  }

  /** A URL from the app's answer, on the app's own origin only. */
  private url(path: string): URL {
    const url = new URL(path, this.remote.appUrl);
    if (url.origin !== this.remote.appUrl.origin)
      throw new Error(`refused a URL off the app's origin: ${url.origin}`);
    return url;
  }

  private async call(path: string, init: RequestInit = {}, json?: unknown): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${this.remote.token}`);
    if (json !== undefined) headers.set("content-type", "application/json");
    const res = await this.deps.fetch(this.url(path), {
      ...init,
      headers,
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    });
    if (res.status < 500) this.deps.alive();
    return res;
  }

  /** A job call; the job lost on 404 or 409, an error for anything else but success. */
  private async jobCall(path: string, init: RequestInit = {}, json?: unknown): Promise<Response> {
    const res = await this.call(path, { method: "POST", ...init }, json);
    if (res.status === 404 || res.status === 409)
      throw new JobLost(`${res.status} ${await brief(res)}`);
    if (!res.ok && res.status !== 422)
      throw new Error(`${path}: ${res.status} ${await brief(res)}`);
    return res;
  }

  /** Asks for a job once and does it: what happened. */
  async once(): Promise<"idle" | "built" | "lost" | "failed"> {
    const res = await this.call(
      "/api/worker/v1/jobs/claim",
      { method: "POST" },
      {
        format: this.remote.format,
        version: this.remote.version,
        kinds: ["full", "mirror"],
      },
    );
    if (res.status === 204) return "idle";
    if (res.status === 401)
      throw new Error("the app refused the worker's token (401): register it again");
    if (!res.ok) throw new Error(`claim: ${res.status} ${await brief(res)}`);
    const claimed = (await res.json()) as Claimed;
    const abort = new AbortController();
    const { kind, releaseId } = claimed.job;
    const label = `${kind} ${releaseId} (attempt ${claimed.job.attempt})`;
    let lost = false;
    const beating = setInterval(() => {
      this.jobCall(claimed.urls.heartbeat).catch((error: unknown) => {
        if (error instanceof JobLost) {
          lost = true;
          abort.abort();
        } else this.deps.log(`${label}: heartbeat: ${String(error)}`);
      });
    }, claimed.heartbeatSeconds * 1000);
    try {
      const started = performance.now();
      const store = await this.download(claimed);
      await this.jobCall(claimed.urls.started);
      this.deps.log(`${label}: building`);
      let result: FullResult | MirrorResult;
      try {
        const render = { ...this.render, signal: abort.signal };
        result =
          kind === "mirror"
            ? await this.deps.mirror(
                { releaseId, innerExtra: claimed.job.innerExtra ?? 0 },
                store,
                render,
              )
            : await this.deps.build({ releaseId }, store, render);
      } catch (error) {
        if (lost) throw new JobLost("heartbeat refused");
        await this.jobCall(claimed.urls.failed, {}, { error: String(error).slice(0, 2000) });
        this.deps.log(`${label}: failed: ${String(error)}`);
        return "failed";
      }
      if (lost) throw new JobLost("heartbeat refused");
      await this.upload(claimed, store, result);
      const secs = ((performance.now() - started) / 1000).toFixed(1);
      this.deps.log(`${label}: ${result.pages} pages, built and uploaded in ${secs} s`);
      return "built";
    } catch (error) {
      if (!(error instanceof JobLost)) throw error;
      this.deps.log(`${label}: no longer this worker's (${error.message}): dropped`);
      return "lost";
    } finally {
      clearInterval(beating);
    }
  }

  /** The job's assets in a memory store, as the build reads them, each checked. */
  private async download(claimed: Claimed): Promise<FileStore> {
    const store = memoryStore();
    for (const asset of claimed.assets) {
      const res = await this.jobCall(asset.url, { method: "GET" });
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.byteLength !== asset.size || sha256(bytes) !== asset.sha256)
        throw new Error(`${asset.name} didn't arrive as the app described it`);
      await store.put(
        `${buildPrefix(claimed.job.releaseId)}${asset.name}`,
        bytes,
        "application/octet-stream",
      );
    }
    return store;
  }

  /** Declares the files, uploads each, and has them acked; a file refused is sent again, twice. */
  private async upload(
    claimed: Claimed,
    store: FileStore,
    result: FullResult | MirrorResult,
  ): Promise<void> {
    const prefix = buildPrefix(claimed.job.releaseId);
    const mirror = claimed.job.kind === "mirror";
    const files = new Map<string, Uint8Array>();
    for (const name of mirror ? MIRROR_FILES : UPLOADS) {
      const file = await store.get(`${prefix}${name}`);
      if (!file) throw new Error(`the build made no ${name}`);
      files.set(name, file.body);
    }
    for (const name of mirror ? [] : OPTIONAL_UPLOADS) {
      const file = await store.get(`${prefix}${name}`);
      if (file) files.set(name, file.body);
    }
    const declared = [...files].map(([name, body]) => ({
      name,
      size: body.byteLength,
      sha256: sha256(body),
    }));
    const done = await this.jobCall(claimed.urls.complete, {}, { result, files: declared });
    if (!done.ok) throw new Error(`complete: ${done.status} ${await brief(done)}`);
    const { chunkBytes, uploads } = (await done.json()) as {
      chunkBytes: number;
      uploads: { name: string; url: string }[];
    };
    if (!Number.isInteger(chunkBytes) || chunkBytes < 1)
      throw new Error(`the app gave no usable chunk size: ${String(chunkBytes)}`);
    let pending = uploads;
    for (let round = 0; round < 3; round++) {
      for (const u of pending) {
        const body = files.get(u.name);
        if (!body) throw new Error(`the app asked for an unknown file: ${u.name}`);
        await this.sendFile(u, body, chunkBytes);
      }
      const ack = await this.jobCall(claimed.urls.uploaded);
      if (ack.ok) return;
      const missing = ((await ack.json()) as { files?: string[] }).files ?? [];
      pending = uploads.filter((u) => missing.includes(u.name));
      if (pending.length === 0) break;
    }
    throw new Error("the app didn't ack the uploads");
  }

  /**
   * Sends a file in chunks, in order, from the first: a chunk whose request fails on the network
   * is sent again, twice. Stops at a chunk the app refuses (the ack then names the file again).
   */
  private async sendFile(
    upload: { name: string; url: string },
    body: Uint8Array,
    chunkBytes: number,
  ): Promise<void> {
    const chunks = Math.max(1, Math.ceil(body.byteLength / chunkBytes));
    for (let i = 0; i < chunks; i++) {
      const bytes = body.subarray(i * chunkBytes, (i + 1) * chunkBytes);
      let put: Response | null = null;
      for (let tries = 1; put === null; tries++) {
        try {
          put = await this.jobCall(`${upload.url}/chunks/${i}`, {
            method: "PUT",
            headers: { "content-type": "application/octet-stream" },
            body: Buffer.from(bytes),
          });
        } catch (error) {
          if (error instanceof JobLost || tries >= 3) throw error;
          this.deps.log(`${upload.name} chunk ${i}: ${String(error)}: sending it again`);
        }
      }
      if (!put.ok) {
        this.deps.log(`${upload.name} chunk ${i}: refused (${put.status} ${await brief(put)})`);
        return;
      }
    }
  }

  /** Polls until `stop` is aborted: at once after a job, `pollSeconds` after nothing or an error. */
  async run(stop: AbortSignal): Promise<void> {
    this.deps.log(
      `pdf-worker: asking ${this.remote.appUrl.origin} for full builds and mirrored texts every ${this.remote.pollSeconds} s`,
    );
    while (!stop.aborted) {
      let outcome: string;
      try {
        outcome = await this.once();
      } catch (error) {
        this.deps.log(`pdf-worker: ${error instanceof Error ? error.message : String(error)}`);
        outcome = "error";
      }
      if (outcome === "idle" || outcome === "error")
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, this.remote.pollSeconds * 1000);
          stop.addEventListener(
            "abort",
            () => {
              clearTimeout(t);
              resolve();
            },
            { once: true },
          );
        });
    }
  }
}
