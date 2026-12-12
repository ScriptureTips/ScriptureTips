import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  type Arrangement,
  arrangeJobId,
  type Book,
  buildPrefix,
  DEFAULT_LAYOUT,
  flipImage,
  flipJobId,
  type LayoutSettings,
  mirrorJobId,
  PREVIEW_CHAPTERS,
  type PreviewJob,
  previewImage,
  previewJobId,
  previewPrefix,
  printOf,
} from "@scripturetips/book";
import {
  and,
  type Database,
  document as documentTable,
  editionRelease,
  editionReleaseChapter,
  eq,
  pdfBuildRun,
  releasePreview,
  storedFile,
  translation,
  translationBook,
  translatorNote,
  user,
  verseText,
} from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { signIn, testAccounts } from "../auth/test-support.ts";
import { prepareBook } from "../prepare/prepare.ts";
import { LayoutBody } from "./layout-body.ts";
import { boostChapters, DECLARATION_VERSION } from "./release-build.service.ts";
import { testBuilds } from "./test-support.ts";

let db: Database;
let drop: () => Promise<void>;
let app: NestFastifyApplication;
let owner: string;
let ownerId: string;
let other: string;
let edition: string;
/** The edition's first release, made with it: `newRelease` copies it. */
let first: string;
const DAILY = 30;
const builds = testBuilds(DAILY);

/** The paper size editions are made with here. */
const PAGE = { width: 152, height: 229 };

/** Makes an edition of a compilation, with its first release. */
const newEdition = (title: string, compilation = "mine", page: object = PAGE) =>
  call("POST", "/api/editions", { compilation, title, page });

beforeAll(async () => {
  let url: string;
  ({ db, url, drop } = await testDatabase());
  for (const [catalogId, abbreviation] of [
    ["kjv", "KJV"],
    ["alt", "ALT"],
  ] as const) {
    const [t] = await db
      .insert(translation)
      .values({
        catalogId,
        abbreviation,
        name: `The ${abbreviation} translation`,
        language: "en",
        direction: "ltr",
        scheme: "kjv",
        licenseKey: "public-domain",
      })
      .returning();
    if (!t) throw new Error("no translation");
    await db.insert(translationBook).values([
      { translationId: t.id, book: "Joel", usfm: "JOL", position: 0, names: {} },
      { translationId: t.id, book: "Amos", usfm: "AMO", position: 1, names: {} },
    ]);
    const verses = [
      ...[1, 2, 3, 4, 5].map((chapter) => ["Joel", 29, chapter] as const),
      ...(catalogId === "kjv" ? [["Amos", 30, 1] as const] : []),
    ];
    for (const [book, n, chapter] of verses) {
      const start = n * 10_000_000 + chapter * 10_000 + 10;
      const [verse] = await db
        .insert(verseText)
        .values({
          translationId: t.id,
          book,
          chapter,
          verse: 1,
          canonical: [`${book}.${chapter}.1`],
          mapping: "same",
          canonicalRange: { start, end: start + 9 },
          headings: [],
          content: [`${abbreviation} ${book} ${chapter}:1.`, { type: "note", position: 0 }],
        })
        .returning();
      if (!verse) throw new Error("no verse");
      await db.insert(translatorNote).values({
        verseTextId: verse.id,
        position: 0,
        kind: "footnote",
        marker: "f",
        caller: "+",
        body: [`${abbreviation} note`],
      });
    }
  }
  const accounts = testAccounts();
  app = await createApp({ databaseUrl: url, accounts: accounts.settings, builds: builds.settings });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = await signIn(app, accounts.sent, "ed@example.com");
  await call("PUT", "/api/account", { handle: "bookmaker", name: "Edwin Author" });
  const [u] = await db.select().from(user).where(eq(user.email, "ed@example.com"));
  ownerId = u?.id ?? "";
  await call("POST", "/api/compilations", { title: "My Bible", abbreviation: "Mine", base: "kjv" });
  const made = (await newEdition("Family")).json();
  edition = made.edition.id;
  first = made.release.id;
  other = await signIn(app, accounts.sent, "other@example.com");
  await call("PUT", "/api/account", { handle: "other2", name: "Someone Else" }, other);
});

afterAll(async () => {
  await app?.close();
  await drop();
});

/**
 * A save as the editor sends it, from what's on the server now, so the tests below can say only
 * what they change. The tests of two devices (the end of this file) say their own base.
 */
async function based(url: string, payload: object, cookie: string): Promise<object> {
  const at =
    /^(\/api\/releases\/[^/]+)\/(arrangement|print|previews|pages\/([^/]+)\/([^/]+)(\/spread)?)$/.exec(
      url,
    );
  if (!at) return payload;
  const [, release, what, insert, page] = at;
  const get = async (path: string) =>
    (await app.inject({ method: "GET", url: path, headers: { cookie } })).json();
  if (what === "previews") {
    const build = (await get(`${release}`)).build;
    return { ...payload, base: build?.settings ?? (payload as { settings: object }).settings };
  }
  if (what === "print") {
    const build = (await get(`${release}`)).build;
    return { print: payload, base: build?.print ?? payload };
  }
  const view = await get(`${release}/arrangement`);
  const there = view.arrangement ?? { fixed: {}, inserts: [] };
  if (what === "arrangement")
    return { arrangement: payload, base: { arrangement: there, built: view.built ?? null } };
  const found = there.inserts.find((i: { id: string }) => i.id === insert);
  const design = page === "back" ? found?.back : found?.designs?.[String(page)];
  return { ...payload, base: design ?? null };
}

const call = async (
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
  cookie = owner,
) =>
  app.inject({
    method,
    url,
    headers: cookie ? { cookie } : {},
    ...(payload
      ? {
          payload:
            method === "PUT" || method === "POST" ? await based(url, payload, cookie) : payload,
        }
      : {}),
  });

const settings = (format: Partial<LayoutSettings["format"]> = {}): LayoutSettings => ({
  ...DEFAULT_LAYOUT,
  format: { ...DEFAULT_LAYOUT.format, ...format },
});

/** A new draft of the edition: a copy of its first release, named as no other is. */
const newRelease = async (of = first) => {
  const res = await call("POST", `/api/releases/${of}/copy`, { name: crypto.randomUUID() });
  expect(res.statusCode).toBe(201);
  return res.json().release.id as string;
};

const preview = (
  release: string,
  { layout = settings(), book = "Joel", boost = true, first = "right" } = {},
  cookie = owner,
) =>
  call(
    "POST",
    `/api/releases/${release}/previews`,
    { settings: layout, book, boost, first },
    cookie,
  );

/** Plays the worker's part for a preview: its page images, then the job done. */
async function finishPreview(job: PreviewJob, images = 2) {
  for (let n = 1; n <= images; n++)
    await builds.store.put(`${previewPrefix(job)}${previewImage(n)}`, `png ${n}`, "image/png");
  const queue = job.boost ? builds.queues.boost : builds.queues.preview;
  queue.finish(previewJobId(job), { pages: job.boost ? null : images, images });
}

/** A release's quick preview of Joel, from a right-hand page. */
const joel = (releaseId: string): PreviewJob => ({
  releaseId,
  book: "Joel",
  boost: true,
  first: "right",
});

/** A built text's page map (`pages.json`): ten pages, Joel 1–5 two to a chapter. */
const PAGE_MAP = Array.from({ length: 10 }, (_, i) => ({
  first: `Joel ${Math.floor(i / 2) + 1}:1`,
  last: `Joel ${Math.floor(i / 2) + 1}:${i % 2 === 0 ? 10 : 20}`,
  numbered: true,
  books: i === 0 ? ["Joel"] : [],
}));

/** The same text set on a wider page: six pages, a chapter to a page (the last two Joel 5). */
const WIDE_MAP = Array.from({ length: 6 }, (_, i) => ({
  first: `Joel ${Math.min(i + 1, 5)}:1`,
  last: `Joel ${Math.min(i + 1, 5)}:20`,
  numbered: true,
  books: i === 0 ? ["Joel"] : [],
}));

/**
 * Plays the worker's part for a full build: its three PDFs and the text it keeps for arranging
 * (book-designer.md §6.6), then the job done.
 */
async function finishBuild(release: string, pages = 120, map: readonly object[] = PAGE_MAP) {
  for (const f of ["print.pdf", "cover.pdf", "read.pdf", "text.pdf", "text-read.pdf"])
    await builds.store.put(`${buildPrefix(release)}${f}`, f, "application/pdf");
  await builds.store.put(
    `${buildPrefix(release)}pages.json`,
    JSON.stringify(map),
    "application/json",
  );
  builds.queues.full.finish(release, {
    pages,
    spine: 7.2,
    renderer: "typst 0.15.1",
    innerMargin: 19.5,
  });
}

const bookJson = async (key: string) =>
  JSON.parse(new TextDecoder().decode((await builds.store.get(key))?.body)) as Book;

/** The release's build now (book-designer.md §8). */
const buildOf = async (release: string) =>
  (await call("GET", `/api/releases/${release}`)).json().build;

/**
 * A release previewed with the settings and fully built with them, with nothing left waiting
 * but the arranging its build carried over. Its build.
 */
async function built(release: string, layout = settings(), map: readonly object[] = PAGE_MAP) {
  const res = await preview(release, { layout });
  expect(res.statusCode).toBe(201);
  await finishPreview(joel(release));
  const asked = await call("POST", `/api/releases/${release}/build`);
  expect(asked.statusCode).toBe(201);
  await prepareBook(db, builds.store, release);
  await finishBuild(release, 120, map);
  return buildOf(release);
}

const publish = (release: string, name = "Christmas", cookie = owner) =>
  call(
    "POST",
    `/api/releases/${release}/publish`,
    { name, declaration: DECLARATION_VERSION, accepted: true },
    cookie,
  );

/** A page design with one line of text. */
const text = (words: string, size = 12) => ({
  version: 1,
  layers: [
    {
      type: "text",
      id: "t",
      box: { x: 0.1, y: 0.1, w: 0.8, h: 0.1 },
      text: words,
      size,
      align: "center",
      bold: false,
      italic: false,
      color: "#000000",
    },
  ],
});

/** A picture leaf after `before` leaves of text: two pages each. */
const leaf = (id: string, before: number, leaves = 1) => ({
  id,
  after: 2 * before,
  leaves,
  paper: { kind: "gloss", gsm: 170 },
});

