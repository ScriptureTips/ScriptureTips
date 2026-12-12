import { createHash } from "node:crypto";
import { buildPrefix, type FullResult } from "@scripturetips/book";
import { describe, expect, it } from "vitest";
import { brief, type Claimed, type RemoteDeps, RemoteWorker, remoteSettings } from "./remote.ts";

/** The worker's remote mode (book-designer.md §9), against a fake app. */

const sha = (b: string | Uint8Array) => createHash("sha256").update(b).digest("hex");
const BOOK = '{"book":1}';
const RESULT: FullResult = { pages: 4, spine: 1, renderer: "typst 0.15.1", innerMargin: 15 };
const JOB = "job-1";
const base = `/api/worker/v1/jobs/${JOB}/attempts/1`;
const CLAIMED: Claimed = {
  job: { id: JOB, kind: "full", attempt: 1, releaseId: JOB },
  heartbeatSeconds: 0.05,
  assets: [
    { name: "book.json", url: `${base}/assets/book.json`, size: BOOK.length, sha256: sha(BOOK) },
  ],
  urls: {
    started: `${base}/started`,
    heartbeat: `${base}/heartbeat`,
    failed: `${base}/failed`,
    complete: `${base}/complete`,
    uploaded: `${base}/uploaded`,
  },
};
const SETTINGS = {
  appUrl: new URL("https://app.example"),
  token: "the-token",
  pollSeconds: 60,
  format: "f",
  version: "v",
};

