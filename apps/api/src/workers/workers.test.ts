import { createHash } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { buildPrefix, type FullResult, MIRROR_FILES, mirrorJobId } from "@scripturetips/book";
import { bookFormat } from "@scripturetips/book/format";
import {
  compilation,
  type Database,
  edition,
  editionRelease,
  eq,
  pdfJob,
  sql,
  translation,
  user,
} from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { memoryStore } from "@scripturetips/storage";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { testAccounts } from "../auth/test-support.ts";
import { type BuildSettings, memoryQueue } from "../pdf-builds/settings.ts";
import { LEASE_SECONDS, MAX_ATTEMPTS, pgJobQueue, pgMirrorQueue, UPLOADS } from "./jobs.ts";
import { authenticate, registerWorker, revokeWorker, WorkerNameTaken } from "./registry.ts";
import { uploadChunkBytesFromEnv } from "./settings.ts";
import { signWorkerToken, verifyWorkerToken } from "./tokens.ts";

/** Remote PDF workers (book-designer.md §9): tokens, the registry, and the protocol over HTTP. */

const TOKENS = { secret: "s".repeat(40), issuer: "https://app.example" };
const store = memoryStore();
let db: Database;
let drop: () => Promise<void>;
let app: NestFastifyApplication;
let builds: BuildSettings;
let editionId: string;
const BOOK = '{"book":"described"}';
/** The upload chunk size in these tests: small, so a file of a few MB comes in several. */
const CHUNK = 1024 * 1024;