describe("an edition comes with its first release (book-designer.md §8)", () => {
  const license = (catalogId: string, licenseKey: string) =>
    db.update(translation).set({ licenseKey }).where(eq(translation.catalogId, catalogId));
  const chaptersOf = (release: string) =>
    db.select().from(editionReleaseChapter).where(eq(editionReleaseChapter.releaseId, release));

  it("copies the compilation's text, with its translations' notes, when it's made", async () => {
    const view = (await call("GET", `/api/releases/${first}`)).json();
    expect(view.release).toMatchObject({
      edition: { id: edition, title: "Family" },
      version: null,
      name: null,
      label: null,
      page: PAGE,
      publishedAt: null,
      books: [
        { osis: "Joel", chapters: 5 },
        { osis: "Amos", chapters: 1 },
      ],
      card: null,
    });
    expect(view.build).toMatchObject({ status: "none", needsBuild: true });
    expect(view.declaration).toBe(DECLARATION_VERSION);
    const [row] = await db.select().from(editionRelease).where(eq(editionRelease.id, first));
    // Collections are imported into it later (the Content tool).
    expect(row?.content).toMatchObject({ title: "My Bible", collections: [] });
    const chapters = await chaptersOf(first);
    expect(chapters).toHaveLength(6);
    expect(JSON.stringify(chapters)).toContain("KJV note");
  });

  it("prints its copy, whatever has changed since; its copies have the same", async () => {
    const frozen = await newRelease();
    await call("PUT", "/api/compilations/mine/books/Joel/source", { source: "alt" });
    await call("PATCH", "/api/compilations/mine", { title: "Renamed" });
    await built(frozen);
    const book = await bookJson(`${buildPrefix(frozen)}book.json`);
    expect(book.title).toBe("My Bible");
    expect(JSON.stringify(book.body)).toContain("KJV Joel 1:1.");
    expect(JSON.stringify(book.body)).not.toContain("ALT");
    // A copy is of the release, not the compilation.
    const later = await newRelease(frozen);
    expect(JSON.stringify(await chaptersOf(later))).not.toContain("ALT Joel 1:1.");
    // A new edition has the changes.
    const fresh = (await newEdition("Later")).json().release.id;
    expect(JSON.stringify(await chaptersOf(fresh))).toContain("ALT Joel 1:1.");
    for (const r of [later, fresh, frozen]) await call("DELETE", `/api/releases/${r}`);
  });

  it("isn't made when a license forbids the text, and nothing is saved", async () => {
    await license("alt", "not-recorded");
    const before = [
      (await db.select().from(editionRelease)).length,
      (await call("GET", "/api/editions")).json().editions.length,
    ];
    const res = await newEdition("Forbidden");
    expect([res.statusCode, res.json().code]).toEqual([400, "build-not-allowed"]);
    expect([
      (await db.select().from(editionRelease)).length,
      (await call("GET", "/api/editions")).json().editions.length,
    ]).toEqual(before);
    await license("alt", "public-domain");
  });

  it("isn't checked against the licenses again when it's printed: it was when it was made", async () => {
    // A copy: the first release stays as it was made, for the others to copy.
    const printed = await newRelease();
    await license("kjv", "not-recorded");
    const res = await preview(printed, { layout: settings({ width: 140 }) });
    expect(res.statusCode).toBe(201);
    await finishPreview(joel(printed));
    await license("kjv", "public-domain");
    await call("DELETE", `/api/releases/${printed}`);
  });

  it("is made on the paper size chosen, and its copies are named as no other release is", async () => {
    const made = await newEdition("Sizes", "mine", { width: 148, height: 210 });
    expect(made.statusCode).toBe(201);
    expect(made.json().release).toMatchObject({
      label: null,
      page: { width: 148, height: 210 },
      edition: { title: "Sizes" },
    });
    const original = made.json().release.id;
    const copy = (name: string) => call("POST", `/api/releases/${original}/copy`, { name });
    const pew = await copy("  Pew copy ");
    expect(pew.json().release).toMatchObject({
      label: "Pew copy",
      page: { width: 148, height: 210 },
    });
    const again = await copy("PEW COPY");
    expect([again.statusCode, again.json().code]).toEqual([409, "release-name-taken"]);
    expect((await copy("  ")).statusCode).toBe(400);
    const tiny = await newEdition("Tiny", "mine", { width: 10, height: 210 });
    expect([tiny.statusCode, tiny.json().code]).toEqual([400, "width-out-of-range"]);
    await call("DELETE", `/api/releases/${pew.json().release.id}`);
    // Its name is free again.
    const reused = await copy("Pew copy");
    expect(reused.statusCode).toBe(201);
    for (const r of [reused.json().release.id, original])
      await call("DELETE", `/api/releases/${r}`);
  });

  it("is renamed in the release, as its edition is, which all its releases share", async () => {
    const made = (await newEdition("Gifts")).json();
    const one = made.release.id;
    const two = await newRelease(one);
    const res = await call("PATCH", `/api/releases/${one}`, { title: "Gift Bibles", name: "Red" });
    expect(res.json().release).toMatchObject({ label: "Red", edition: { title: "Gift Bibles" } });
    expect((await call("GET", `/api/releases/${two}`)).json().release.edition.title).toBe(
      "Gift Bibles",
    );
    const taken = await call("PATCH", `/api/releases/${two}`, { name: "red" });
    expect([taken.statusCode, taken.json().code]).toEqual([409, "release-name-taken"]);
    const none = await call("PATCH", `/api/releases/${one}`, { name: null });
    expect(none.json().release.label).toBeNull();
    for (const r of [one, two]) await call("DELETE", `/api/releases/${r}`);
  });

  it("is its owner's alone", async () => {
    for (const [method, url, body] of [
      ["GET", `/api/releases/${first}`, undefined],
      ["DELETE", `/api/releases/${first}`, undefined],
      ["PATCH", `/api/releases/${first}`, { name: "Mine" }],
      ["POST", `/api/releases/${first}/copy`, { name: "Mine" }],
      ["GET", `/api/editions/${edition}/releases`, undefined],
      ["POST", `/api/editions/${edition}/releases`, { page: PAGE }],
    ] as const)
      expect((await call(method, url, body, other)).statusCode).toBe(404);
    expect((await preview(first, {}, other)).statusCode).toBe(404);
    expect((await call("GET", "/api/releases", undefined, other)).json().releases).toEqual([]);
  });

  it("is deleted with its build, previews and files; the edition with its last", async () => {
    const doomed = await newRelease();
    await built(doomed, settings({ width: 130 }));
    expect(await builds.store.list(buildPrefix(doomed))).not.toEqual([]);
    expect((await call("DELETE", `/api/releases/${doomed}`)).statusCode).toBe(204);
    expect(await builds.store.list(buildPrefix(doomed))).toEqual([]);
    expect(
      await db.select().from(releasePreview).where(eq(releasePreview.releaseId, doomed)),
    ).toEqual([]);
    expect((await call("GET", `/api/releases/${doomed}`)).statusCode).toBe(404);
    expect((await call("GET", `/api/editions/${edition}`)).statusCode).toBe(200);
    const alone = (await newEdition("Alone")).json();
    await call("DELETE", `/api/releases/${alone.release.id}`);
    expect((await call("GET", `/api/editions/${alone.edition.id}`)).statusCode).toBe(404);
  });

  it("are listed by edition, for Bible printing", async () => {
    const listed = (await call("GET", "/api/releases")).json().releases;
    expect(listed.some((r: { id: string }) => r.id === first)).toBe(true);
    expect(new Set(listed.map((r: { edition: { id: string } }) => r.edition.id))).toContain(
      edition,
    );
  });
});

describe("Make a copy (book-designer.md §8)", () => {
  it("copies the content, the settings and print settings, and the arrangement with its designs; not the build", async () => {
    const original = await newRelease();
    await built(original, settings({ width: 133 }));
    await call("PUT", `/api/releases/${original}/print`, { binding: "case", caliper: 0.05 });
    await call("PUT", `/api/releases/${original}/arrangement`, {
      fixed: {},
      inserts: [leaf("a", 2)],
    });
    await call("PUT", `/api/releases/${original}/pages/a/0`, { design: text("Copied") });
    const res = await call("POST", `/api/releases/${original}/copy`, { name: "Pocket" });
    expect(res.statusCode).toBe(201);
    const copy = res.json().release;
    expect(copy).toMatchObject({ version: null, label: "Pocket", edition: { id: edition } });
    const build = await buildOf(copy.id);
    expect(build).toMatchObject({
      status: "none",
      builtSettings: null,
      ready: false,
      needsBuild: true,
      print: { binding: "case", caliper: 0.05 },
      arrangement: { revision: 1, made: 0 },
    });
    expect(build.settings.format.width).toBe(133);
    expect(await builds.store.list(buildPrefix(copy.id))).toEqual([]);
    expect(await chapterCount(copy.id)).toBe(await chapterCount(original));
    // Its leaves wait for its own build, which anchors them to its text.
    const arranged = await call("GET", `/api/releases/${copy.id}/arrangement`);
    expect([arranged.statusCode, arranged.json().code]).toEqual([409, "file-not-ready"]);
    await built(copy.id, build.settings);
    const after = (await call("GET", `/api/releases/${copy.id}/arrangement`)).json();
    expect(after.arrangement.inserts).toEqual([
      { ...leaf("a", 2), anchor: "Joel 2:20", designs: { "0": text("Copied") } },
    ]);
    // Its PDFs are made when they're asked for, not after the build (the owner, 2026-12-12).
    expect(after.build.arrangement).toMatchObject({ revision: 2, status: "none" });
    expect((await call("POST", `/api/releases/${copy.id}/arrange`)).statusCode).toBe(201);
    builds.queues.arrange.finish(arrangeJobId({ releaseId: copy.id, revision: 2 }), {
      revision: 2,
      pages: 12,
      spine: 0.9,
    });
    for (const r of [copy.id, original]) await call("DELETE", `/api/releases/${r}`);
  });
});

const chapterCount = async (release: string) =>
  (
    await db
      .select()
      .from(editionReleaseChapter)
      .where(eq(editionReleaseChapter.releaseId, release))
  ).length;