/** A fake app: answers each path from `routes`, recording the calls. */
function fakeApp(routes: Record<string, (init: RequestInit) => Response>) {
  const calls: { method: string; path: string; auth: string | null; body?: unknown }[] = [];
  const fetch = (async (input: URL, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const key = `${method} ${input.pathname}`;
    calls.push({
      method,
      path: input.pathname,
      auth: new Headers(init.headers).get("authorization"),
      body: init.body,
    });
    const route = routes[key] ?? routes[`${method} *`];
    return route ? route(init) : new Response("", { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

function deps(fetch: typeof globalThis.fetch, build: RemoteDeps["build"]): RemoteDeps {
  const mirror = async () => {
    throw new Error("no mirrored text asked for");
  };
  return { fetch, build, mirror, log: () => {}, alive: () => {} };
}

const writes =
  (output: Record<string, string>): RemoteDeps["build"] =>
  async (job, store) => {
    const prefix = buildPrefix(job.releaseId);
    expect(new TextDecoder().decode((await store.get(`${prefix}book.json`))?.body)).toBe(BOOK);
    for (const [name, text] of Object.entries(output))
      await store.put(`${prefix}${name}`, text, "x");
    return RESULT;
  };

const OUTPUT = Object.fromEntries(
  [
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
  ].map((n) => [n, `bytes of ${n}`]),
);

describe("remote worker (§9)", () => {
  it("waits when the app has nothing for it", async () => {
    const app = fakeApp({
      "POST /api/worker/v1/jobs/claim": () => new Response(null, { status: 204 }),
    });
    const worker = new RemoteWorker(
      SETTINGS,
      { fontPath: "/fonts" },
      deps(app.fetch, writes(OUTPUT)),
    );
    expect(await worker.once()).toBe("idle");
    expect(app.calls[0]?.auth).toBe("Bearer the-token");
    expect(JSON.parse(String(app.calls[0]?.body))).toEqual({
      format: "f",
      version: "v",
      kinds: ["full", "mirror"],
    });
  });

  /** The routes of a job that goes through, uploads in chunks of `chunkBytes`. */
  const through = (chunkBytes: number, put: (init: RequestInit) => Response) => ({
    "POST /api/worker/v1/jobs/claim": () => json(CLAIMED),
    [`GET ${base}/assets/book.json`]: () => new Response(BOOK),
    [`POST ${base}/started`]: () => new Response(null, { status: 204 }),
    [`POST ${base}/heartbeat`]: () => new Response(null, { status: 204 }),
    [`POST ${base}/complete`]: () =>
      json({
        chunkBytes,
        uploads: Object.keys(OUTPUT).map((name) => ({ name, url: `${base}/files/${name}` })),
      }),
    "PUT *": put,
    [`POST ${base}/uploaded`]: () => json({ ack: true }),
  });

  /** Each file as its chunks arrived, joined in the order they came. */
  const received = (calls: ReturnType<typeof fakeApp>["calls"]) => {
    const files: Record<string, string> = {};
    for (const c of calls.filter((c) => c.method === "PUT")) {
      const name = c.path.split("/").at(-3) ?? "";
      files[name] = (files[name] ?? "") + Buffer.from(c.body as Uint8Array).toString();
    }
    return files;
  };

  it("uploads each file in chunks of the size the app gives, in order", async () => {
    const app = fakeApp(through(4, () => json({ received: 1, chunks: 1, done: false })));
    expect(
      await new RemoteWorker(SETTINGS, { fontPath: "/f" }, deps(app.fetch, writes(OUTPUT))).once(),
    ).toBe("built");
    const puts = app.calls.filter((c) => c.path.includes("/files/print.pdf/"));
    expect(puts.map((c) => c.path.split("/").pop())).toEqual(["0", "1", "2", "3", "4"]);
    expect(puts.every((c) => (c.body as Uint8Array).byteLength <= 4)).toBe(true);
    expect(received(app.calls)).toEqual(OUTPUT);
  });

  it("sends a chunk again when its request fails on the network", async () => {
    let failures = 1;
    const app = fakeApp(
      through(1024, () => {
        if (failures-- > 0) throw new TypeError("fetch failed");
        return json({ received: 1, chunks: 1, done: true });
      }),
    );
    expect(
      await new RemoteWorker(SETTINGS, { fontPath: "/f" }, deps(app.fetch, writes(OUTPUT))).once(),
    ).toBe("built");
    expect(received(app.calls)["print.pdf"]).toBe(`${OUTPUT["print.pdf"]}${OUTPUT["print.pdf"]}`);
  });

  it("downloads, builds, declares, uploads and is acked", async () => {
    const app = fakeApp({
      "POST /api/worker/v1/jobs/claim": () => json(CLAIMED),
      [`GET ${base}/assets/book.json`]: () => new Response(BOOK),
      [`POST ${base}/started`]: () => new Response(null, { status: 204 }),
      [`POST ${base}/heartbeat`]: () => new Response(null, { status: 204 }),
      [`POST ${base}/complete`]: () =>
        json({
          chunkBytes: 1024,
          uploads: Object.keys(OUTPUT).map((name) => ({ name, url: `${base}/files/${name}` })),
        }),
      "PUT *": () => json({ received: 1, chunks: 1, done: true }),
      [`POST ${base}/uploaded`]: () => json({ ack: true }),
    });
    const worker = new RemoteWorker(
      SETTINGS,
      { fontPath: "/fonts" },
      deps(app.fetch, writes(OUTPUT)),
    );
    expect(await worker.once()).toBe("built");
    const complete = app.calls.find((c) => c.path.endsWith("/complete"));
    const declared = JSON.parse(String(complete?.body)) as {
      result: FullResult;
      files: { name: string; size: number; sha256: string }[];
    };
    expect(declared.result).toEqual(RESULT);
    expect(declared.files).toContainEqual({
      name: "print.pdf",
      size: OUTPUT["print.pdf"]!.length,
      sha256: sha(OUTPUT["print.pdf"]!),
    });
    expect(
      app.calls
        .filter((c) => c.method === "PUT")
        .map((c) => c.path.split("/").at(-3))
        .sort(),
    ).toEqual(Object.keys(OUTPUT).sort());
    expect(app.calls.every((c) => c.auth === "Bearer the-token")).toBe(true);
  });

  it("stops the build and drops the job when the app says it's another worker's", async () => {
    let aborted = false;
    const app = fakeApp({
      "POST /api/worker/v1/jobs/claim": () => json(CLAIMED),
      [`GET ${base}/assets/book.json`]: () => new Response(BOOK),
      [`POST ${base}/started`]: () => new Response(null, { status: 204 }),
      [`POST ${base}/heartbeat`]: () => json({ code: "job-not-yours" }, 409),
    });
    const build: RemoteDeps["build"] = (_job, _store, settings) =>
      new Promise((_, reject) =>
        settings.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("killed"));
        }),
      );
    const worker = new RemoteWorker(SETTINGS, { fontPath: "/fonts" }, deps(app.fetch, build));
    expect(await worker.once()).toBe("lost");
    expect(aborted).toBe(true);
    expect(app.calls.some((c) => c.path.endsWith("/failed") || c.path.endsWith("/complete"))).toBe(
      false,
    );
  });

  it("reports a failed build", async () => {
    const app = fakeApp({
      "POST /api/worker/v1/jobs/claim": () => json(CLAIMED),
      [`GET ${base}/assets/book.json`]: () => new Response(BOOK),
      [`POST ${base}/started`]: () => new Response(null, { status: 204 }),
      [`POST ${base}/failed`]: () => new Response(null, { status: 204 }),
    });
    const worker = new RemoteWorker(
      SETTINGS,
      { fontPath: "/fonts" },
      deps(app.fetch, async () => {
        throw new Error("typst: error");
      }),
    );
    expect(await worker.once()).toBe("failed");
    const failed = app.calls.find((c) => c.path.endsWith("/failed"));
    expect(JSON.parse(String(failed?.body)).error).toContain("typst: error");
  });

  it("refuses an asset that doesn't match its hash, and a URL off the app's origin", async () => {
    const tampered = fakeApp({
      "POST /api/worker/v1/jobs/claim": () => json(CLAIMED),
      [`GET ${base}/assets/book.json`]: () => new Response('{"book":2}'),
    });
    await expect(
      new RemoteWorker(SETTINGS, { fontPath: "/f" }, deps(tampered.fetch, writes(OUTPUT))).once(),
    ).rejects.toThrow(/didn't arrive/);
    const offsite = fakeApp({
      "POST /api/worker/v1/jobs/claim": () =>
        json({ ...CLAIMED, assets: [{ ...CLAIMED.assets[0], url: "https://evil.example/x" }] }),
    });
    await expect(
      new RemoteWorker(SETTINGS, { fontPath: "/f" }, deps(offsite.fetch, writes(OUTPUT))).once(),
    ).rejects.toThrow(/origin/);
    expect(offsite.calls.some((c) => c.path === "/x")).toBe(false);
  });
});

describe("remote settings", () => {
  const read = () => " file-token\n";
  it("is off without an app URL, and needs a token", () => {
    expect(remoteSettings({}, "f", read)).toBeNull();
    expect(() => remoteSettings({ PDF_WORKER_APP_URL: "https://a.example" }, "f", read)).toThrow(
      /TOKEN/,
    );
    expect(
      remoteSettings(
        { PDF_WORKER_APP_URL: "https://a.example", PDF_WORKER_TOKEN_FILE: "/t" },
        "f",
        read,
      )?.token,
    ).toBe("file-token");
  });
  it("takes https, or http only on loopback or when allowed", () => {
    const env = { PDF_WORKER_TOKEN: "t" };
    expect(() =>
      remoteSettings({ ...env, PDF_WORKER_APP_URL: "http://app.example" }, "f", read),
    ).toThrow(/https/);
    expect(
      remoteSettings({ ...env, PDF_WORKER_APP_URL: "http://127.0.0.1:3001" }, "f", read),
    ).toBeTruthy();
    expect(
      remoteSettings(
        { ...env, PDF_WORKER_APP_URL: "http://api:3001", PDF_WORKER_ALLOW_HTTP: "true" },
        "f",
        read,
      ),
    ).toBeTruthy();
  });

  it("logs a proxy's error page as its title, never the page (it shows the worker's address)", async () => {
    const page =
      "<!DOCTYPE html>\n<html><head><title>scripturetips.com | 502: Bad gateway</title></head>" +
      '<body><span id="cf-footer-ip">203.0.113.7</span></body></html>';
    expect(await brief(new Response(page, { status: 502 }))).toBe(
      "scripturetips.com | 502: Bad gateway",
    );
    expect(await brief(new Response('{"code":"job-not-yours"}', { status: 409 }))).toBe(
      '{"code":"job-not-yours"}',
    );
  });
});

describe("remote worker: a mirrored text (§6.6)", () => {
  it("sets the text it's given mirrored, for its release, and uploads the two PDFs", async () => {
    const claimed: Claimed = {
      ...CLAIMED,
      job: { id: `${JOB}.mirror`, kind: "mirror", attempt: 1, releaseId: JOB, innerExtra: 2 },
    };
    let declared: string[] = [];
    const app = fakeApp({
      "POST /api/worker/v1/jobs/claim": () => json(claimed),
      [`GET ${base}/assets/book.json`]: () => new Response(BOOK),
      [`POST ${base}/started`]: () => new Response(null, { status: 204 }),
      [`POST ${base}/heartbeat`]: () => new Response(null, { status: 204 }),
      [`POST ${base}/complete`]: (init) => {
        const body = JSON.parse(String(init.body)) as { files: { name: string }[] };
        declared = body.files.map((f) => f.name);
        return json({
          chunkBytes: 1024,
          uploads: declared.map((name) => ({ name, url: `${base}/files/${name}` })),
        });
      },
      "PUT *": () => json({ done: true }),
      [`POST ${base}/uploaded`]: () => json({ ack: true }),
    });
    const asked: unknown[] = [];
    const worker = new RemoteWorker(
      SETTINGS,
      { fontPath: "/f" },
      {
        ...deps(app.fetch, writes(OUTPUT)),
        mirror: async (job, store) => {
          asked.push(job);
          for (const name of ["text-mirror.pdf", "text-read-mirror.pdf"])
            await store.put(`${buildPrefix(job.releaseId)}${name}`, name, "application/pdf");
          return { pages: 4 };
        },
      },
    );
    expect(await worker.once()).toBe("built");
    expect(asked).toEqual([{ releaseId: JOB, innerExtra: 2 }]);
    expect(declared).toEqual(["text-mirror.pdf", "text-read-mirror.pdf"]);
  });
});