beforeAll(async () => {
  let url: string;
  ({ db, url, drop } = await testDatabase());
  builds = {
    store,
    queues: {
      full: pgJobQueue(db),
      mirror: pgMirrorQueue(db),
      preview: memoryQueue(),
      boost: memoryQueue(),
      document: memoryQueue(),
      arrange: memoryQueue(),
      flip: memoryQueue(),
      documentPage: memoryQueue(),
      thumbnail: memoryQueue(),
    },
    dailyLimit: 10,
  };
  const [t] = await db
    .insert(translation)
    .values({
      catalogId: "kjv",
      abbreviation: "KJV",
      name: "KJV",
      language: "en",
      direction: "ltr",
      scheme: "kjv",
      licenseKey: "public-domain",
    })
    .returning();
  const [u] = await db.insert(user).values({ email: "w@example.com" }).returning();
  if (!t || !u) throw new Error("no fixture");
  const [c] = await db
    .insert(compilation)
    .values({
      ownerId: u.id,
      slug: "c",
      title: "C",
      abbreviation: "C",
      baseTranslationId: t.id,
      scheme: "kjv",
    })
    .returning();
  if (!c) throw new Error("no compilation");
  const [e] = await db
    .insert(edition)
    .values({ compilationId: c.id, ownerId: u.id, title: "E" })
    .returning();
  if (!e) throw new Error("no edition");
  editionId = e.id;
  const accounts = testAccounts();
  app = await createApp({
    databaseUrl: url,
    accounts: accounts.settings,
    builds,
    workers: TOKENS,
    uploadChunkBytes: CHUNK,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app?.close();
  await drop?.();
});

/** A queued full build, prepared: its release, its `book.json`, and its job, waiting. */
async function queued(): Promise<string> {
  const [r] = await db
    .insert(editionRelease)
    .values({ editionId, content: {}, builtSettings: {}, buildStatus: "queued" })
    .returning();
  if (!r) throw new Error("no release");
  await store.put(`${buildPrefix(r.id)}book.json`, BOOK, "application/json");
  await builds.queues.full.add(r.id, { releaseId: r.id });
  // As the server's api-jobs process leaves it (apps/api/src/prepare).
  await db.update(pdfJob).set({ state: "waiting" }).where(eq(pdfJob.id, r.id));
  return r.id;
}

const sha = (body: string | Uint8Array) => createHash("sha256").update(body).digest("hex");

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

/** Sends chunk `index` of a file to its upload URL. */
const chunk = (token: string, url: string, index: number, bytes: Uint8Array) =>
  app.inject({
    method: "PUT",
    url: `${url}/chunks/${index}`,
    headers: { ...auth(token), "content-type": "application/octet-stream" },
    payload: Buffer.from(bytes),
  });

/** Sends a whole file in chunks of `CHUNK`, in order: the last answer. */
async function sendFile(token: string, url: string, body: Uint8Array) {
  let res: Awaited<ReturnType<typeof chunk>> | null = null;
  for (let i = 0; i * CHUNK < body.byteLength; i++) {
    res = await chunk(token, url, i, body.subarray(i * CHUNK, (i + 1) * CHUNK));
    expect(res.statusCode).toBe(200);
  }
  return res?.json() as { received: number; chunks: number; done: boolean };
}

/** Bytes of a given length that aren't all the same. */
const bytes = (length: number, seed = 0) => new Uint8Array(length).map((_, i) => (i + seed) % 251);

const claim = (token: string, format = bookFormat()) =>
  app.inject({
    method: "POST",
    url: "/api/worker/v1/jobs/claim",
    headers: auth(token),
    payload: { format, version: "test", kinds: ["full"] },
  });

const RESULT: FullResult = { pages: 10, spine: 3.2, renderer: "typst 0.15.1", innerMargin: 18 };
const FILES = Object.fromEntries(UPLOADS.map((n) => [n, `the bytes of ${n}`]));

/** Builds a claimed job to the end: assets, started, complete, uploads, uploaded. */
async function work(token: string, claimed: ClaimAnswer) {
  const asset = await app.inject({
    method: "GET",
    url: claimed.assets[0]!.url,
    headers: auth(token),
  });
  expect(asset.statusCode).toBe(200);
  expect(asset.body).toBe(BOOK);
  expect(sha(asset.body)).toBe(claimed.assets[0]!.sha256);
  const post = (url: string, payload?: object) =>
    app.inject({ method: "POST", url, headers: auth(token), ...(payload ? { payload } : {}) });
  expect((await post(claimed.urls.started)).statusCode).toBe(204);
  expect((await post(claimed.urls.heartbeat)).statusCode).toBe(204);
  const files = UPLOADS.map((name) => ({
    name,
    size: Buffer.byteLength(FILES[name]!),
    sha256: sha(FILES[name]!),
  }));
  const done = await post(claimed.urls.complete, { result: RESULT, files });
  expect(done.statusCode).toBe(200);
  expect(done.json().chunkBytes).toBe(CHUNK);
  const uploads = done.json().uploads as { name: string; url: string }[];
  for (const u of uploads)
    expect((await sendFile(token, u.url, Buffer.from(FILES[u.name]!))).done).toBe(true);
  return post(claimed.urls.uploaded);
}

interface ClaimAnswer {
  job: { id: string; kind: string; attempt: number };
  assets: { name: string; url: string; size: number; sha256: string }[];
  urls: Record<"started" | "heartbeat" | "failed" | "complete" | "uploaded", string>;
}

beforeEach(async () => {
  await db.delete(pdfJob);
});

describe("worker tokens (§9)", () => {
  it("accepts only an HS256 token this instance signed for a worker", () => {
    const claims = { iss: TOKENS.issuer, sub: "w", jti: "t", iat: 1 };
    const token = signWorkerToken(TOKENS.secret, claims);
    expect(verifyWorkerToken(TOKENS.secret, TOKENS.issuer, token)).toMatchObject(claims);
    expect(verifyWorkerToken("x".repeat(40), TOKENS.issuer, token)).toBeNull();
    expect(verifyWorkerToken(TOKENS.secret, "https://other.example", token)).toBeNull();
    const [, body] = token.split(".");
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${body}.`;
    expect(verifyWorkerToken(TOKENS.secret, TOKENS.issuer, none)).toBeNull();
    const tampered = `${token.slice(0, -2)}AA`;
    expect(verifyWorkerToken(TOKENS.secret, TOKENS.issuer, tampered)).toBeNull();
  });

  it("registers a name once, rotates it on request, and a revoked token stops at once", async () => {
    const first = await registerWorker(db, TOKENS, "rotating");
    await expect(registerWorker(db, TOKENS, "rotating")).rejects.toBeInstanceOf(WorkerNameTaken);
    const second = await registerWorker(db, TOKENS, "rotating", { rotate: true });
    expect(await authenticate(db, TOKENS, first.token)).toBeNull();
    expect((await authenticate(db, TOKENS, second.token))?.id).toBe(second.worker.id);
    await revokeWorker(db, "rotating");
    expect(await authenticate(db, TOKENS, second.token)).toBeNull();
    expect((await claim(second.token)).statusCode).toBe(401);
    // A revoked worker's name can be used again.
    await expect(registerWorker(db, TOKENS, "rotating")).resolves.toBeTruthy();
  });

  it("refuses calls without a valid token", async () => {
    expect((await claim("nonsense")).statusCode).toBe(401);
    const res = await app.inject({ method: "POST", url: "/api/worker/v1/jobs/claim", payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it("refuses an upload without a token before reading it", async () => {
    const res = await app.inject({
      method: "PUT",
      url: `/api/worker/v1/jobs/${crypto.randomUUID()}/attempts/1/files/print.pdf/chunks/0`,
      headers: { "content-type": "application/octet-stream" },
      payload: Buffer.alloc(5 * 1024 * 1024),
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("the remote worker protocol (§9)", () => {
  it("takes the upload chunk size in whole MiB, 32 by default", () => {
    expect(uploadChunkBytesFromEnv({})).toBe(32 * 1024 * 1024);
    expect(uploadChunkBytesFromEnv({ WORKER_UPLOAD_CHUNK_MB: "90" })).toBe(90 * 1024 * 1024);
    for (const bad of ["0", "1.5", "x", "501"])
      expect(() => uploadChunkBytesFromEnv({ WORKER_UPLOAD_CHUNK_MB: bad })).toThrow();
  });

  it("answers 204 when there's no work, and gives none to a worker of another format", async () => {
    const { token } = await registerWorker(db, TOKENS, "idle");
    expect((await claim(token)).statusCode).toBe(204);
    await queued();
    expect((await claim(token, "another-format")).statusCode).toBe(204);
    expect((await claim(token)).statusCode).toBe(200);
  });

  it("builds a job end to end: claim, assets, started, complete, uploads, ack", async () => {
    const { token, worker } = await registerWorker(db, TOKENS, "builder");
    const id = await queued();
    const res = await claim(token);
    expect(res.statusCode).toBe(200);
    const claimed = res.json() as ClaimAnswer;
    expect(claimed.job).toEqual({ id, kind: "full", attempt: 1, releaseId: id });
    expect(await builds.queues.full.state(id)).toEqual({ state: "active" });
    const [row] = await db.select().from(pdfJob).where(eq(pdfJob.id, id));
    expect(row?.workerId).toBe(worker.id);

    const ack = await work(token, claimed);
    expect(ack.statusCode).toBe(200);
    expect(ack.json()).toEqual({ ack: true });
    expect(await builds.queues.full.state(id)).toEqual({ state: "completed", result: RESULT });
    const pdf = await store.get(`${buildPrefix(id)}print.pdf`);
    expect(new TextDecoder().decode(pdf?.body)).toBe(FILES["print.pdf"]);
    expect(pdf?.contentType).toBe("application/pdf");
  });

  it("gives a mirrored text only when no full build waits, with the build's book and page map", async () => {
    const { token } = await registerWorker(db, TOKENS, "mirroring");
    const old = await queued();
    await db.delete(pdfJob);
    await store.put(`${buildPrefix(old)}pages.json`, "[]", "application/json");
    const mirror = mirrorJobId({ releaseId: old });
    await builds.queues.mirror.add(mirror, { releaseId: old, innerExtra: 2 });
    const full = await queued();
    const ask = () =>
      app.inject({
        method: "POST",
        url: "/api/worker/v1/jobs/claim",
        headers: auth(token),
        payload: { format: bookFormat(), version: "test", kinds: ["full", "mirror"] },
      });
    expect((await ask()).json().job.id).toBe(full);
    const claimed = (await ask()).json() as ClaimAnswer;
    expect(claimed.job).toEqual({
      id: mirror,
      kind: "mirror",
      attempt: 1,
      releaseId: old,
      innerExtra: 2,
    });
    expect(claimed.assets.map((a) => a.name)).toEqual(["book.json", "pages.json"]);
    const post = (url: string, payload?: object) =>
      app.inject({ method: "POST", url, headers: auth(token), ...(payload ? { payload } : {}) });
    expect((await post(claimed.urls.started)).statusCode).toBe(204);
    const files = MIRROR_FILES.map((name) => ({ name, size: name.length, sha256: sha(name) }));
    // A full build's files aren't a mirrored text's.
    const wrong = await post(claimed.urls.complete, {
      result: { pages: 10 },
      files: [{ name: "print.pdf", size: 1, sha256: sha("x") }],
    });
    expect(wrong.statusCode).toBe(422);
    const done = await post(claimed.urls.complete, { result: { pages: 10 }, files });
    expect(done.statusCode).toBe(200);
    for (const u of done.json().uploads as { name: string; url: string }[])
      expect((await sendFile(token, u.url, Buffer.from(u.name))).done).toBe(true);
    expect((await post(claimed.urls.uploaded)).statusCode).toBe(200);
    expect(await builds.queues.mirror.state(mirror)).toEqual({
      state: "completed",
      result: { pages: 10 },
    });
    expect(await store.get(`${buildPrefix(old)}text-mirror.pdf`)).toBeTruthy();
  });

  it("locks a job to one worker: another gets the next, or nothing", async () => {
    const a = await registerWorker(db, TOKENS, "a");
    const b = await registerWorker(db, TOKENS, "b");
    const first = await queued();
    const second = await queued();
    const [ra, rb, rc] = await Promise.all([claim(a.token), claim(b.token), claim(b.token)]);
    const ids = [ra, rb, rc].filter((r) => r.statusCode === 200).map((r) => r.json().job.id);
    expect(ids.sort()).toEqual([first, second].sort());
    // B can't work A's job.
    const mine = ra.json() as ClaimAnswer;
    const res = await app.inject({
      method: "POST",
      url: mine.urls.started,
      headers: auth(b.token),
    });
    expect(res.statusCode).toBe(409);
  });

  it("refuses an upload that isn't as declared, and acks only when all have arrived", async () => {
    const { token } = await registerWorker(db, TOKENS, "careful");
    await queued();
    const claimed = (await claim(token)).json() as ClaimAnswer;
    const files = UPLOADS.map((name) => ({
      name,
      size: Buffer.byteLength(FILES[name]!),
      sha256: sha(FILES[name]!),
    }));
    const done = await app.inject({
      method: "POST",
      url: claimed.urls.complete,
      headers: auth(token),
      payload: { result: RESULT, files },
    });
    const uploads = done.json().uploads as { name: string; url: string }[];
    const print = uploads.find((u) => u.name === "print.pdf")!;
    const wrong = Buffer.from(FILES["print.pdf"]!.toUpperCase());
    const put = await chunk(token, print.url, 0, wrong);
    expect(put.statusCode).toBe(422);
    expect(put.json().code).toBe("wrong-hash");
    const ack = await app.inject({
      method: "POST",
      url: claimed.urls.uploaded,
      headers: auth(token),
    });
    expect(ack.statusCode).toBe(422);
    expect(ack.json().files).toEqual(UPLOADS.slice());
  });

  it("gives a job whose worker went quiet to another, refusing the stale one, and fails it after the last attempt", async () => {
    const sleeper = await registerWorker(db, TOKENS, "sleeper");
    const other = await registerWorker(db, TOKENS, "other");
    const id = await queued();
    const stale = (await claim(sleeper.token)).json() as ClaimAnswer;
    const quiet = () =>
      db.execute(
        sql`UPDATE pdf_job SET heartbeat_at = now() - make_interval(secs => ${LEASE_SECONDS + 1})`,
      );
    await quiet();
    const fresh = (await claim(other.token)).json() as ClaimAnswer;
    expect(fresh.job).toMatchObject({ id, attempt: 2 });
    const late = await app.inject({
      method: "POST",
      url: stale.urls.heartbeat,
      headers: auth(sleeper.token),
    });
    expect(late.statusCode).toBe(409);
    const upload = `${stale.urls.complete.replace(/complete$/, "")}files/print.pdf`;
    expect((await chunk(sleeper.token, upload, 0, bytes(10))).statusCode).toBe(409);
    for (let attempt = 3; attempt <= MAX_ATTEMPTS; attempt++) {
      await quiet();
      expect((await claim(other.token)).json().job.attempt).toBe(attempt);
    }
    await quiet();
    expect(await builds.queues.full.state(id)).toEqual({ state: "failed", error: "worker-lost" });
  });

  it("joins a file sent in chunks, checking each chunk's index and length", async () => {
    const { token } = await registerWorker(db, TOKENS, "chunked");
    const id = await queued();
    const claimed = (await claim(token)).json() as ClaimAnswer;
    const big = bytes(2 * CHUNK + CHUNK / 2);
    const bodies: Record<string, Uint8Array> = {
      ...Object.fromEntries(UPLOADS.map((n) => [n, new TextEncoder().encode(FILES[n])])),
      "print.pdf": big,
    };
    const files = UPLOADS.map((name) => ({
      name,
      size: bodies[name]?.byteLength ?? 0,
      sha256: sha(bodies[name] ?? ""),
    }));
    const done = await app.inject({
      method: "POST",
      url: claimed.urls.complete,
      headers: auth(token),
      payload: { result: RESULT, files },
    });
    const uploads = done.json().uploads as { name: string; url: string }[];
    const print = uploads.find((u) => u.name === "print.pdf")!.url;
    const part = (i: number) => big.subarray(i * CHUNK, (i + 1) * CHUNK);

    // Larger than the chunk size, the wrong length for its place, or past the file's end.
    expect((await chunk(token, print, 0, bytes(CHUNK + 1))).statusCode).toBe(413);
    const short = await chunk(token, print, 1, part(2));
    expect(short.statusCode).toBe(422);
    expect(short.json()).toMatchObject({ code: "wrong-size", expected: CHUNK });
    expect((await chunk(token, print, 3, bytes(10))).json().code).toBe("unknown-chunk");

    // Part way: not acked. A chunk sent again replaces the one kept.
    expect((await chunk(token, print, 0, part(0))).json()).toEqual({
      received: 1,
      chunks: 3,
      done: false,
    });
    expect((await chunk(token, print, 1, bytes(CHUNK, 7))).statusCode).toBe(200);
    expect((await chunk(token, print, 1, part(1))).json().received).toBe(2);
    for (const u of uploads.filter((u) => u.name !== "print.pdf"))
      await sendFile(token, u.url, bodies[u.name]!);
    const early = await app.inject({
      method: "POST",
      url: claimed.urls.uploaded,
      headers: auth(token),
    });
    expect(early.statusCode).toBe(422);
    expect(early.json().files).toEqual(["print.pdf"]);

    expect((await chunk(token, print, 2, part(2))).json()).toEqual({
      received: 3,
      chunks: 3,
      done: true,
    });
    const ack = await app.inject({
      method: "POST",
      url: claimed.urls.uploaded,
      headers: auth(token),
    });
    expect(ack.statusCode).toBe(200);
    const pdf = await store.get(`${buildPrefix(id)}print.pdf`);
    expect(sha(pdf?.body ?? "")).toBe(sha(big));
    expect(await store.list(`worker-uploads/${id}/`)).toEqual([]);
  });

  it("takes a file in chunks over a real connection, past the usual body limit", async () => {
    const { token } = await registerWorker(db, TOKENS, "uploader");
    const id = await queued();
    const claimed = (await claim(token)).json() as ClaimAnswer;
    const big = bytes(8 * CHUNK);
    const bodies: Record<string, Uint8Array> = {
      ...Object.fromEntries(UPLOADS.map((n) => [n, new TextEncoder().encode(FILES[n])])),
      "print.pdf": big,
    };
    const files = UPLOADS.map((name) => ({
      name,
      size: bodies[name]?.byteLength ?? 0,
      sha256: sha(bodies[name] ?? ""),
    }));
    const done = await app.inject({
      method: "POST",
      url: claimed.urls.complete,
      headers: auth(token),
      payload: { result: RESULT, files },
    });
    const uploads = done.json().uploads as { name: string; url: string }[];
    await app.listen(0, "127.0.0.1");
    const origin = (await app.getUrl()).replace("[::1]", "127.0.0.1");
    for (const u of uploads) {
      const body = bodies[u.name] ?? new Uint8Array();
      for (let i = 0; i * CHUNK < body.byteLength; i++) {
        const res = await fetch(`${origin}${u.url}/chunks/${i}`, {
          method: "PUT",
          headers: { ...auth(token), "content-type": "application/octet-stream" },
          body: Buffer.from(body.subarray(i * CHUNK, (i + 1) * CHUNK)),
        });
        expect(res.status).toBe(200);
      }
    }
    const ack = await app.inject({
      method: "POST",
      url: claimed.urls.uploaded,
      headers: auth(token),
    });
    expect(ack.statusCode).toBe(200);
    expect((await store.get(`${buildPrefix(id)}print.pdf`))?.size).toBe(big.byteLength);
  });

  it("records a failure the worker reports", async () => {
    const { token } = await registerWorker(db, TOKENS, "failing");
    const id = await queued();
    const claimed = (await claim(token)).json() as ClaimAnswer;
    const res = await app.inject({
      method: "POST",
      url: claimed.urls.failed,
      headers: auth(token),
      payload: { error: "typst: out of memory" },
    });
    expect(res.statusCode).toBe(204);
    expect(await builds.queues.full.state(id)).toEqual({
      state: "failed",
      error: "typst: out of memory",
    });
  });

  it("deletes a release's job with it", async () => {
    const id = await queued();
    await db.delete(editionRelease).where(eq(editionRelease.id, id));
    expect(await builds.queues.full.state(id)).toBeNull();
  });
});