describe("previews (book-designer.md §8, the build editor)", () => {
  let release: string;
  const job = (over: Partial<PreviewJob> = {}): PreviewJob => ({ ...joel(release), ...over });
  const state = async (key: PreviewJob) =>
    (
      await call(
        "GET",
        `/api/releases/${release}/previews/${key.book}/${key.boost ? "boost" : "full"}/${key.first}`,
      )
    ).json().preview;

  it("saves the settings on the release and queues a quick preview of the book's start", async () => {
    release = await newRelease();
    const res = await preview(release);
    expect(res.statusCode).toBe(201);
    expect(res.json().build).toMatchObject({
      settings: settings(),
      status: "none",
      downloaded: false,
      needsBuild: true,
    });
    expect(res.json().preview).toMatchObject({ status: "queued", images: 0, boost: true });
    expect(builds.queues.boost.added.at(-1)).toEqual({ id: previewJobId(job()), job: job() });
    const book = await bookJson(`${previewPrefix(job())}book.json`);
    // Only the book's pages, and in quick mode only its first chapters (all of this short one).
    expect(JSON.stringify(book)).not.toContain("Amos");
    expect(JSON.stringify(book)).toContain("Joel 1:1.");
    const [row] = await db.select().from(editionRelease).where(eq(editionRelease.id, release));
    expect(row?.settings).toEqual(settings());
  });

  it("allows one preview at a time per user", async () => {
    const res = await preview(release, { book: "Amos" });
    expect([res.statusCode, res.json().code]).toEqual([409, "preview-in-progress"]);
  });

  it("keeps the settings while one of their previews is being made", async () => {
    const res = await preview(release, { layout: settings({ width: 140 }) });
    expect([res.statusCode, res.json().code]).toEqual([409, "preview-in-progress"]);
    expect((await buildOf(release)).settings).toEqual(settings());
  });

  it("shows the preview's pages once it's made", async () => {
    builds.queues.boost.start(previewJobId(job()));
    expect((await state(job())).status).toBe("building");
    await finishPreview(job());
    expect(await state(job())).toMatchObject({ status: "done", images: 2, pages: null });
    const page = await call("GET", `/api/releases/${release}/previews/Joel/boost/right/2`);
    expect([page.statusCode, page.headers["content-type"], page.body]).toEqual([
      200,
      "image/png",
      "png 2",
    ]);
    const missing = await call("GET", `/api/releases/${release}/previews/Joel/boost/right/3`);
    expect(missing.statusCode).toBe(404);
  });

  it("isn't made again with the same settings", async () => {
    const queued = builds.queues.boost.added.length;
    const res = await preview(release);
    expect(res.json().preview.status).toBe("done");
    expect(builds.queues.boost.added).toHaveLength(queued);
  });

  it("previews the whole book on its own queue, from a left page if asked", async () => {
    const res = await preview(release, { boost: false, first: "left" });
    expect(res.statusCode).toBe(201);
    const key = job({ boost: false, first: "left" });
    expect(builds.queues.preview.added.at(-1)?.id).toBe(previewJobId(key));
    expect(JSON.stringify(await bookJson(`${previewPrefix(key)}book.json`))).toContain("Joel 5:1.");
    await finishPreview(key, 4);
    expect(await state(key)).toMatchObject({ status: "done", pages: 4, images: 4 });
  });

  it("keeps the previews when only the print settings change: they don't change the pages", async () => {
    const res = await preview(release, { layout: settings({ binding: "case", caliper: 0.05 }) });
    expect(res.json().preview.status).toBe("done");
    expect(res.json().build.settings.format.binding).toBe("case");
    expect(await state(job({ boost: false, first: "left" }))).toMatchObject({ status: "done" });
  });

  it("drops the previews of the settings before, with their files, when the settings change", async () => {
    const res = await preview(release, { layout: settings({ width: 140 }) });
    expect(res.statusCode).toBe(201);
    expect(res.json().preview.status).toBe("queued");
    const rows = await db
      .select()
      .from(releasePreview)
      .where(eq(releasePreview.releaseId, release));
    expect(rows.map((r) => [r.book, r.boost, r.first])).toEqual([["Joel", true, "right"]]);
    const kept = await builds.store.list(`${buildPrefix(release)}previews/`);
    expect(kept.some((k) => k.includes("page-"))).toBe(false);
    const gone = await call("GET", `/api/releases/${release}/previews/Joel/full/left`);
    expect([gone.statusCode, gone.json().code]).toEqual([404, "unknown-preview"]);
    await finishPreview(job());
  });

  it("reports a failed or lost preview, and makes it again when asked", async () => {
    const key = job({ book: "Amos" });
    const layout = settings({ width: 140 });
    expect((await preview(release, { layout, book: "Amos" })).statusCode).toBe(201);
    builds.queues.boost.fail(previewJobId(key), "Typst said no");
    expect(await state(key)).toMatchObject({ status: "failed", error: "Typst said no" });
    expect((await preview(release, { layout, book: "Amos" })).json().preview.status).toBe("queued");
    builds.queues.boost.lose(previewJobId(key));
    expect(await state(key)).toMatchObject({ status: "failed", error: "lost" });
  });

  it("refuses settings a book can't be set with, and a book the release hasn't", async () => {
    const tiny = await preview(release, { layout: settings({ width: 10 }) });
    expect(tiny.statusCode).toBe(400);
    expect(tiny.json().code).toMatch(/./);
    const unknown = await preview(release, { book: "Obad" });
    expect([unknown.statusCode, unknown.json().code]).toEqual([404, "unknown-book"]);
  });
});

describe("a quick preview's chapters (book-designer.md §8)", () => {
  // Each word printed twice: as plain text, and as a word element with a Strong's number.
  const chapter = (...words: string[]) => ({
    verses: words.map((w) => ({
      content: [
        { type: "block", marker: "p" },
        w,
        { type: "char", marker: "w", content: [w], attributes: { strong: "H1961" } },
      ],
    })),
  });
  it("sets whole chapters until they hold enough to fill its two pages", () => {
    // 10, 6 and 8 printed characters: the markup's types, markers and attributes don't count.
    const chapters = [chapter("abcde"), chapter("abc"), chapter("abcd")];
    expect(boostChapters(chapters, 10)).toBe(1);
    expect(boostChapters(chapters, 11)).toBe(2);
    expect(boostChapters(chapters, 16)).toBe(2);
    expect(boostChapters(chapters, 17)).toBe(3);
  });
  it("sets the whole book when it's shorter, and one chapter at least", () => {
    expect(boostChapters([chapter("ab")], 1000)).toBe(1);
    expect(boostChapters([chapter("ab"), chapter("ab")], 0)).toBe(1);
  });
});

describe("full PDF builds (book-designer.md §8, Build PDF)", () => {
  let release: string;
  const build = () => call("POST", `/api/releases/${release}/build`);
  const file = (name: string) => call("GET", `/api/releases/${release}/files/${name}`);
  const current = () => buildOf(release);

  it("describes the whole release in its settings, title and credits too", async () => {
    release = await newRelease();
    await preview(release, { layout: settings({ width: 127, height: 203 }) });
    await finishPreview(joel(release));
    const asked = await build();
    expect([asked.statusCode, asked.json().build.status]).toEqual([201, "queued"]);
    expect(asked.json().build.builtSettings.format).toMatchObject({ width: 127, height: 203 });
    expect(builds.queues.full.added.at(-1)).toEqual({ id: release, job: { releaseId: release } });
    // Answered at once: the description is written apart from the request (apps/api/src/prepare).
    expect(await builds.store.get(`${buildPrefix(release)}book.json`)).toBeNull();
    await prepareBook(db, builds.store, release);
    const book = await bookJson(`${buildPrefix(release)}book.json`);
    expect(book.format).toMatchObject({ width: 127, height: 203 });
    expect(JSON.stringify(book)).toContain("Amos");
    expect(book.body.some((e) => e.type === "credits")).toBe(true);
  });

  it("is one at a time, and nothing is ready to download until it's done", async () => {
    const again = await build();
    expect([again.statusCode, again.json().code]).toEqual([409, "build-in-progress"]);
    expect((await file("print.pdf")).statusCode).toBe(404);
    const sizes = await call("GET", `/api/releases/${release}/files`);
    expect([sizes.statusCode, sizes.json().code]).toEqual([404, "file-not-ready"]);
  });

  it("reports what it made", async () => {
    await finishBuild(release);
    expect(await current()).toMatchObject({
      status: "done",
      pages: 120,
      spine: 7.2,
      renderer: "typst 0.15.1",
      innerMargin: 19.5,
      downloaded: false,
    });
    const res = await build();
    expect([res.statusCode, res.json().code]).toEqual([409, "file-exists"]);
    const [row] = await db.select().from(editionRelease).where(eq(editionRelease.id, release));
    expect(row?.publishedAt).toBeNull();
    expect((await call("GET", `/api/releases/${release}`)).json().release.card).toEqual({
      width: 127,
      height: 203,
      margins: DEFAULT_LAYOUT.format.margins,
      pages: 120,
      binding: "perfect",
    });
  });

  it("tells the sizes of its PDFs, for Export PDF", async () => {
    const res = await call("GET", `/api/releases/${release}/files`);
    expect(res.statusCode).toBe(200);
    // The test worker stores each file's name as its content.
    expect(res.json().files).toEqual({
      "cover.pdf": "cover.pdf".length,
      "print.pdf": "print.pdf".length,
      "read.pdf": "read.pdf".length,
      // Only a saddle-stitched book has its sheets.
      "booklets.pdf": null,
    });
    expect((await current()).downloaded).toBe(false);
  });

  it("counts as downloaded once the print or reading PDF is, not the cover", async () => {
    const cover = await file("cover.pdf");
    expect([cover.statusCode, cover.headers["content-disposition"]]).toEqual([
      200,
      'attachment; filename="mine-draft-cover.pdf"',
    ]);
    expect((await current()).downloaded).toBe(false);
    expect((await file("read.pdf")).body).toBe("read.pdf");
    expect((await current()).downloaded).toBe(true);
    expect((await file("book.json")).statusCode).toBe(400);
  });

  it("reports a failed build, which can be asked for again", async () => {
    const own = await newRelease();
    await preview(own, { layout: settings({ width: 133 }) });
    await finishPreview(joel(own));
    await call("POST", `/api/releases/${own}/build`);
    builds.queues.full.fail(own, "out of memory");
    expect(await buildOf(own)).toMatchObject({
      status: "failed",
      error: "out of memory",
      needsBuild: true,
    });
    const again = await call("POST", `/api/releases/${own}/build`);
    expect(again.json().build).toMatchObject({ status: "queued", error: null });
    builds.queues.full.lose(own);
    expect(await buildOf(own)).toMatchObject({
      status: "failed",
      error: "lost",
    });
    await call("DELETE", `/api/releases/${own}`);
  });

  it(`is refused past ${DAILY} in 24 hours; previews don't count`, async () => {
    const own = await newRelease();
    await preview(own, { layout: settings({ width: 134 }) });
    await finishPreview(joel(own));
    const runs = await db.select().from(pdfBuildRun).where(eq(pdfBuildRun.userId, ownerId));
    await db
      .insert(pdfBuildRun)
      .values(Array.from({ length: DAILY - runs.length }, () => ({ userId: ownerId })));
    const res = await call("POST", `/api/releases/${own}/build`);
    expect([res.statusCode, res.json()]).toEqual([
      429,
      { code: "daily-build-limit", limit: DAILY },
    ]);
    await db.delete(pdfBuildRun).where(eq(pdfBuildRun.userId, ownerId));
    await call("DELETE", `/api/releases/${own}`);
  });
});

describe("publishing a release (book-designer.md §8, Publish)", () => {
  let release: string;

  it("needs its print or reading PDF downloaded first", async () => {
    release = await newRelease();
    await built(release, settings({ width: 141 }));
    const res = await publish(release);
    expect([res.statusCode, res.json().code]).toEqual([409, "not-downloaded"]);
  });

  it("needs the declaration accepted, in its current wording, and a name", async () => {
    await call("GET", `/api/releases/${release}/files/print.pdf`);
    const base = { name: "Christmas", declaration: DECLARATION_VERSION };
    for (const [body, status] of [
      [{ ...base, accepted: false }, 400],
      [{ ...base, name: " ", accepted: true }, 400],
      [{ ...base, declaration: DECLARATION_VERSION + 1, accepted: true }, 409],
    ] as const) {
      const res = await call("POST", `/api/releases/${release}/publish`, body);
      expect(res.statusCode).toBe(status);
    }
  });

  it("takes the edition's next version, and keeps the name and declaration", async () => {
    const res = await publish(release);
    expect(res.statusCode).toBe(201);
    expect(res.json().release).toMatchObject({
      version: 1,
      name: "Christmas",
      publishedAt: expect.any(String),
      card: { width: 141 },
    });
    const [row] = await db.select().from(editionRelease).where(eq(editionRelease.id, release));
    expect(row).toMatchObject({ declaration: DECLARATION_VERSION, buildStatus: "done" });
    expect(row?.declaredAt).toEqual(row?.publishedAt);
  });

  it("keeps its PDFs and settings, and no previews", async () => {
    const kept = await builds.store.list(buildPrefix(release));
    expect(kept.some((k) => k.includes("/previews/"))).toBe(false);
    expect(kept.some((k) => k.endsWith("print.pdf"))).toBe(true);
    expect((await buildOf(release)).settings.format.width).toBe(141);
    expect(
      await db.select().from(releasePreview).where(eq(releasePreview.releaseId, release)),
    ).toEqual([]);
  });

  it("is locked: no previews, builds, print settings, arrangement or second publishing", async () => {
    for (const res of [
      await preview(release),
      await call("POST", `/api/releases/${release}/build`),
      await call("PUT", `/api/releases/${release}/print`, { binding: "case", caliper: 0.05 }),
      await call("PUT", `/api/releases/${release}/arrangement`, { fixed: {}, inserts: [] }),
      await call("PATCH", `/api/releases/${release}`, { name: "Renamed" }),
      await publish(release),
    ])
      expect([res.statusCode, res.json().code]).toEqual([409, "release-published"]);
  });

  it("can be copied, to a draft with its settings", async () => {
    const res = await call("POST", `/api/releases/${release}/copy`, { name: "After Christmas" });
    expect(res.statusCode).toBe(201);
    expect(res.json().release).toMatchObject({ version: null, name: null, publishedAt: null });
    await call("DELETE", `/api/releases/${res.json().release.id}`);
  });

  it("downloads its PDFs under its version", async () => {
    const res = await call("GET", `/api/releases/${release}/files/print.pdf`);
    expect([res.statusCode, res.headers["content-disposition"]]).toEqual([
      200,
      'attachment; filename="mine-v1-print.pdf"',
    ]);
    const draft = await newRelease();
    expect((await call("GET", `/api/releases/${draft}/files/print.pdf`)).statusCode).toBe(404);
    await call("DELETE", `/api/releases/${draft}`);
  });

  it("numbers the edition's next one after it, and lists published ones first", async () => {
    const next = await newRelease();
    await built(next, settings({ width: 142 }));
    await call("GET", `/api/releases/${next}/files/read.pdf`);
    expect((await publish(next, "Christmas")).json().release.version).toBe(2);
    const draft = await newRelease();
    const listed = (await call("GET", `/api/editions/${edition}/releases`)).json().releases;
    expect(
      listed.slice(0, 3).map((r: { id: string; version: number | null }) => [r.id, r.version]),
    ).toEqual([
      [next, 2],
      [release, 1],
      [draft, null],
    ]);
  });
});

