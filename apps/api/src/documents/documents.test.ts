import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { documentJobId } from "@scripturetips/book";
import { type Database, document, eq, storedFile } from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { signIn, testAccounts } from "../auth/test-support.ts";
import { testBuilds } from "../pdf-builds/test-support.ts";
import { documentSettingsFromEnv } from "./settings.ts";
import { attachment, safeFileName, sniff } from "./upload.ts";

let db: Database;
let drop: () => Promise<void>;
let app: NestFastifyApplication;
let builds: ReturnType<typeof testBuilds>;
let owner: string;
let other: string;
/** Someone who fills their storage allowance. */
let full: string;

/** The largest file and the storage allowance in these tests: small, to test the limits. */
const MAX_FILE = 4096;
const ALLOWANCE = 10_000;

beforeAll(async () => {
  let url: string;
  ({ db, url, drop } = await testDatabase());
  const accounts = testAccounts();
  builds = testBuilds();
  app = await createApp({
    databaseUrl: url,
    accounts: accounts.settings,
    builds: builds.settings,
    documents: { maxFileBytes: MAX_FILE, storageBytes: ALLOWANCE },
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = await signIn(app, accounts.sent, "documenter@example.com");
  other = await signIn(app, accounts.sent, "onlooker@example.com");
  full = await signIn(app, accounts.sent, "full@example.com");
});

afterAll(async () => {
  await app?.close();
  await drop();
});

const call = (
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  cookie: string,
  url: string,
  p?: object,
) => app.inject({ method, url, headers: { cookie }, ...(p ? { payload: p } : {}) });

/** A file's bytes: a PDF, PNG or JPEG's first bytes, then filler to `size`. */
function bytes(kind: "pdf" | "png" | "jpeg" | "text", size = 100, fill = 0x20): Buffer {
  const head = {
    pdf: Buffer.from("%PDF-1.7\n"),
    png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    text: Buffer.from("Just some text"),
  }[kind];
  return Buffer.concat([head, Buffer.alloc(Math.max(0, size - head.length), fill)]);
}

const upload = (cookie: string, body: Buffer, query = "in=default&name=map.pdf") =>
  app.inject({
    method: "POST",
    url: `/api/documents?${query}`,
    headers: { cookie, "content-type": "application/octet-stream" },
    payload: body,
  });

const collection = async (cookie: string, title: string): Promise<string> => {
  const res = await call("POST", cookie, "/api/document-collections", { title });
  expect(res.statusCode).toBe(201);
  return res.json().id;
};

describe("domain-model §8.1: document collections", () => {
  it("are made, renamed and deleted, each title once per owner", async () => {
    const id = await collection(owner, "Maps");
    expect(
      (await call("POST", owner, "/api/document-collections", { title: "Maps" })).json(),
    ).toMatchObject({ code: "collection-exists" });
    // Another owner can use the same title.
    await collection(other, "Maps");
    const renamed = await call("PATCH", owner, `/api/document-collections/${id}`, {
      title: "Old maps",
    });
    expect(renamed.json()).toMatchObject({ id, title: "Old maps", count: 0 });
    expect(
      (await call("PATCH", other, `/api/document-collections/${id}`, { title: "x" })).statusCode,
    ).toBe(404);
    expect((await call("DELETE", owner, `/api/document-collections/${id}`)).statusCode).toBe(204);
  });
});

describe("domain-model §8.1: uploading", () => {
  it("streams a file into a collection, found to be a PDF from its bytes, and queues it", async () => {
    const maps = await collection(owner, "Upload maps");
    const res = await upload(
      owner,
      bytes("pdf", 300),
      `in=${maps}&name=${encodeURIComponent("C:\\maps\\Exodus route.pdf")}`,
    );
    expect(res.statusCode).toBe(201);
    const doc = res.json();
    expect(doc).toMatchObject({
      title: null,
      caption: null,
      collections: [maps],
      file: { type: "pdf", name: "Exodus route.pdf", size: 300, status: "pending", pages: null },
    });
    const [file] = await db
      .select()
      .from(storedFile)
      .where(eq(storedFile.id, (await fileOf(doc.id)).id));
    expect(file?.key).toMatch(/^documents\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
    expect((await builds.store.get(file?.key ?? ""))?.size).toBe(300);
    expect(builds.queues.document.added.at(-1)).toEqual({
      id: documentJobId(file?.id ?? ""),
      job: { key: file?.key, type: "pdf", thumbnailKey: `${file?.key}.thumb.png` },
    });
  });

  it("refuses a file that isn't a PDF, PNG or JPEG, whatever it's called", async () => {
    const res = await upload(owner, bytes("text"), "in=default&name=fake.pdf");
    expect([res.statusCode, res.json().code]).toEqual([415, "unsupported-type"]);
  });

  it("refuses a file over the largest size, and one that would go over the allowance", async () => {
    const big = await upload(full, bytes("png", MAX_FILE + 1), "in=default&name=big.png");
    expect([big.statusCode, big.json().code]).toEqual([413, "file-too-large"]);
    // Two of the largest fit in the allowance; a third doesn't.
    for (const fill of [0x30, 0x31])
      expect(
        (await upload(full, bytes("jpeg", MAX_FILE, fill), "in=default&name=p.jpg")).statusCode,
      ).toBe(201);
    const over = await upload(full, bytes("jpeg", MAX_FILE, 0x32), "in=default&name=p.jpg");
    expect([over.statusCode, over.json().code]).toEqual([413, "storage-full"]);
    const lists = (await call("GET", full, "/api/document-collections")).json();
    expect(lists).toMatchObject({
      used: 2 * MAX_FILE,
      allowance: ALLOWANCE,
      total: 2,
      unsorted: 2,
    });
  });

  it("refuses an upload into someone else's collection, and without a session", async () => {
    const theirs = await collection(other, "Theirs");
    expect((await upload(owner, bytes("pdf"), `in=${theirs}`)).statusCode).toBe(404);
    expect((await upload("", bytes("pdf"))).statusCode).toBe(401);
  });
});

describe("domain-model §8.1: the PDF worker's result", () => {
  it("is taken when the documents are listed: read, with pages; or unreadable with the reason", async () => {
    const mine = await collection(other, "Read");
    const a = (await upload(other, bytes("pdf", 200, 0x41), `in=${mine}&name=a.pdf`)).json();
    const b = (await upload(other, bytes("png", 200, 0x42), `in=${mine}&name=b.png`)).json();
    const fa = await fileOf(a.id);
    const fb = await fileOf(b.id);
    builds.queues.document.finish(documentJobId(fa.id), {
      ok: true,
      pages: 12,
      pageSizes: [
        { width: 210, height: 297, pages: 10 },
        { width: 420, height: 297, pages: 1 },
        { width: 160, height: 160, pages: 1 },
      ],
      width: null,
      height: null,
      colorProfile: null,
    });
    builds.queues.document.finish(documentJobId(fb.id), { ok: false, reason: "too-many-pixels" });
    const list = (await call("GET", other, `/api/documents?in=${mine}`)).json();
    // Newest first.
    expect(list.documents.map((d: { id: string }) => d.id)).toEqual([b.id, a.id]);
    // Its page sizes, named where they have a name; a PDF has no print size of its own.
    expect(list.documents[1].file).toMatchObject({
      status: "ready",
      pages: 12,
      printSize: null,
      pageSizes: [
        { width: 210, height: 297, pages: 10, paper: "a4", landscape: false },
        { width: 420, height: 297, pages: 1, paper: "a3", landscape: true },
        { width: 160, height: 160, pages: 1, paper: null, landscape: false },
      ],
    });
    expect(list.documents[0].file).toMatchObject({
      status: "unreadable",
      reason: "too-many-pixels",
    });
  });

  it("makes the image of one page of a PDF, for a picture page's preview, for its owner only", async () => {
    const mine = await collection(owner, "Pages");
    const doc = (await upload(owner, bytes("pdf", 200, 0x51), `in=${mine}&name=atlas.pdf`)).json();
    const file = await fileOf(doc.id);
    builds.queues.document.finish(documentJobId(file.id), {
      ok: true,
      pages: 3,
      pageSizes: [{ width: 210, height: 297, pages: 3 }],
      width: null,
      height: null,
      colorProfile: null,
    });
    await call("GET", owner, `/api/documents?in=${mine}`);
    const ask = (page: number, cookie = owner) =>
      call("POST", cookie, `/api/documents/${doc.id}/pages/${page}`);
    const waiting = await ask(2);
    expect([waiting.statusCode, waiting.json().state]).toEqual([200, "waiting"]);
    expect(builds.queues.documentPage.added.at(-1)?.job).toEqual({
      key: file.key,
      page: 2,
      imageKey: `${file.key}.page-2.png`,
    });
    expect((await call("GET", owner, `/api/documents/${doc.id}/pages/2`)).statusCode).toBe(404);
    await builds.store.put(`${file.key}.page-2.png`, Buffer.from([137, 80, 78, 71]), "image/png");
    expect((await ask(2)).json().state).toBe("done");
    expect((await call("GET", owner, `/api/documents/${doc.id}/pages/2`)).statusCode).toBe(200);
    // A page the PDF doesn't have, and someone else's document.
    expect((await ask(4)).statusCode).toBe(404);
    expect((await ask(2, other)).statusCode).toBe(404);
  });

  it("is asked for again when the queue no longer has the job", async () => {
    const doc = (await upload(other, bytes("jpeg", 150, 0x43), "in=default&name=c.jpg")).json();
    const file = await fileOf(doc.id);
    builds.queues.document.lose(documentJobId(file.id));
    await call("GET", other, "/api/documents?in=default");
    expect(builds.queues.document.jobs.get(documentJobId(file.id))).toEqual({ state: "waiting" });
  });

  it("serves the thumbnail once it's made, never to anyone else", async () => {
    const doc = (await upload(other, bytes("png", 120, 0x44), "in=default&name=d.png")).json();
    const file = await fileOf(doc.id);
    expect((await call("GET", other, `/api/documents/${doc.id}/thumbnail`)).statusCode).toBe(404);
    await builds.store.put(`${file.key}.thumb.png`, new Uint8Array([1, 2, 3]), "image/png");
    builds.queues.document.finish(documentJobId(file.id), {
      ok: true,
      pages: 1,
      pageSizes: null,
      width: 2480,
      height: 3508,
      colorProfile: true,
    });
    // The worker's result is taken when the documents are listed; an image's print size is at
    // 300 dpi, with the largest named size that fits.
    expect((await call("GET", other, `/api/documents/${doc.id}`)).json().file).toMatchObject({
      status: "ready",
      width: 2480,
      height: 3508,
      colorProfile: true,
      pageSizes: null,
      printSize: { width: 210, height: 297, dpi: 300, upTo: "a4" },
    });
    const thumb = await call("GET", other, `/api/documents/${doc.id}/thumbnail`);
    expect([
      thumb.statusCode,
      thumb.headers["content-type"],
      thumb.headers["cache-control"],
    ]).toEqual([200, "image/png", "private, max-age=86400"]);
    expect((await call("GET", owner, `/api/documents/${doc.id}/thumbnail`)).statusCode).toBe(404);
  });
});

describe("domain-model §8.1: a document's file", () => {
  it("downloads under its name, never as a page of the site, nor to anyone else", async () => {
    const doc = (
      await upload(owner, bytes("pdf", 250, 0x45), "in=default&name=Le%20plan%20%C3%A9.pdf")
    ).json();
    const res = await call("GET", owner, `/api/documents/${doc.id}/file`);
    expect(res.statusCode).toBe(200);
    expect(res.headers).toMatchObject({
      "content-type": "application/pdf",
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      "content-disposition": attachment("Le plan é.pdf"),
    });
    expect(res.rawPayload.length).toBe(250);
    expect((await call("GET", other, `/api/documents/${doc.id}/file`)).statusCode).toBe(404);
  });
});

describe("domain-model §8.1: finding documents by words (the owner, 2026-12-12)", () => {
  it("lists those whose title, caption, credit or file name hold every word typed, in any case", async () => {
    const shelf = await collection(owner, "Finding pictures");
    // Each with bytes of its own: the same bytes share one stored file, and its name.
    let fill = 0x30;
    const make = async (name: string, change: object) => {
      const res = await upload(owner, bytes("png", 200, fill++), `in=${shelf}&name=${name}`);
      expect(res.statusCode).toBe(201);
      await call("PATCH", owner, `/api/documents/${res.json().id}`, change);
      return res.json().id as string;
    };
    const lamb = await make("a.png", {
      title: "Lambs on the hill",
      caption: "The Shepherd's flock",
    });
    const field = await make("b.png", { title: "Ploughing", credit: "Open Bible Images" });
    const named = await make("shepherd-boy.png", {});
    const ids = async (q: string) =>
      (await call("GET", owner, `/api/documents?in=${shelf}&q=${encodeURIComponent(q)}`))
        .json()
        .documents.map((d: { id: string }) => d.id)
        .sort();
    expect(await ids("SHEPHERD")).toEqual([lamb, named].sort());
    expect(await ids("shepherd flock")).toEqual([lamb]);
    expect(await ids("open bible")).toEqual([field]);
    expect(await ids("100%")).toEqual([]);
    expect(await ids("")).toHaveLength(3);
  });
});

describe("domain-model §8.1: title, caption, rights and credit", () => {
  it("are changed, cleared when empty, and checked", async () => {
    const doc = (await upload(owner, bytes("pdf", 210, 0x46), "in=default&name=e.pdf")).json();
    const changed = await call("PATCH", owner, `/api/documents/${doc.id}`, {
      title: " The Exodus ",
      caption: "Route out of Egypt",
      rights: "licensed",
      license: "CC BY 4.0",
      credit: "Ancient World Mapping Center",
    });
    expect(changed.json()).toMatchObject({
      title: "The Exodus",
      caption: "Route out of Egypt",
      rights: "licensed",
      license: "CC BY 4.0",
      credit: "Ancient World Mapping Center",
    });
    const cleared = await call("PATCH", owner, `/api/documents/${doc.id}`, { caption: "  " });
    expect(cleared.json()).toMatchObject({ title: "The Exodus", caption: null });
    expect(
      (await call("PATCH", owner, `/api/documents/${doc.id}`, { rights: "mine" })).statusCode,
    ).toBe(400);
    expect(
      (await call("PATCH", other, `/api/documents/${doc.id}`, { title: "x" })).statusCode,
    ).toBe(404);
  });
});

describe("domain-model §8.1: copy, link and move", () => {
  it("links one document into several collections, copies it on the same file, and moves it", async () => {
    const a = await collection(owner, "Pocket");
    const b = await collection(owner, "Study");
    const doc = (await upload(owner, bytes("png", 220, 0x47), `in=${a}&name=f.png`)).json();
    await call("PATCH", owner, `/api/documents/${doc.id}`, { title: "Jerusalem" });

    // Linked: one document in both, an edit shows in both.
    const linked = await call("PUT", owner, `/api/documents/${doc.id}/collections`, {
      collections: [a, b],
    });
    expect(linked.json().collections).toEqual([a, b]);

    // Copied: a document of its own, on the same stored file.
    const copy = (
      await call("POST", owner, `/api/documents/${doc.id}/copies`, { collections: [b] })
    ).json();
    expect(copy).toMatchObject({ title: "Jerusalem", collections: [b] });
    expect(copy.id).not.toBe(doc.id);
    expect((await fileOf(copy.id)).id).toBe((await fileOf(doc.id)).id);
    await call("PATCH", owner, `/api/documents/${copy.id}`, { title: "Jerusalem, smaller" });
    expect((await call("GET", owner, `/api/documents/${doc.id}`)).json().title).toBe("Jerusalem");

    // Moved: out of one, into the other (here, only Study).
    const moved = await call("PUT", owner, `/api/documents/${doc.id}/collections`, {
      collections: [b],
    });
    expect(moved.json().collections).toEqual([b]);
  });

  it("reuses the stored file when the same bytes are uploaded again", async () => {
    const one = (await upload(owner, bytes("pdf", 230, 0x48), "in=default&name=g.pdf")).json();
    const two = (await upload(owner, bytes("pdf", 230, 0x48), "in=default&name=g2.pdf")).json();
    expect(two.id).not.toBe(one.id);
    expect((await fileOf(two.id)).id).toBe((await fileOf(one.id)).id);
    expect(two.file.name).toBe("g.pdf");
  });
});

describe("domain-model §8.1: taking out and deleting", () => {
  it("keeps a document in its other collections, deletes it from its last, then its file", async () => {
    const a = await collection(owner, "Keep A");
    const b = await collection(owner, "Keep B");
    const doc = (await upload(owner, bytes("pdf", 240, 0x49), `in=${a}&name=h.pdf`)).json();
    await call("PUT", owner, `/api/documents/${doc.id}/collections`, { collections: [a, b] });
    const copy = (
      await call("POST", owner, `/api/documents/${doc.id}/copies`, { collections: [] })
    ).json();
    const file = await fileOf(doc.id);

    const out = await call("DELETE", owner, `/api/documents/${doc.id}?from=${a}`);
    expect(out.json()).toEqual({ deleted: false, collections: [b] });
    // Asked to keep it, a document's last collection refuses.
    const kept = await call("DELETE", owner, `/api/documents/${doc.id}?from=${b}&keep=true`);
    expect([kept.statusCode, kept.json().code]).toEqual([409, "last-collection"]);
    const gone = await call("DELETE", owner, `/api/documents/${doc.id}?from=${b}`);
    expect(gone.json()).toEqual({ deleted: true, collections: [] });
    // The copy still uses the file.
    expect(await builds.store.get(file.key)).not.toBeNull();

    await call("DELETE", owner, `/api/documents/${copy.id}?from=default`);
    expect(await builds.store.get(file.key)).toBeNull();
    expect(await db.select().from(storedFile).where(eq(storedFile.id, file.id))).toEqual([]);
  });

  it("keeps a deleted collection's documents, in the default collection", async () => {
    const c = await collection(owner, "Short-lived");
    const doc = (await upload(owner, bytes("pdf", 260, 0x4a), `in=${c}&name=i.pdf`)).json();
    await call("DELETE", owner, `/api/document-collections/${c}`);
    const left = (await call("GET", owner, `/api/documents/${doc.id}`)).json();
    expect(left.collections).toEqual([]);
    const lists = (await call("GET", owner, "/api/document-collections")).json();
    expect(lists.unsorted).toBeGreaterThan(0);
  });
});

describe("upload helpers", () => {
  it("tell a file's type from its bytes", () => {
    expect(sniff(bytes("pdf"))).toBe("pdf");
    expect(sniff(bytes("png"))).toBe("png");
    expect(sniff(bytes("jpeg"))).toBe("jpeg");
    expect(sniff(bytes("text"))).toBeNull();
    expect(sniff(new Uint8Array())).toBeNull();
  });

  it("keep a safe file name", () => {
    expect(safeFileName("../../etc/passwd", "pdf")).toBe("passwd");
    expect(safeFileName('a<b>:"c"|?*.pdf', "pdf")).toBe("abc.pdf");
    expect(safeFileName("  ", "jpeg")).toBe("document.jpg");
    expect(safeFileName("..", "png")).toBe("document.png");
    expect(safeFileName(undefined, "pdf")).toBe("document.pdf");
  });

  it("name a download in ASCII and in full", () => {
    expect(attachment('Ré "x".pdf')).toBe(
      `attachment; filename="R_ _x_.pdf"; filename*=UTF-8''R%C3%A9%20%22x%22.pdf`,
    );
  });

  it("read the limits from the environment", () => {
    expect(documentSettingsFromEnv({})).toEqual({
      maxFileBytes: 50 * 1024 * 1024,
      storageBytes: 1024 * 1024 * 1024,
    });
    expect(documentSettingsFromEnv({ DOCUMENT_MAX_MB: "20", DOCUMENT_STORAGE_MB: "500" })).toEqual({
      maxFileBytes: 20 * 1024 * 1024,
      storageBytes: 500 * 1024 * 1024,
    });
    for (const bad of ["0", "96", "1.5", "lots"])
      expect(() => documentSettingsFromEnv({ DOCUMENT_MAX_MB: bad })).toThrow();
  });
});

/** A document's stored file. */
async function fileOf(documentId: string) {
  const [row] = await db
    .select({ file: storedFile })
    .from(document)
    .innerJoin(storedFile, eq(storedFile.id, document.fileId))
    .where(eq(document.id, documentId));
  if (!row) throw new Error(`no document ${documentId}`);
  return row.file;
}

describe("domain-model §8.1: the library", () => {
  it("is read by everyone and changed by no one", async () => {
    const [file] = await db
      .insert(storedFile)
      .values({ key: "library/abc", sha256: "abc", type: "png", size: 9, fileName: "map.png" })
      .returning();
    const [doc] = await db
      .insert(document)
      .values({ fileId: file?.id ?? "", title: "A library map" })
      .returning();
    const url = `/api/documents/${doc?.id}`;
    for (const cookie of [owner, other])
      expect((await call("GET", cookie, url)).json()).toMatchObject({ library: true });
    expect((await call("PATCH", owner, url, { title: "Mine" })).statusCode).toBe(404);
    expect((await call("PUT", owner, `${url}/collections`, { collections: [] })).statusCode).toBe(
      404,
    );
    expect((await call("POST", owner, `${url}/copies`, { collections: [] })).statusCode).toBe(404);
    expect((await call("DELETE", owner, `${url}?from=default`)).statusCode).toBe(404);
    const all = (await call("GET", owner, "/api/documents?in=all")).json();
    expect(all.documents.map((d: { id: string }) => d.id)).not.toContain(doc?.id);
  });
});