describe("book-designer.md §8: one build per release, made again when the settings change it", () => {
  it("needs a build until it has one, and again once the settings change what's set (needsBuild)", async () => {
    const release = await newRelease();
    expect(await buildOf(release)).toMatchObject({ status: "none", needsBuild: true });
    const made = await built(release, settings({ width: 136 }));
    expect(made).toMatchObject({ status: "done", needsBuild: false, ready: true });
    const changed = await preview(release, { layout: settings({ width: 137 }) });
    expect(changed.json().build).toMatchObject({
      status: "done",
      needsBuild: true,
      ready: false,
      builtSettings: { format: { width: 136 } },
    });
    // Its PDFs are of the settings before: not to be downloaded.
    const file = await call("GET", `/api/releases/${release}/files/print.pdf`);
    expect([file.statusCode, file.json().code]).toEqual([404, "file-not-ready"]);
    await finishPreview(joel(release));
    // Back to the settings it was built with: it's ready again, nothing made.
    const back = await preview(release, { layout: settings({ width: 136 }) });
    expect(back.json().build).toMatchObject({ needsBuild: false, ready: true });
    await finishPreview(joel(release));
    await call("DELETE", `/api/releases/${release}`);
  });

  it("refuses changes to its arrangement and pages while it needs a build (409 needs-build)", async () => {
    const release = await newRelease();
    await built(release, settings({ width: 138 }));
    const at = `/api/releases/${release}`;
    expect(
      (await call("PUT", `${at}/arrangement`, { fixed: {}, inserts: [leaf("a", 2)] })).statusCode,
    ).toBe(200);
    await preview(release, { layout: settings({ width: 139 }) });
    await finishPreview(joel(release));
    for (const res of [
      await call("PUT", `${at}/arrangement`, { fixed: {}, inserts: [] }),
      await call("PUT", `${at}/pages/a/0`, { design: text("Late") }),
      await call("PUT", `${at}/pages/a/0/spread`, { spread: false, design: text("Late") }),
      await call("POST", `${at}/arrange`),
    ])
      expect([res.statusCode, res.json().code]).toEqual([409, "needs-build"]);
    // Still shown as it was, read-only.
    const shown = await call("GET", `${at}/arrangement`);
    expect(shown.statusCode).toBe(200);
    expect(shown.json().arrangement.inserts).toHaveLength(1);
    expect(shown.json().build.needsBuild).toBe(true);
    await call("DELETE", at);
  });

  it("carries the arrangement over to a build of another width: leaves follow their verses, text is resized (reanchor)", async () => {
    const release = await newRelease();
    await built(release, settings({ width: 120 }));
    const at = `/api/releases/${release}`;
    // After Joel 2:20, the fourth page.
    await call("PUT", `${at}/arrangement`, {
      fixed: {},
      inserts: [{ ...leaf("a", 2), anchor: "Genesis 1:1" }, leaf("b", 5)],
    });
    await call("PUT", `${at}/pages/a/0`, { design: text("Wider", 20) });
    expect((await call("POST", `${at}/arrange`)).statusCode).toBe(201);
    builds.queues.arrange.finish(arrangeJobId({ releaseId: release, revision: 2 }), {
      revision: 2,
      pages: 14,
      spine: 0.9,
    });
    // Set again half as wide again: Joel 2:20 now ends the second page.
    const rebuilt = await built(release, settings({ width: 180 }), WIDE_MAP);
    expect(rebuilt).toMatchObject({
      status: "done",
      needsBuild: false,
      moved: [
        { insert: "a", anchor: "Joel 2:20", from: 5, to: 3 },
        { insert: "b", anchor: "Joel 5:20", from: 11, to: 7 },
      ],
      arrangement: { revision: 3, made: 0, status: "none" },
    });
    const view = (await call("GET", `${at}/arrangement`)).json();
    expect((await call("POST", `${at}/arrange`)).statusCode).toBe(201);
    expect(view.arrangement.inserts).toEqual([
      { ...leaf("a", 1), anchor: "Joel 2:20", designs: { "0": text("Wider", 30) } },
      { ...leaf("b", 3), anchor: "Joel 5:20" },
    ]);
    const [row] = await db.select().from(editionRelease).where(eq(editionRelease.id, release));
    expect(row?.designWidth).toBe(180);
    expect(builds.queues.arrange.added.at(-1)?.job).toMatchObject({
      releaseId: release,
      revision: 3,
      arrangement: view.arrangement,
    });
    builds.queues.arrange.finish(arrangeJobId({ releaseId: release, revision: 3 }), {
      revision: 3,
      pages: 10,
      spine: 0.9,
    });
    // The leaves moved are told until they're dismissed, or the arrangement is next saved.
    expect((await call("GET", `${at}/arrangement`)).json().build.moved).toHaveLength(2);
    expect((await call("DELETE", `${at}/moved`)).statusCode).toBe(204);
    expect((await call("GET", `${at}/arrangement`)).json().build.moved).toEqual([]);
    const saved = await call("PUT", `${at}/arrangement`, view.arrangement);
    expect(saved.json().build.moved).toEqual([]);
    expect(saved.json().arrangement.inserts[0].designs).toEqual({ "0": text("Wider", 30) });
    await call("DELETE", at);
  });
});

describe("arranging a built print (book-designer.md §6.6)", () => {
  let release: string;
  const path = () => `/api/releases/${release}`;
  const current = () => buildOf(release);

  it("starts with none: the text's own pages, and its page map", async () => {
    release = await newRelease();
    await built(release);
    const res = await call("GET", `${path()}/arrangement`);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.arrangement).toEqual({ fixed: {}, inserts: [] });
    expect(body.plan.pages).toHaveLength(10);
    expect(body.map).toEqual(PAGE_MAP);
    expect(body.build).toMatchObject({
      arrangement: { revision: 0, made: 0, status: "none" },
      ready: true,
    });
  });

  it("saves one, anchored to the text by the server, and its PDFs wait until made again", async () => {
    const res = await call("PUT", `${path()}/arrangement`, {
      fixed: {},
      inserts: [{ ...leaf("a", 2), anchor: "Genesis 1:1" }],
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.arrangement.inserts[0].anchor).toBe("Joel 2:20");
    expect(body.plan.pages).toHaveLength(12);
    expect(body.build).toMatchObject({
      arrangement: { revision: 1, made: 0 },
      ready: false,
      downloaded: false,
    });
    const file = await call("GET", `${path()}/files/print.pdf`);
    expect([file.statusCode, file.json().code]).toEqual([404, "file-not-ready"]);
    const published = await publish(release);
    expect([published.statusCode, published.json().code]).toEqual([409, "file-not-ready"]);
  });

  it("refuses one that doesn't fit the text, with the reason", async () => {
    const res = await call("PUT", `${path()}/arrangement`, { fixed: {}, inserts: [leaf("a", 6)] });
    expect([res.statusCode, res.json().code]).toEqual([400, "insert-out-of-range"]);
    const fixed = await call("PUT", `${path()}/arrangement`, { fixed: { "1": 2 }, inserts: [] });
    // Booklets are a saddle stitch's: this book is perfect bound.
    expect([fixed.statusCode, fixed.json().code]).toEqual([400, "booklet-size-invalid"]);
    expect((await current()).arrangement.revision).toBe(1);
  });

  it("makes its PDFs again from the kept text, one job per save, and none twice", async () => {
    const res = await call("POST", `${path()}/arrange`);
    expect([res.statusCode, res.json().build.arrangement.status]).toEqual([201, "queued"]);
    const inner = DEFAULT_LAYOUT.format.margins.inner;
    expect(builds.queues.arrange.added.at(-1)).toEqual({
      id: arrangeJobId({ releaseId: release, revision: 1 }),
      job: {
        releaseId: release,
        revision: 1,
        print: printOf(DEFAULT_LAYOUT.format),
        documents: {},
        arrangement: { fixed: {}, inserts: [{ ...leaf("a", 2), anchor: "Joel 2:20" }] },
        innerExtra: Math.round((19.5 - inner) / 0.5) * 0.5,
      },
    });
    // Not while it's being made: no other save, build or deletion.
    const save = await call("PUT", `${path()}/arrangement`, { fixed: {}, inserts: [] });
    expect([save.statusCode, save.json().code]).toEqual([409, "arrange-in-progress"]);
    const removed = await call("DELETE", path());
    expect([removed.statusCode, removed.json().code]).toEqual([409, "build-in-progress"]);
    const rebuild = await call("POST", `${path()}/build`);
    expect([rebuild.statusCode, rebuild.json().code]).toEqual([409, "build-in-progress"]);
    builds.queues.arrange.finish(arrangeJobId({ releaseId: release, revision: 1 }), {
      revision: 1,
      pages: 12,
      spine: 0.9,
    });
    expect(await current()).toMatchObject({
      pages: 12,
      spine: 0.9,
      arrangement: { revision: 1, made: 1, status: "done", error: null },
      ready: true,
    });
    expect((await call("GET", `${path()}/files/print.pdf`)).statusCode).toBe(200);
    const again = await call("POST", `${path()}/arrange`);
    expect([again.statusCode, again.json().code]).toEqual([409, "file-exists"]);
  });

  it("reports one that failed, and is made again when asked", async () => {
    await call("PUT", `${path()}/arrangement`, { fixed: {}, inserts: [] });
    await call("POST", `${path()}/arrange`);
    builds.queues.arrange.fail(arrangeJobId({ releaseId: release, revision: 2 }), "boom");
    expect(await current()).toMatchObject({
      arrangement: { revision: 2, made: 1, status: "failed", error: "boom" },
      ready: false,
    });
    expect((await call("POST", `${path()}/arrange`)).statusCode).toBe(201);
  });

  it("places the owner's documents on picture pages, and nobody else's (book-designer.md §6.6)", async () => {
    // Its own release: the others in this suite leave theirs mid-way.
    release = await newRelease();
    await built(release);
    const [file] = await db
      .insert(storedFile)
      .values({
        ownerId,
        key: "documents/test/map",
        sha256: "a".repeat(64),
        type: "png",
        size: 10,
        fileName: "map.png",
        status: "ready",
        pages: 1,
        width: 1000,
        height: 800,
      })
      .returning();
    const [mine] = await db
      .insert(documentTable)
      .values({ ownerId, fileId: file?.id ?? "" })
      .returning();
    await call("PUT", `${path()}/arrangement`, {
      fixed: {},
      inserts: [
        { ...leaf("a", 2), anchor: null },
        { ...leaf("b", 2), anchor: null },
      ],
    });
    const design = (document: string) => ({
      document,
      documentPage: 1,
      fit: "fit",
      area: "margins",
      caption: "A map",
    });
    const put = (document: string, insert = "a") =>
      call("PUT", `${path()}/pages/${insert}/0`, { design: design(document) });
    const missing = await put("22222222-2222-4222-8222-222222222222");
    expect([missing.statusCode, missing.json().code]).toEqual([400, "design-document-missing"]);
    const bad = await call("PUT", `${path()}/pages/a/0`, { design: { document: "x" } });
    expect([bad.statusCode, bad.json().code]).toEqual([400, "design-invalid"]);
    const saved = await put(mine?.id ?? "");
    expect(saved.statusCode).toBe(200);
    expect(saved.json().arrangement.inserts[0].designs["0"]).toMatchObject({ caption: "A map" });
    // Another account's document is the same as none: it isn't theirs to print.
    const [theirs] = await db.select().from(user).where(eq(user.email, "other@example.com"));
    const [stolen] = await db
      .insert(documentTable)
      .values({ ownerId: theirs?.id ?? "", fileId: file?.id ?? "" })
      .returning();
    const refused = await put(stolen?.id ?? "");
    expect([refused.statusCode, refused.json().code]).toEqual([400, "design-document-missing"]);
    // One of the library's is anyone's to print, and its job carries the credit it asks for.
    const [shared] = await db
      .insert(documentTable)
      .values({ fileId: file?.id ?? "", rights: "licensed", credit: "Map © someone" })
      .returning();
    expect((await put(shared?.id ?? "", "b")).statusCode).toBe(200);
    // Making the PDFs gives the worker where its documents are kept.
    const arranged = await call("POST", `${path()}/arrange`);
    expect(arranged.statusCode).toBe(201);
    expect(builds.queues.arrange.added.at(-1)?.job).toMatchObject({
      documents: {
        [mine?.id ?? ""]: { key: "documents/test/map", type: "png", pages: 1 },
        [shared?.id ?? ""]: { credit: "Map © someone" },
      },
      arrangement: {
        inserts: [
          { designs: { "0": { document: mine?.id, caption: "A map" } } },
          { designs: { "0": { document: shared?.id } } },
        ],
      },
    });
  });

  it("places the owner's documents from element designs too (book-designer.md §3.3, §6.6)", async () => {
    release = await newRelease();
    await built(release);
    /** A document of someone's, with its own stored file. */
    const add = async (holder: string, name: string, type: "pdf" | "png", pages: number) => {
      const [file] = await db
        .insert(storedFile)
        .values({
          ownerId: holder,
          key: `documents/test/${name}`,
          sha256: name.padEnd(64, "0"),
          type,
          size: 10,
          fileName: `${name}.${type}`,
          status: "ready",
          pages,
        })
        .returning();
      const [made] = await db
        .insert(documentTable)
        .values({ ownerId: holder, fileId: file?.id ?? "" })
        .returning();
      return made?.id ?? "";
    };
    const picture = await add(ownerId, "picture", "png", 1);
    const plates = await add(ownerId, "plates", "pdf", 3);
    const [them] = await db.select().from(user).where(eq(user.email, "other@example.com"));
    const theirs = await add(them?.id ?? "", "theirs", "png", 1);
    const image = (id: string, asset: string | null, assetPage = 1) => ({
      type: "image",
      id,
      box: { x: 0.1, y: 0.1, w: 0.5, h: 0.3 },
      asset,
      assetPage,
      fit: "fill",
      zoom: 1,
      focus: { x: 0.5, y: 0.5 },
    });
    await call("PUT", `${path()}/arrangement`, { fixed: {}, inserts: [leaf("a", 2)] });
    const put = (...layers: object[]) =>
      call("PUT", `${path()}/pages/a/0`, { design: { version: 1, layers } });
    // Every layer's document is checked, not only the first.
    const refused = await put(image("a", picture), image("b", theirs));
    expect([refused.statusCode, refused.json().code]).toEqual([400, "design-document-missing"]);
    const past = await put(image("a", plates), image("b", plates, 4));
    expect([past.statusCode, past.json().code]).toEqual([400, "design-page-missing"]);
    const saved = await put(image("a", picture), image("b", plates, 3), image("empty", null));
    expect(saved.statusCode).toBe(200);
    expect((await call("POST", `${path()}/arrange`)).statusCode).toBe(201);
    expect(builds.queues.arrange.added.at(-1)?.job.documents).toEqual({
      [picture]: { key: "documents/test/picture", type: "png", pages: 1 },
      [plates]: { key: "documents/test/plates", type: "pdf", pages: 3 },
    });
  });

  it("keeps a built release's PDFs when the same print settings are saved again", async () => {
    release = await newRelease();
    await built(release);
    // Bound as it was built (a flat binding needs a new build: book-designer.md §8).
    const hardcover = { binding: "case", caliper: 0.04 };
    const put = () => call("PUT", `${path()}/print`, hardcover);
    const first = await put();
    expect(first.statusCode).toBe(200);
    const revision = first.json().build.arrangement.revision;
    // The same again, from the database's own order of keys: nothing changes.
    const again = await put();
    expect(again.json().build.arrangement.revision).toBe(revision);
  });

  it("makes page images of the kept text a block at a time, for the owner only (book-designer.md §6.6)", async () => {
    release = await newRelease();
    await built(release);
    const block = (n: number, cookie = owner) =>
      call("POST", `${path()}/flip/${n}`, undefined, cookie);
    const asked = await block(0);
    expect([asked.statusCode, asked.json().state]).toEqual([200, "waiting"]);
    expect(builds.queues.flip.added.at(-1)).toEqual({
      id: flipJobId({ releaseId: release, block: 0 }),
      job: { releaseId: release, block: 0 },
    });
    // Asking again doesn't queue it twice, and the image isn't there yet.
    expect((await block(0)).json().state).toBe("waiting");
    expect((await call("GET", `${path()}/flip/1`)).statusCode).toBe(404);
    await builds.store.put(flipImage(release, 1), new Uint8Array([137, 80, 78, 71]), "image/png");
    expect((await block(0)).json().state).toBe("done");
    const image = await call("GET", `${path()}/flip/1`);
    expect([image.statusCode, image.headers["content-type"]]).toEqual([200, "image/png"]);
    // Someone else's release isn't theirs to see.
    expect((await block(0, other)).statusCode).toBeGreaterThanOrEqual(400);
    expect(
      (await call("GET", `${path()}/flip/1`, undefined, other)).statusCode,
    ).toBeGreaterThanOrEqual(400);
  });

  it("needs a new build for a print built before the text was kept, then makes the saved one", async () => {
    const r = await newRelease();
    await built(r);
    const at = `/api/releases/${r}`;
    await call("PUT", `${at}/arrangement`, { fixed: {}, inserts: [leaf("b", 1)] });
    for (const f of ["text.pdf", "text-read.pdf", "pages.json"])
      await builds.store.removeAll(`${buildPrefix(r)}${f}`);
    const res = await call("GET", `${at}/arrangement`);
    expect([res.statusCode, res.json().code]).toEqual([409, "text-missing"]);
    // The three PDFs are there, but without the text it may be built again.
    expect((await call("POST", `${at}/build`)).statusCode).toBe(201);
    await finishBuild(r);
    // Carried over to the new text: the next revision, made when it's asked for.
    expect(await buildOf(r)).toMatchObject({
      arrangement: { revision: 2, made: 0, status: "none" },
      moved: [],
    });
    expect((await call("POST", `${at}/arrange`)).statusCode).toBe(201);
    expect(builds.queues.arrange.added.at(-1)?.id).toBe(
      arrangeJobId({ releaseId: r, revision: 2 }),
    );
  });
});

describe("book-designer.md §6.6: print settings are saved on a built release", () => {
  it("keeps the preview and makes the PDFs out of date within the binding's group", async () => {
    const release = await newRelease();
    await built(release);
    const put = (body: object) => call("PUT", `/api/releases/${release}/print`, body);
    const base = DEFAULT_LAYOUT.format;
    // Another bound binding: the text is set the same, only its PDFs are made again.
    const hardcover = await put({ binding: "case", caliper: 0.05 });
    expect(hardcover.statusCode).toBe(200);
    expect(hardcover.json().build).toMatchObject({
      print: { binding: "case", caliper: 0.05 },
      ready: false,
      needsBuild: false,
      downloaded: false,
      arrangement: { revision: 1 },
    });
    expect(
      (await put({ binding: base.binding, caliper: base.caliper })).json().build.needsBuild,
    ).toBe(false);
    expect((await put({ binding: "nonsense", caliper: 1 })).statusCode).toBe(400);
  });

  it("needs a new build for a binding in the other group: flat or bound (needsBuild)", async () => {
    const release = await newRelease();
    await built(release);
    const at = `/api/releases/${release}`;
    await call("PUT", `${at}/arrangement`, { fixed: {}, inserts: [leaf("b", 1)] });
    // A flat binding has no widened inside margin: the text is set again.
    const coil = await call("PUT", `${at}/print`, { binding: "coil", caliper: 0.05 });
    expect(coil.json().build).toMatchObject({
      print: { binding: "coil" },
      needsBuild: true,
      ready: false,
    });
    const refused = await call("PUT", `${at}/arrangement`, { fixed: {}, inserts: [] });
    expect([refused.statusCode, refused.json().code]).toEqual([409, "needs-build"]);
    // Bound again: the build is good, its leaves as they were.
    const back = await call("PUT", `${at}/print`, {
      binding: DEFAULT_LAYOUT.format.binding,
      caliper: 0.05,
    });
    expect(back.json().build.needsBuild).toBe(false);
    const view = (await call("GET", `${at}/arrangement`)).json();
    expect(view.arrangement.inserts).toMatchObject([leaf("b", 1)]);
    // Built flat, it's built with the binding then.
    await call("PUT", `${at}/print`, { binding: "coil", caliper: 0.05 });
    expect((await call("POST", `${at}/build`)).statusCode).toBe(201);
    await prepareBook(db, builds.store, release);
    const book = await bookJson(`${buildPrefix(release)}book.json`);
    expect(book.format).toMatchObject({ binding: "coil" });
    await finishBuild(release);
    expect(await buildOf(release)).toMatchObject({
      needsBuild: false,
      builtSettings: { format: { binding: "coil" } },
    });
  });
});

describe("book-designer.md §6.6: the sheets a book is printed on", () => {
  it("keeps the sheet a page is printed on and its place, for a book of single leaves (§6.6)", async () => {
    const release = await newRelease();
    await built(release);
    const put = (body: object) => call("PUT", `/api/releases/${release}/print`, body);
    const base = DEFAULT_LAYOUT.format;
    const bound = { binding: base.binding, caliper: base.caliper };
    const a4 = { paper: "a4" as const, width: 210, height: 297 };

    const topLeft = await put({ ...bound, sheet: { ...a4, at: "top-left" } });
    expect(topLeft.statusCode).toBe(200);
    expect(topLeft.json().build).toMatchObject({
      print: { ...bound, sheet: { ...a4, at: "top-left" } },
      arrangement: { revision: 1 },
    });
    // The center is the default, so it's left out: saved either way, nothing changes.
    const center = await put({ ...bound, sheet: { ...a4, at: "center" } });
    expect(center.json().build.print.sheet).toEqual(a4);
    expect(center.json().build.arrangement.revision).toBe(2);
    expect((await put({ ...bound, sheet: a4 })).json().build.arrangement.revision).toBe(2);

    const small = await put({ ...bound, sheet: { paper: "custom", width: 100, height: 100 } });
    expect([small.statusCode, small.json().code]).toEqual([400, "sheet-paper-too-small"]);
    const nowhere = await put({ ...bound, sheet: { ...a4, at: "middle" } });
    expect([nowhere.statusCode, nowhere.json().code]).toEqual([400, "unknown-sheet-place"]);

    // The printer compensation is kept to a fraction, 0 left out, and kept within its limits.
    const moved = await put({ ...bound, sheet: { ...a4, offsetX: 0.3528, offsetY: -1.25 } });
    expect(moved.json().build.print.sheet).toEqual({ ...a4, offsetX: 0.3528, offsetY: -1.25 });
    const still = await put({ ...bound, sheet: { ...a4, offsetX: 0, offsetY: 0 } });
    expect(still.json().build.print.sheet).toEqual(a4);
    const far = await put({ ...bound, sheet: { ...a4, offsetX: 51 } });
    expect([far.statusCode, far.json().code]).toEqual([400, "sheet-offset-out-of-range"]);
    // To or from saddle stitch is refused: the binding is chosen when the release is made.
    const toSaddle = await put({ binding: "saddle", caliper: base.caliper });
    expect([toSaddle.statusCode, toSaddle.json().code]).toEqual([409, "binding-fixed"]);
    const previewed = await preview(release, { layout: settings({ binding: "saddle" }) });
    expect([previewed.statusCode, previewed.json().code]).toEqual([409, "binding-fixed"]);

    const made = await call("POST", "/api/editions", {
      compilation: "mine",
      title: "Stitched",
      page: PAGE,
      binding: "saddle",
    });
    const stitched = made.json().release.id as string;
    await built(stitched, settings({ binding: "saddle" }));
    const putStitched = (body: object) => call("PUT", `/api/releases/${stitched}/print`, body);
    const farBooklet = await putStitched({
      binding: "saddle",
      caliper: base.caliper,
      booklet: { sheets: 4, paper: "a3", width: 297, height: 420, offsetY: -51 },
    });
    expect([farBooklet.statusCode, farBooklet.json().code]).toEqual([
      400,
      "sheet-offset-out-of-range",
    ]);

    // A saddle stitch has booklets, placed on their sheets, and no single leaf's sheet.
    const saddle = await putStitched({
      binding: "saddle",
      caliper: base.caliper,
      booklet: { sheets: 4, paper: "a3", width: 297, height: 420, at: "bottom-right" },
      sheet: a4,
    });
    expect(saddle.statusCode).toBe(200);
    const print = saddle.json().build.print;
    expect(print.booklet).toEqual({
      sheets: 4,
      paper: "a3",
      width: 297,
      height: 420,
      at: "bottom-right",
    });
    expect(print.sheet).toBeUndefined();

    // A built saddle stitch's plan carries each booklet's sheets, which the editor's Full sheet
    // view draws.
    const arranged = (await call("GET", `/api/releases/${stitched}/arrangement`)).json();
    const side = { left: expect.any(Number), right: expect.any(Number) };
    expect(
      arranged.plan?.booklets[0]?.sheets[0],
      JSON.stringify(arranged).slice(0, 200),
    ).toMatchObject({ front: side, back: side });

    // Sent with a preview's settings it's kept too, for a binding it's for.
    const sent = (binding: "coil" | "saddle") =>
      LayoutBody.parse(settings({ binding, sheet: { ...a4, at: "center" } })).format.sheet;
    expect(sent("coil")).toEqual(a4);
    expect(sent("saddle")).toBeUndefined();
  });
});

describe("book-designer.md §8: the build editor's Content tool", () => {
  let release: string;

  /** Previews Joel with what's left out, and plays the worker's part; its book.json as text. */
  async function previewed(content?: LayoutSettings["content"]) {
    const layout = content ? { ...settings(), content } : settings();
    const res = await preview(release, { layout });
    expect(res.statusCode).toBe(201);
    const json = new TextDecoder().decode(
      (await builds.store.get(`${previewPrefix(joel(release))}book.json`))?.body,
    );
    await finishPreview(joel(release));
    return { settings: res.json().build.settings as LayoutSettings, json };
  }

  beforeAll(async () => {
    // A compilation of its own: the KJV throughout, whatever the others' tests changed.
    await call("POST", "/api/compilations", { title: "Plain", abbreviation: "Plain", base: "kjv" });
    release = (await newEdition("Content", "plain")).json().release.id;
  });

  it("shows the release's books, the translations whose notes it has, by book, and its collections", async () => {
    const res = await call("GET", `/api/releases/${release}/content`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      // Each with its words (the *Books* tool's count), counted once and kept on the release.
      books: [
        { osis: "Joel", chapters: 5, words: expect.any(Number) },
        { osis: "Amos", chapters: 1, words: expect.any(Number) },
      ],
      notes: [
        {
          id: "kjv",
          abbreviation: "KJV",
          name: "The KJV translation",
          books: ["Joel", "Amos"],
          // Its notes' words in each book, for *Translator's notes*' count.
          words: expect.any(Object),
        },
      ],
      collections: [],
    });
    expect(
      (await call("GET", `/api/releases/${release}/content`, undefined, other)).statusCode,
    ).toBe(404);
    const books = res.json().books as { words: number }[];
    expect(books.every((b) => b.words > 0)).toBe(true);
    expect((await call("GET", `/api/releases/${release}/content`)).json().books).toEqual(books);
  });

  it("prints only what's ticked, and keeps what's left out with the settings", async () => {
    const all = await previewed();
    expect(all.json).toContain("KJV note");
    const without = await previewed({ notes: { kjv: ["Joel"] } });
    expect(without.json).not.toContain("KJV note");
    expect(without.settings.content).toEqual({ notes: { kjv: ["Joel"] } });
    // Ids the release doesn't have are dropped: these are the first settings again.
    expect((await previewed({ books: ["Ruth"], notes: { kjv: [] } })).settings).toEqual(
      all.settings,
    );
    const left = await preview(release, {
      layout: { ...settings(), content: { books: ["Joel"] } },
    });
    expect(left.statusCode).toBe(400);
    expect(left.json().code).toBe("book-left-out");
  });

  it("imports another translation's notes, left out of the settings saved before", async () => {
    const choices = (await call("GET", `/api/releases/${release}/content/imports`)).json();
    expect(choices.translations).toEqual([
      { id: "alt", abbreviation: "ALT", name: "The ALT translation", allowed: true },
    ]);
    const res = await call("POST", `/api/releases/${release}/content/translator-notes`, {
      translation: "alt",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().notes).toContainEqual({
      id: "alt",
      abbreviation: "ALT",
      name: "The ALT translation",
      books: ["Joel"],
      words: expect.any(Object),
    });
    // Its notes' words are counted again with them in ("ALT note": two words a note).
    const alt = (res.json().notes as { id: string; words: Record<string, number> }[]).find(
      (n) => n.id === "alt",
    );
    expect(alt?.words["Joel"]).toBeGreaterThanOrEqual(2);
    expect((await buildOf(release)).settings.content.notes["alt"]).toEqual(["Joel"]);
    // New settings print them, credited.
    const fresh = await previewed();
    expect(fresh.json).toContain("ALT note");
    const again = await call("POST", `/api/releases/${release}/content/translator-notes`, {
      translation: "alt",
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("notes-already-imported");
  });

  it("imports one of the user's collections, as its items read now", async () => {
    const collection = (await call("POST", "/api/collections", { title: "Studies" })).json().id;
    const made = await call("POST", "/api/annotations", {
      source: "Joel.2.1",
      body: "A trumpet",
      collections: [collection],
    });
    const choices = (await call("GET", `/api/releases/${release}/content/imports`)).json();
    // Offered with its items, to tick before it's imported (the owner's design, 2026-12-08).
    const offered = {
      id: made.json().id,
      kind: "annotation",
      source: { start: "Joel.2.1", end: "Joel.2.1" },
      target: null,
      text: "A trumpet",
    };
    expect(choices.collections).toContainEqual({
      id: collection,
      title: "Studies",
      items: [offered],
    });
    const res = await call("POST", `/api/releases/${release}/content/collections`, { collection });
    expect(res.statusCode).toBe(200);
    expect(res.json().collections).toContainEqual({
      key: collection,
      title: "Studies",
      items: [
        {
          id: made.json().id,
          kind: "annotation",
          source: { start: "Joel.2.1", end: "Joel.2.1" },
          target: null,
          text: "A trumpet",
        },
      ],
    });
    const again = await call("POST", `/api/releases/${release}/content/collections`, {
      collection,
    });
    expect(again.json().code).toBe("collection-already-imported");
    // Imported, it isn't offered again.
    expect(
      (await call("GET", `/api/releases/${release}/content/imports`))
        .json()
        .collections.map((c: { id: string }) => c.id),
    ).not.toContain(collection);
    const theirs = await call(
      "POST",
      `/api/releases/${release}/content/collections`,
      { collection },
      other,
    );
    expect(theirs.statusCode).toBe(404);
  });

  it("builds the whole book with only what's ticked", async () => {
    await built(release, {
      ...settings({ fontSize: 9.5 }),
      content: { books: ["Amos"], notes: { alt: ["Joel"] } },
    });
    const book = JSON.stringify(await bookJson(`${buildPrefix(release)}book.json`));
    expect(book).not.toContain("ALT note");
    expect(book).not.toContain("Amos");
    expect(book).toContain("KJV note");
  });
});

describe("book-designer.md §8: importing the notes of a translation the text is partly from", () => {
  it("adds them to the books it isn't the text of, once", async () => {
    // The KJV throughout but Joel, which is the ALT's: the KJV's notes come with Amos alone.
    await call("POST", "/api/compilations", { title: "Mixed", abbreviation: "Mix", base: "kjv" });
    await call("PUT", "/api/compilations/mix/books/Joel/source", { source: "alt" });
    const release = (await newEdition("Mixed", "mix")).json().release.id;
    const kjv = { id: "kjv", abbreviation: "KJV", name: "The KJV translation" };
    const view = (await call("GET", `/api/releases/${release}/content`)).json();
    expect(view.notes).toContainEqual({ ...kjv, books: ["Amos"], words: expect.any(Object) });
    // Settings saved before, with the KJV's notes on Amos left out.
    const res0 = await preview(release, {
      layout: { ...settings(), content: { notes: { kjv: ["Amos"] } } },
    });
    expect(res0.statusCode).toBe(201);
    await finishPreview(joel(release));
    const imports = `/api/releases/${release}/content/imports`;
    expect((await call("GET", imports)).json().translations).toContainEqual({
      ...kjv,
      allowed: true,
    });
    const res = await call("POST", `/api/releases/${release}/content/translator-notes`, {
      translation: "kjv",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().notes).toContainEqual({
      ...kjv,
      books: ["Joel", "Amos"],
      words: expect.any(Object),
    });
    // On the ALT's verses of Joel, after the ALT's own.
    const joelChapters = await db
      .select()
      .from(editionReleaseChapter)
      .where(
        and(eq(editionReleaseChapter.releaseId, release), eq(editionReleaseChapter.book, "Joel")),
      );
    const text = JSON.stringify(joelChapters.map((c) => c.verses));
    expect(text).toContain("ALT note");
    expect(text).toContain("KJV note");
    // The settings leave Joel's new notes out, and keep what they left out before.
    expect((await buildOf(release)).settings.content.notes["kjv"]).toEqual(["Amos", "Joel"]);
    // It isn't offered, or taken, again.
    expect(
      (await call("GET", imports)).json().translations.map((t: { id: string }) => t.id),
    ).not.toContain("kjv");
    const again = await call("POST", `/api/releases/${release}/content/translator-notes`, {
      translation: "kjv",
    });
    expect(again.statusCode).toBe(409);
  });

  it("lists a book's notes on some chapters, by translation, for *Notes on this page*", async () => {
    const release = (await newEdition("Paged", "mix")).json().release.id;
    const res = await call("GET", `/api/releases/${release}/content/notes/Amos?from=1&to=1`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      sources: [
        {
          id: "kjv",
          abbreviation: "KJV",
          name: "The KJV translation",
          notes: [{ entry: "1:1:0", ref: "1:1", text: "KJV note" }],
        },
      ],
    });
    const none = await call("GET", `/api/releases/${release}/content/notes/Amos?from=2&to=3`);
    expect(none.json()).toEqual({ sources: [] });
  });

  it("gives a preview's chapters on each page, once the worker has kept them", async () => {
    const release = (await newEdition("Chaptered", "mix")).json().release.id;
    await preview(release);
    const job = joel(release);
    const url = `/api/releases/${release}/previews/Joel/boost/right/chapters`;
    await finishPreview(job);
    expect((await call("GET", url)).json()).toEqual({ chapters: null });
    await builds.store.put(
      `${previewPrefix(job)}${PREVIEW_CHAPTERS}`,
      "[[1,1],[1,2]]",
      "application/json",
    );
    expect((await call("GET", url)).json()).toEqual({
      chapters: [
        [1, 1],
        [1, 2],
      ],
    });
  });
});

describe("designer.md §9: a picture page's design is kept in the arrangement", () => {
  let release: string;
  const at = () => `/api/releases/${release}`;
  const save = (page: number, design: object | null) =>
    call("PUT", `${at()}/pages/p/${page}`, { design });

  it("keeps a page's design with its leaf, whatever the arrangement saved says", async () => {
    release = await newRelease();
    await built(release, settings({ width: 141 }));
    await call("PUT", `${at()}/arrangement`, { fixed: {}, inserts: [leaf("p", 1)] });
    const saved = await save(0, text("Kept"));
    expect(saved.statusCode).toBe(200);
    expect(saved.json().arrangement.inserts[0].designs).toEqual({ "0": text("Kept") });
    // Moved, and sent with other designs: the leaf keeps its own.
    const moved = await call("PUT", `${at()}/arrangement`, {
      fixed: {},
      inserts: [{ ...leaf("p", 2), designs: { "0": text("Sent") } }],
    });
    expect(moved.json().arrangement.inserts[0]).toMatchObject({
      after: 4,
      designs: { "0": text("Kept") },
    });
    // A page the leaf no longer has loses its design.
    await call("PUT", `${at()}/arrangement`, { fixed: {}, inserts: [leaf("p", 2, 2)] });
    await save(3, text("Back"));
    const shorter = await call("PUT", `${at()}/arrangement`, {
      fixed: {},
      inserts: [leaf("p", 2)],
    });
    expect(shorter.json().arrangement.inserts[0].designs).toEqual({ "0": text("Kept") });
    const none = await call("PUT", `${at()}/arrangement`, { fixed: {}, inserts: [] });
    expect(none.json().arrangement.inserts).toEqual([]);
  });

  it("leaves a page blank when its design is emptied", async () => {
    await call("PUT", `${at()}/arrangement`, { fixed: {}, inserts: [leaf("p", 1)] });
    await save(0, text("Here"));
    const emptied = await save(0, null);
    expect(emptied.json().arrangement.inserts[0].designs).toBeUndefined();
    const blank = await save(0, { version: 1, layers: [] });
    expect(blank.json().arrangement.inserts[0].designs).toBeUndefined();
  });

  it("checks the page is one of the insert's, and the insert is the arrangement's", async () => {
    const res = await save(5, text("x"));
    expect([res.statusCode, res.json().code]).toEqual([404, "unknown-page"]);
    const unknown = await call("PUT", `${at()}/pages/q/0`, { design: text("x") });
    expect([unknown.statusCode, unknown.json().code]).toEqual([404, "unknown-insert"]);
  });

  it("changes nothing in a published release", async () => {
    await save(0, text("Locked"));
    await call("POST", `${at()}/arrange`);
    const revision = (await buildOf(release)).arrangement.revision;
    builds.queues.arrange.finish(arrangeJobId({ releaseId: release, revision }), {
      revision,
      pages: 12,
      spine: 0.9,
    });
    await call("GET", `${at()}/files/print.pdf`);
    const published = await publish(release, "Locked");
    expect(published.statusCode).toBe(201);
    const tries = [
      await save(0, text("Changed")),
      await call("PUT", `${at()}/pages/p/0/spread`, { spread: false, design: text("x") }),
      await call("PUT", `${at()}/arrangement`, { fixed: {}, inserts: [] }),
    ];
    for (const res of tries)
      expect([res.statusCode, res.json().code]).toEqual([409, "release-published"]);
    const [row] = await db.select().from(editionRelease).where(eq(editionRelease.id, release));
    expect((row?.arrangement as Arrangement | undefined)?.inserts[0]?.designs).toEqual({
      "0": text("Locked"),
    });
  });
});

describe("designer.md §5.1: spreads across two facing pages", () => {
  // Two leaves after the first text leaf: the insert's pages 1 and 2 face (book pages 4 and 5).
  const pictures = leaf("p", 1, 2);
  let release: string;
  const at = () => `/api/releases/${release}`;
  const save = (page: number, design: object | null) =>
    call("PUT", `${at()}/pages/p/${page}`, { design });
  const spread = (page: number, on: boolean, design: object) =>
    call("PUT", `${at()}/pages/p/${page}/spread`, { spread: on, design });

  it("makes a page a spread with the next: the next page's own design is taken off it", async () => {
    release = await newRelease();
    await built(release, settings({}));
    await call("PUT", `${at()}/arrangement`, { fixed: {}, inserts: [pictures] });
    await save(1, text("Left page"));
    await save(2, text("Right page"));
    const res = await spread(1, true, text("Across"));
    expect(res.statusCode).toBe(200);
    expect(res.json().arrangement.inserts[0]).toMatchObject({
      designs: { "1": text("Across") },
      spreads: [1],
    });
    expect(Object.keys(res.json().arrangement.inserts[0].designs)).toEqual(["1"]);
  });

  it("keeps the page after for the spread, and a spread emptied stays one", async () => {
    const taken = await save(2, text("Mine"));
    expect([taken.statusCode, taken.json().code]).toEqual([409, "page-taken"]);
    const emptied = await save(1, null);
    expect(emptied.statusCode).toBe(200);
    expect(emptied.json().arrangement.inserts[0]).toMatchObject({
      designs: { "1": { layers: [] } },
      spreads: [1],
    });
  });

  it("refuses a spread on pages that don't face, and a design on a page a spread takes", async () => {
    const notFacing = await spread(0, true, text("Wrong way"));
    expect([notFacing.statusCode, notFacing.json().code]).toEqual([409, "spread-not-facing"]);
    // The spread's design and pages are kept whatever the arrangement saved says.
    const sent = await call("PUT", `${at()}/arrangement`, {
      fixed: {},
      inserts: [{ ...pictures, designs: { "2": text("Mine") }, spreads: [2] }],
    });
    expect(sent.json().arrangement.inserts[0]).toMatchObject({ spreads: [1] });
    expect(Object.keys(sent.json().arrangement.inserts[0].designs)).toEqual(["1"]);
  });

  it("tells the worker which pages are spreads", async () => {
    await save(1, text("Across again"));
    const arranged = await call("POST", `${at()}/arrange`);
    expect(arranged.statusCode).toBe(201);
    const job = builds.queues.arrange.added.at(-1)?.job;
    expect(job?.arrangement.inserts[0]).toMatchObject({
      spreads: [1],
      designs: { "1": text("Across again") },
    });
    const revision = (job as { revision: number }).revision;
    builds.queues.arrange.finish(arrangeJobId({ releaseId: release, revision }), {
      revision,
      pages: 12,
      spine: 0.9,
    });
  });

  it("makes a spread one page again, and the page after free", async () => {
    const res = await spread(1, false, text("One page"));
    expect(res.statusCode).toBe(200);
    expect(res.json().arrangement.inserts[0].spreads).toBeUndefined();
    expect(res.json().arrangement.inserts[0].designs).toEqual({ "1": text("One page") });
    expect((await save(2, text("Free"))).statusCode).toBe(200);
  });
});

describe("book-designer §6.6: leaves between the pages of a sheet, and the mirrored text", () => {
  let release: string;
  const at = () => `/api/releases/${release}`;
  // After three of the text's ten pages: between the two pages of a sheet.
  const odd = { ...leaf("p", 0), after: 3 };
  const put = (inserts: object[]) => call("PUT", `${at()}/arrangement`, { fixed: {}, inserts });
  const back = (design: object | null, insert = "p") =>
    call("PUT", `${at()}/pages/${insert}/back`, { design });
  const mirrorId = () => mirrorJobId({ releaseId: release });
  const finishMirror = () => builds.queues.mirror.finish(mirrorId(), { pages: 10 });

  it("queues the mirrored text behind a bound book's build, without holding the build up", async () => {
    release = await newRelease();
    const view = await built(release, settings({}));
    expect(view).toMatchObject({ status: "done", ready: true, mirror: "queued" });
    expect(builds.queues.mirror.added.at(-1)).toEqual({
      id: mirrorId(),
      job: { releaseId: release, innerExtra: expect.any(Number) },
    });
    builds.queues.mirror.start(mirrorId());
    expect(await buildOf(release)).toMatchObject({ mirror: "building", ready: true });
  });

  it("plans an empty page and mirrored pages, and takes a design for the empty page", async () => {
    const res = await put([odd]);
    expect(res.statusCode).toBe(200);
    expect(res.json().plan.pages.slice(2, 8)).toEqual([
      { kind: "text", text: 3, number: 3 },
      { kind: "back", insert: "p" },
      { kind: "picture", insert: "p", page: 0 },
      { kind: "picture", insert: "p", page: 1 },
      { kind: "text", text: 4, number: 7, mirrored: true },
      { kind: "text", text: 5, number: 8, mirrored: true },
    ]);
    const designed = await back(text("On the back"));
    expect(designed.statusCode).toBe(200);
    expect(designed.json().arrangement.inserts[0].back).toEqual(text("On the back"));
    // Kept whatever the arrangement saved says, also while there's no such page.
    const even = await put([{ ...leaf("p", 2), back: text("Sent") }]);
    expect(even.json().arrangement.inserts[0].back).toEqual(text("On the back"));
    const none = await back(text("x"));
    expect([none.statusCode, none.json().code]).toEqual([409, "no-back-page"]);
    const unknown = await back(text("x"), "q");
    expect([unknown.statusCode, unknown.json().code]).toEqual([404, "unknown-insert"]);
    await put([odd]);
  });

  it("makes the PDFs once the mirrored text is there, never refusing to arrange", async () => {
    const before = builds.queues.arrange.added.length;
    const asked = await call("POST", `${at()}/arrange`);
    expect(asked.statusCode).toBe(201);
    expect(asked.json().build).toMatchObject({ ready: false, arrangement: { status: "waiting" } });
    expect(builds.queues.arrange.added).toHaveLength(before);
    const flip = await call("POST", `${at()}/flip/0?mirrored=1`);
    expect([flip.statusCode, flip.json().code]).toEqual([409, "mirror-not-ready"]);
    const image = await call("GET", `${at()}/flip/4?mirrored=1`);
    expect([image.statusCode, image.json().code]).toEqual([409, "mirror-not-ready"]);
    finishMirror();
    expect(await buildOf(release)).toMatchObject({
      mirror: "done",
      ready: false,
      arrangement: { status: "queued" },
    });
    const job = builds.queues.arrange.added.at(-1)?.job;
    expect(job?.arrangement.inserts[0]?.back).toEqual(text("On the back"));
    const revision = (job as { revision: number }).revision;
    builds.queues.arrange.finish(arrangeJobId({ releaseId: release, revision }), {
      revision,
      pages: 14,
      spine: 0.9,
    });
    expect(await buildOf(release)).toMatchObject({ ready: true });
  });

  it("asks for the mirrored text's page images, kept apart from the text's", async () => {
    const asked = await call("POST", `${at()}/flip/0?mirrored=1`);
    expect(asked.json()).toEqual({ state: "waiting", error: null });
    expect(builds.queues.flip.added.at(-1)?.job).toEqual({
      releaseId: release,
      block: 0,
      mirrored: true,
    });
    await builds.store.put(flipImage(release, 4, true), "mirrored", "image/png");
    expect((await call("GET", `${at()}/flip/4?mirrored=1`)).body).toBe("mirrored");
    expect((await call("GET", `${at()}/flip/4`)).statusCode).toBe(404);
  });

  it("copies the arrangement, empty page's design and all, to a release not yet mirrored", async () => {
    const copied = (await call("POST", `${at()}/copy`, { name: "Again" })).json().release.id;
    const [row] = await db.select().from(editionRelease).where(eq(editionRelease.id, copied));
    expect((row?.arrangement as Arrangement | undefined)?.inserts[0]?.back).toEqual(
      text("On the back"),
    );
    expect(row?.mirrorStatus).toBe("none");
  });

  it("sets it again after a new build, keeping the empty page's design, and again on request if it failed", async () => {
    const view = await built(release, settings({ width: 139 }));
    expect(view).toMatchObject({ mirror: "queued", ready: false });
    builds.queues.mirror.fail(mirrorId(), "mirror-differs");
    expect(await buildOf(release)).toMatchObject({ mirror: "failed", ready: false });
    const again = await call("POST", `${at()}/arrange`);
    expect(again.json().build.mirror).toBe("queued");
    const kept = (await call("GET", `${at()}/arrangement`)).json().arrangement.inserts[0];
    expect(kept.back).toMatchObject({ layers: [{ text: "On the back" }] });
  });

  it("sends the documents of an empty page's design only while there's such a page, and fails for one gone", async () => {
    release = await newRelease();
    await built(release, settings({}));
    finishMirror();
    const [file] = await db
      .insert(storedFile)
      .values({
        ownerId,
        key: "documents/test/behind",
        sha256: "behind".padEnd(64, "0"),
        type: "png",
        size: 10,
        fileName: "behind.png",
        status: "ready",
        pages: 1,
      })
      .returning();
    const [doc] = await db
      .insert(documentTable)
      .values({ ownerId, fileId: file?.id ?? "" })
      .returning();
    const design = {
      document: doc?.id ?? "",
      documentPage: 1,
      fit: "fit",
      area: "margins",
      caption: "",
    };
    await put([odd]);
    expect((await back(design)).statusCode).toBe(200);
    const sent = async () => {
      expect((await call("POST", `${at()}/arrange`)).statusCode).toBe(201);
      const job = builds.queues.arrange.added.at(-1)?.job;
      const revision = job?.revision ?? 0;
      builds.queues.arrange.finish(arrangeJobId({ releaseId: release, revision }), {
        revision,
        pages: 14,
        spine: 0.9,
      });
      return job?.documents;
    };
    expect(await sent()).toEqual({
      [doc?.id ?? ""]: { key: "documents/test/behind", type: "png", pages: 1 },
    });
    // Between two leaves there's no empty page: its design is kept, and nothing of it sent.
    await put([leaf("p", 2)]);
    expect(await sent()).toEqual({});
    await put([odd]);
    await db.delete(documentTable).where(eq(documentTable.id, doc?.id ?? ""));
    const gone = await call("POST", `${at()}/arrange`);
    expect([gone.statusCode, gone.json().code]).toEqual([400, "design-document-missing"]);
  });

  it("makes none for a saddle stitch, whose binding is chosen with the edition and kept by a copy", async () => {
    const made = await call("POST", "/api/editions", {
      compilation: "mine",
      title: "Booklets",
      page: PAGE,
      binding: "saddle",
    });
    expect(made.statusCode).toBe(201);
    const id = made.json().release.id;
    expect((await buildOf(id)).print.binding).toBe("saddle");
    const copied = await call("POST", `/api/releases/${id}/copy`, { name: "Again" });
    expect((await buildOf(copied.json().release.id)).print.binding).toBe("saddle");
    const mirrored = builds.queues.mirror.added.length;
    expect(await built(id, settings({ binding: "saddle" }))).toMatchObject({ mirror: "none" });
    expect(builds.queues.mirror.added).toHaveLength(mirrored);
    const bound = await call("PUT", `/api/releases/${id}/print`, {
      binding: "perfect",
      caliper: 0.05,
    });
    expect([bound.statusCode, bound.json().code]).toEqual([409, "binding-fixed"]);
  });
});

describe("two devices (book-designer.md §8)", () => {
  /** A request exactly as sent, its base and all. */
  const send = (method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
    app.inject({ method, url, headers: { cookie: owner }, ...(payload ? { payload } : {}) });

  it("keeps settings changed on both, and refuses one setting changed on both", async () => {
    const release = await newRelease();
    const was = settings();
    await preview(release, { layout: was });
    const at = `/api/releases/${release}/previews`;
    const put = (layout: LayoutSettings, base = was) =>
      send("POST", at, { settings: layout, base, book: "Joel", boost: true, first: "right" });
    await finishPreview({ releaseId: release, book: "Joel", boost: true, first: "right" });
    expect((await put(settings({ width: 150 }))).statusCode).toBe(201);
    await finishPreview({ releaseId: release, book: "Joel", boost: true, first: "right" });
    const stale = await put(settings({ width: 160 }));
    expect(stale.json()).toMatchObject({ code: "changed-elsewhere" });
    const get = (await send("GET", `/api/releases/${release}`)).json();
    expect(get.build.settings.format.width).toBe(150);
  });

  it("changes its mark when the release changes, and says nothing when it hasn't", async () => {
    const release = await newRelease();
    const at = `/api/releases/${release}/stamp`;
    const first = await send("GET", at);
    expect(first.headers["cache-control"]).toBe("private, no-cache");
    const again = await app.inject({
      method: "GET",
      url: at,
      headers: { cookie: owner, "if-none-match": String(first.headers.etag) },
    });
    expect(again.statusCode).toBe(304);
    await preview(release);
    await finishPreview({ releaseId: release, book: "Joel", boost: true, first: "right" });
    expect((await send("GET", at)).json().stamp).not.toBe(first.json().stamp);
  });

  it("refuses a save that doesn't say what it was made from", async () => {
    const release = `/api/releases/${await newRelease()}`;
    const saves: [string, object][] = [
      ["print", { binding: "case", caliper: 0.05 }],
      ["arrangement", { arrangement: { fixed: {}, inserts: [] } }],
      ["pages/a/0", { design: text("x") }],
      ["pages/a/back", { design: text("x") }],
      ["pages/a/0/spread", { spread: false, design: text("x") }],
    ];
    for (const [path, body] of saves)
      expect((await send("PUT", `${release}/${path}`, body)).statusCode, path).toBe(400);
    const preview = { settings: settings(), book: "Joel", boost: true, first: "right" };
    expect((await send("POST", `${release}/previews`, preview)).statusCode).toBe(400);
  });

  it("keeps runs and pages saved on both, and refuses what both changed", async () => {
    const release = await newRelease();
    await built(release);
    const at = `/api/releases/${release}`;
    const empty = (await send("GET", `${at}/arrangement`)).json();
    const base = { arrangement: empty.arrangement, built: empty.built };
    const add = (...inserts: object[]) =>
      send("PUT", `${at}/arrangement`, { arrangement: { fixed: {}, inserts }, base });
    expect((await add(leaf("a", 2))).statusCode).toBe(200);
    // A second device, which hasn't seen the first's.
    const both = (await add(leaf("b", 4))).json();
    expect(both.arrangement.inserts.map((i: { id: string }) => i.id).sort()).toEqual(["a", "b"]);

    const put = (design: object, base: object | null, page = 0) =>
      send("PUT", `${at}/pages/a/${page}`, { design, base });
    expect((await put(text("one"), null)).statusCode).toBe(200);
    expect((await put(text("two"), null)).json()).toMatchObject({ code: "changed-elsewhere" });
    expect((await put(text("two"), text("one"))).statusCode).toBe(200);

    // Taking the run out as it was before its page was designed loses nothing.
    const out = await send("PUT", `${at}/arrangement`, {
      arrangement: { fixed: {}, inserts: [] },
      base: { arrangement: { fixed: {}, inserts: [leaf("a", 2)] }, built: both.built },
    });
    expect(out.json()).toMatchObject({ code: "changed-elsewhere" });
    const aimed = await send("PUT", `${at}/arrangement`, {
      arrangement: { fixed: {}, inserts: [] },
      base: { arrangement: both.arrangement, built: "2000-01-01T00:00:00.000Z" },
    });
    expect(aimed.json()).toMatchObject({ code: "changed-elsewhere" });
  });

  it("saves a design on a long run's later pages", async () => {
    const release = await newRelease();
    await built(release);
    const at = `/api/releases/${release}`;
    await call("PUT", `${at}/arrangement`, { fixed: {}, inserts: [leaf("a", 2, 8)] });
    expect((await call("PUT", `${at}/pages/a/12`, { design: text("late") })).statusCode).toBe(200);
  });

  it("refuses print settings changed on both", async () => {
    const release = await newRelease();
    const at = `/api/releases/${release}/print`;
    const was = (await send("GET", `/api/releases/${release}`)).json().build.print;
    expect(
      (await send("PUT", at, { print: { ...was, caliper: 0.05 }, base: was })).statusCode,
    ).toBe(200);
    const stale = await send("PUT", at, { print: { ...was, caliper: 0.07 }, base: was });
    expect(stale.json()).toMatchObject({ code: "changed-elsewhere" });
  });

  it("previews a release printed otherwise than its settings say", async () => {
    const release = await newRelease();
    const at = `/api/releases/${release}`;
    await call("PUT", `${at}/print`, { binding: "case", caliper: 0.05 });
    const shown = (await send("GET", at)).json().build;
    const sent = {
      ...shown.settings,
      format: { ...shown.settings.format, ...shown.print },
    };
    const res = await send("POST", `${at}/previews`, {
      settings: sent,
      base: sent,
      book: "Joel",
      boost: true,
      first: "right",
    });
    expect(res.json()).not.toHaveProperty("code");
    expect(res.statusCode).toBe(201);
    await finishPreview({ releaseId: release, book: "Joel", boost: true, first: "right" });
  });
});
