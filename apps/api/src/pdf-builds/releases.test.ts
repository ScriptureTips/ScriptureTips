import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  arrangeJobId,
  type Book,
  checkpointPrefix,
  DEFAULT_LAYOUT,
  flipImage,
  flipJobId,
  type LayoutSettings,
  PREVIEW_CHAPTERS,
  type PreviewJob,
  previewImage,
  previewJobId,
  previewPrefix,
  printOf,
  settingsKey,
} from "@scripturetips/book";
import {
  and,
  checkpointPreview,
  type Database,
  document as documentTable,
  editionRelease,
  editionReleaseChapter,
  eq,
  pageDesignVersion,
  pdfBuildRun,
  releaseCheckpoint,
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
import { boostChapters, DECLARATION_VERSION, MAX_CHECKPOINTS } from "./checkpoints.service.ts";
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

const call = (
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
  cookie = owner,
) =>
  app.inject({ method, url, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });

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

/** A built text's page map (`pages.json`): ten pages, Joel 1–5 two to a chapter. */
const PAGE_MAP = Array.from({ length: 10 }, (_, i) => ({
  first: `Joel ${Math.floor(i / 2) + 1}:1`,
  last: `Joel ${Math.floor(i / 2) + 1}:${i % 2 === 0 ? 10 : 20}`,
  numbered: true,
  books: i === 0 ? ["Joel"] : [],
}));

/**
 * Plays the worker's part for a full build: its three PDFs and the text it keeps for arranging
 * (book-designer.md §6.6), then the job done.
 */
async function finishBuild(checkpoint: string, pages = 120) {
  for (const f of ["print.pdf", "cover.pdf", "read.pdf", "text.pdf", "text-read.pdf"])
    await builds.store.put(`${checkpointPrefix(checkpoint)}${f}`, f, "application/pdf");
  await builds.store.put(
    `${checkpointPrefix(checkpoint)}pages.json`,
    JSON.stringify(PAGE_MAP),
    "application/json",
  );
  builds.queues.full.finish(checkpoint, {
    pages,
    spine: 7.2,
    renderer: "typst 0.15.1",
    innerMargin: 19.5,
  });
}

const bookJson = async (key: string) =>
  JSON.parse(new TextDecoder().decode((await builds.store.get(key))?.body)) as Book;

/** A previewed and fully built checkpoint of a release, with nothing left waiting. */
async function builtCheckpoint(release: string, layout = settings()) {
  const res = await preview(release, { layout });
  expect(res.statusCode).toBe(201);
  const { checkpoint } = res.json();
  await finishPreview({ checkpointId: checkpoint.id, book: "Joel", boost: true, first: "right" });
  const asked = await call("POST", `/api/releases/${release}/checkpoints/${checkpoint.id}/build`);
  expect(asked.statusCode).toBe(201);
  await prepareBook(db, builds.store, checkpoint.id);
  await finishBuild(checkpoint.id);
  return checkpoint.id as string;
}

const publish = (release: string, checkpoint: string, name = "Christmas", cookie = owner) =>
  call(
    "POST",
    `/api/releases/${release}/publish`,
    { checkpoint, name, declaration: DECLARATION_VERSION, accepted: true },
    cookie,
  );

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
    expect(view.checkpoints).toEqual([]);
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
    const id = await builtCheckpoint(frozen);
    const book = await bookJson(`${checkpointPrefix(id)}book.json`);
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
    const checkpointId = res.json().checkpoint.id;
    await finishPreview({ checkpointId, book: "Joel", boost: true, first: "right" });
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

  it("is deleted with its checkpoints and their files; the edition with its last", async () => {
    const doomed = await newRelease();
    const id = await builtCheckpoint(doomed, settings({ width: 130 }));
    expect(await builds.store.list(checkpointPrefix(id))).not.toEqual([]);
    expect((await call("DELETE", `/api/releases/${doomed}`)).statusCode).toBe(204);
    expect(await builds.store.list(checkpointPrefix(id))).toEqual([]);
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
  it("copies the content and every checkpoint's settings, not their PDFs or previews", async () => {
    const original = await newRelease();
    const id = await builtCheckpoint(original, settings({ width: 133 }));
    const res = await call("POST", `/api/releases/${original}/copy`, { name: "Pocket" });
    expect(res.statusCode).toBe(201);
    const copy = res.json().release;
    expect(copy).toMatchObject({ version: null, label: "Pocket", edition: { id: edition } });
    const { checkpoints } = (await call("GET", `/api/releases/${copy.id}`)).json();
    expect(checkpoints).toHaveLength(1);
    expect(checkpoints[0]).toMatchObject({ status: "none", ready: false });
    expect(checkpoints[0].id).not.toBe(id);
    expect(checkpoints[0].settings.format.width).toBe(133);
    expect(await builds.store.list(checkpointPrefix(checkpoints[0].id))).toEqual([]);
    expect(await chapterCount(copy.id)).toBe(await chapterCount(original));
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

describe("previews and checkpoints (book-designer.md §8, the build editor)", () => {
  let release: string;
  let checkpoint: string;
  const job = (over: Partial<PreviewJob> = {}): PreviewJob => ({
    checkpointId: checkpoint,
    book: "Joel",
    boost: true,
    first: "right",
    ...over,
  });
  const state = async (key: PreviewJob) =>
    (
      await call(
        "GET",
        `/api/releases/${release}/checkpoints/${key.checkpointId}/previews/${key.book}/${key.boost ? "boost" : "full"}/${key.first}`,
      )
    ).json().preview;

  it("saves the settings as a checkpoint and queues a quick preview of the book's start", async () => {
    release = await newRelease();
    const res = await preview(release);
    expect(res.statusCode).toBe(201);
    checkpoint = res.json().checkpoint.id;
    expect(res.json().checkpoint).toMatchObject({ status: "none", downloaded: false });
    expect(res.json().preview).toMatchObject({ status: "queued", images: 0, boost: true });
    expect(builds.queues.boost.added.at(-1)).toEqual({ id: previewJobId(job()), job: job() });
    const book = await bookJson(`${previewPrefix(job())}book.json`);
    // Only the book's pages, and in quick mode only its first chapters (all of this short one).
    expect(JSON.stringify(book)).not.toContain("Amos");
    expect(JSON.stringify(book)).toContain("Joel 1:1.");
    const [row] = await db
      .select()
      .from(releaseCheckpoint)
      .where(eq(releaseCheckpoint.id, checkpoint));
    expect(row?.key).toBe(settingsKey(settings()));
  });

  it("allows one preview at a time per user", async () => {
    const res = await preview(release, { book: "Amos" });
    expect([res.statusCode, res.json().code]).toEqual([409, "preview-in-progress"]);
  });

  it("shows the preview's pages once it's made", async () => {
    builds.queues.boost.start(previewJobId(job()));
    expect((await state(job())).status).toBe("building");
    await finishPreview(job());
    expect(await state(job())).toMatchObject({ status: "done", images: 2, pages: null });
    const page = await call(
      "GET",
      `/api/releases/${release}/checkpoints/${checkpoint}/previews/Joel/boost/right/2`,
    );
    expect([page.statusCode, page.headers["content-type"], page.body]).toEqual([
      200,
      "image/png",
      "png 2",
    ]);
    const missing = await call(
      "GET",
      `/api/releases/${release}/checkpoints/${checkpoint}/previews/Joel/boost/right/3`,
    );
    expect(missing.statusCode).toBe(404);
  });

  it("isn't made again with the same settings, and reuses their checkpoint", async () => {
    const queued = builds.queues.boost.added.length;
    const res = await preview(release);
    expect(res.json().checkpoint.id).toBe(checkpoint);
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

  it("reports a failed or lost preview, and makes it again when asked", async () => {
    const key = job({ book: "Amos" });
    expect((await preview(release, { book: "Amos" })).statusCode).toBe(201);
    builds.queues.boost.fail(previewJobId(key), "Typst said no");
    expect(await state(key)).toMatchObject({ status: "failed", error: "Typst said no" });
    expect((await preview(release, { book: "Amos" })).json().preview.status).toBe("queued");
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

  it(`keeps at most ${MAX_CHECKPOINTS}, dropping the oldest, never one being made`, async () => {
    const own = await newRelease();
    const first = await builtCheckpoint(own, settings({ width: 120 }));
    // The second oldest is being built.
    const busy = (await preview(own, { layout: settings({ width: 121 }) })).json().checkpoint.id;
    await finishPreview({ checkpointId: busy, book: "Joel", boost: true, first: "right" });
    expect((await call("POST", `/api/releases/${own}/checkpoints/${busy}/build`)).statusCode).toBe(
      201,
    );
    const filler = Array.from({ length: MAX_CHECKPOINTS - 2 }, (_, i) => {
      const s = settings({ width: 122 + i });
      return { releaseId: own, settings: s, key: settingsKey(s) };
    });
    await db.insert(releaseCheckpoint).values(filler);
    const third = (
      await db
        .select()
        .from(releaseCheckpoint)
        .where(eq(releaseCheckpoint.key, filler[0]?.key ?? ""))
    ).at(0)?.id;
    expect((await preview(own, { layout: settings({ width: 200 }) })).statusCode).toBe(201);
    const left = (await call("GET", `/api/releases/${own}`))
      .json()
      .checkpoints.map((c: { id: string }) => c.id);
    expect(left).toHaveLength(MAX_CHECKPOINTS);
    expect(left).not.toContain(first);
    expect(left).toContain(busy);
    expect(left).toContain(third);
    expect(await builds.store.list(checkpointPrefix(first))).toEqual([]);
    await finishBuild(busy);
    await finishPreview({ checkpointId: left[0], book: "Joel", boost: true, first: "right" });
    await call("DELETE", `/api/releases/${own}`);
  });

  it("deletes a checkpoint with its files, but not while it's being made", async () => {
    const own = await newRelease();
    const res = await preview(own, { layout: settings({ width: 150 }) });
    const id = res.json().checkpoint.id;
    const busy = await call("DELETE", `/api/releases/${own}/checkpoints/${id}`);
    expect([busy.statusCode, busy.json().code]).toEqual([409, "build-in-progress"]);
    await finishPreview({ checkpointId: id, book: "Joel", boost: true, first: "right" });
    expect((await call("DELETE", `/api/releases/${own}/checkpoints/${id}`)).statusCode).toBe(204);
    expect(await builds.store.list(checkpointPrefix(id))).toEqual([]);
    expect((await call("GET", `/api/releases/${own}`)).json().checkpoints).toEqual([]);
  });
});

describe("a quick preview's chapters (book-designer.md §8, quick mode)", () => {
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
  let checkpoint: string;
  const build = () => call("POST", `/api/releases/${release}/checkpoints/${checkpoint}/build`);
  const file = (name: string) =>
    call("GET", `/api/releases/${release}/checkpoints/${checkpoint}/files/${name}`);
  const current = async () =>
    (await call("GET", `/api/releases/${release}`))
      .json()
      .checkpoints.find((c: { id: string }) => c.id === checkpoint);

  it("describes the whole release in the checkpoint's settings, title and credits too", async () => {
    release = await newRelease();
    const res = await preview(release, { layout: settings({ width: 127, height: 203 }) });
    checkpoint = res.json().checkpoint.id;
    await finishPreview({ checkpointId: checkpoint, book: "Joel", boost: true, first: "right" });
    const asked = await build();
    expect([asked.statusCode, asked.json().checkpoint.status]).toEqual([201, "queued"]);
    expect(builds.queues.full.added.at(-1)).toEqual({
      id: checkpoint,
      job: { checkpointId: checkpoint },
    });
    // Answered at once: the description is written apart from the request (apps/api/src/prepare).
    expect(await builds.store.get(`${checkpointPrefix(checkpoint)}book.json`)).toBeNull();
    await prepareBook(db, builds.store, checkpoint);
    const book = await bookJson(`${checkpointPrefix(checkpoint)}book.json`);
    expect(book.format).toMatchObject({ width: 127, height: 203 });
    expect(JSON.stringify(book)).toContain("Amos");
    expect(book.body.some((e) => e.type === "credits")).toBe(true);
  });

  it("is one at a time, and nothing is ready to download until it's done", async () => {
    const again = await build();
    expect([again.statusCode, again.json().code]).toEqual([409, "build-in-progress"]);
    expect((await file("print.pdf")).statusCode).toBe(404);
    const sizes = await call("GET", `/api/releases/${release}/checkpoints/${checkpoint}/files`);
    expect([sizes.statusCode, sizes.json().code]).toEqual([404, "file-not-ready"]);
  });

  it("reports what it made", async () => {
    await finishBuild(checkpoint);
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
    const res = await call("GET", `/api/releases/${release}/checkpoints/${checkpoint}/files`);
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
    const id = (await preview(own, { layout: settings({ width: 133 }) })).json().checkpoint.id;
    await finishPreview({ checkpointId: id, book: "Joel", boost: true, first: "right" });
    await call("POST", `/api/releases/${own}/checkpoints/${id}/build`);
    builds.queues.full.fail(id, "out of memory");
    const failed = (await call("GET", `/api/releases/${own}`)).json().checkpoints[0];
    expect(failed).toMatchObject({ status: "failed", error: "out of memory" });
    const again = await call("POST", `/api/releases/${own}/checkpoints/${id}/build`);
    expect(again.json().checkpoint).toMatchObject({ status: "queued", error: null });
    builds.queues.full.lose(id);
    expect((await call("GET", `/api/releases/${own}`)).json().checkpoints[0]).toMatchObject({
      status: "failed",
      error: "lost",
    });
    await call("DELETE", `/api/releases/${own}`);
  });

  it(`is refused past ${DAILY} in 24 hours; previews don't count`, async () => {
    const own = await newRelease();
    const id = (await preview(own, { layout: settings({ width: 134 }) })).json().checkpoint.id;
    await finishPreview({ checkpointId: id, book: "Joel", boost: true, first: "right" });
    const runs = await db.select().from(pdfBuildRun).where(eq(pdfBuildRun.userId, ownerId));
    await db
      .insert(pdfBuildRun)
      .values(Array.from({ length: DAILY - runs.length }, () => ({ userId: ownerId })));
    const res = await call("POST", `/api/releases/${own}/checkpoints/${id}/build`);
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
  let chosen: string;
  let dropped: string;

  it("needs the checkpoint's print or reading PDF downloaded first", async () => {
    release = await newRelease();
    dropped = await builtCheckpoint(release, settings({ width: 140 }));
    chosen = await builtCheckpoint(release, settings({ width: 141 }));
    const res = await publish(release, chosen);
    expect([res.statusCode, res.json().code]).toEqual([409, "not-downloaded"]);
  });

  it("needs the declaration accepted, in its current wording, and a name", async () => {
    await call("GET", `/api/releases/${release}/checkpoints/${chosen}/files/print.pdf`);
    const base = { checkpoint: chosen, name: "Christmas", declaration: DECLARATION_VERSION };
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
    const res = await publish(release, chosen);
    expect(res.statusCode).toBe(201);
    expect(res.json().release).toMatchObject({
      version: 1,
      name: "Christmas",
      publishedAt: expect.any(String),
      card: { width: 141 },
    });
    const [row] = await db.select().from(editionRelease).where(eq(editionRelease.id, release));
    expect(row).toMatchObject({ declaration: DECLARATION_VERSION, checkpointId: chosen });
    expect(row?.declaredAt).toEqual(row?.publishedAt);
  });

  it("keeps only its checkpoint's PDFs, every checkpoint's settings, and no previews", async () => {
    expect(await builds.store.list(checkpointPrefix(dropped))).toEqual([]);
    const kept = await builds.store.list(checkpointPrefix(chosen));
    expect(kept.some((k) => k.includes("/previews/"))).toBe(false);
    expect(kept.some((k) => k.endsWith("print.pdf"))).toBe(true);
    expect(
      await db.select().from(releaseCheckpoint).where(eq(releaseCheckpoint.releaseId, release)),
    ).toHaveLength(2);
    expect(
      await db.select().from(checkpointPreview).where(eq(checkpointPreview.checkpointId, chosen)),
    ).toEqual([]);
  });

  it("is locked: no previews, builds, checkpoints deleted or second publishing", async () => {
    for (const res of [
      await preview(release),
      await call("POST", `/api/releases/${release}/checkpoints/${chosen}/build`),
      await call("DELETE", `/api/releases/${release}/checkpoints/${dropped}`),
      await call("PATCH", `/api/releases/${release}`, { name: "Renamed" }),
      await publish(release, chosen),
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
    const id = await builtCheckpoint(next, settings({ width: 142 }));
    await call("GET", `/api/releases/${next}/checkpoints/${id}/files/read.pdf`);
    expect((await publish(next, id, "Christmas")).json().release.version).toBe(2);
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

describe("arranging a built print (book-designer.md §6.6)", () => {
  let release: string;
  let checkpoint: string;
  const path = () => `/api/releases/${release}/checkpoints/${checkpoint}`;
  const current = async () =>
    (await call("GET", `/api/releases/${release}`))
      .json()
      .checkpoints.find((c: { id: string }) => c.id === checkpoint);
  const leaf = (id: string, at: number) => ({
    id,
    at,
    leaves: 1,
    paper: { kind: "gloss", gsm: 170 },
  });

  it("starts with none: the text's own pages, and its page map", async () => {
    release = await newRelease();
    checkpoint = await builtCheckpoint(release);
    const res = await call("GET", `${path()}/arrangement`);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.arrangement).toEqual({ fixed: {}, inserts: [] });
    expect(body.plan.pages).toHaveLength(10);
    expect(body.map).toEqual(PAGE_MAP);
    expect(body.checkpoint).toMatchObject({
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
    expect(body.checkpoint).toMatchObject({
      arrangement: { revision: 1, made: 0 },
      ready: false,
      downloaded: false,
    });
    const file = await call("GET", `${path()}/files/print.pdf`);
    expect([file.statusCode, file.json().code]).toEqual([404, "file-not-ready"]);
    const published = await publish(release, checkpoint);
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
    expect([res.statusCode, res.json().checkpoint.arrangement.status]).toEqual([201, "queued"]);
    const inner = DEFAULT_LAYOUT.format.margins.inner;
    expect(builds.queues.arrange.added.at(-1)).toEqual({
      id: arrangeJobId({ checkpointId: checkpoint, revision: 1 }),
      job: {
        checkpointId: checkpoint,
        revision: 1,
        print: printOf(DEFAULT_LAYOUT.format),
        documents: {},
        designs: {},
        arrangement: { fixed: {}, inserts: [{ ...leaf("a", 2), anchor: "Joel 2:20" }] },
        innerExtra: Math.round((19.5 - inner) / 0.5) * 0.5,
      },
    });
    // Not while it's being made: no other save, build or deletion.
    const save = await call("PUT", `${path()}/arrangement`, { fixed: {}, inserts: [] });
    expect([save.statusCode, save.json().code]).toEqual([409, "arrange-in-progress"]);
    const removed = await call("DELETE", path());
    expect([removed.statusCode, removed.json().code]).toEqual([409, "build-in-progress"]);
    builds.queues.arrange.finish(arrangeJobId({ checkpointId: checkpoint, revision: 1 }), {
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
    builds.queues.arrange.fail(arrangeJobId({ checkpointId: checkpoint, revision: 2 }), "boom");
    expect(await current()).toMatchObject({
      arrangement: { revision: 2, made: 1, status: "failed", error: "boom" },
      ready: false,
    });
    expect((await call("POST", `${path()}/arrange`)).statusCode).toBe(201);
  });

  it("places the owner's documents on picture pages, and nobody else's (book-designer.md §6.6)", async () => {
    // Its own release: the others in this suite leave theirs mid-way.
    release = await newRelease();
    checkpoint = await builtCheckpoint(release);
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
    const placed = saved.json().arrangement.inserts[0].pages["0"];
    expect(saved.json().versions[placed].content).toMatchObject({ caption: "A map" });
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
      designs: { [placed]: { document: mine?.id, caption: "A map" } },
    });
  });

  it("places the owner's documents from element designs too (book-designer.md §3.3, §6.6)", async () => {
    release = await newRelease();
    checkpoint = await builtCheckpoint(release);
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

  it("keeps a built checkpoint's PDFs when the same print settings are saved again", async () => {
    release = await newRelease();
    checkpoint = await builtCheckpoint(release);
    const saddle = {
      binding: "saddle",
      caliper: 0.04,
      booklet: { sheets: 3, paper: "a3", width: 297, height: 420 },
    };
    const put = () => call("PUT", `${path()}/print`, saddle);
    const first = await put();
    expect(first.statusCode).toBe(200);
    const revision = first.json().checkpoint.arrangement.revision;
    // The same again, from the database's own order of keys: nothing changes.
    const again = await put();
    expect(again.json().checkpoint.arrangement.revision).toBe(revision);
  });

  it("makes page images of the kept text a block at a time, for the owner only (book-designer.md §6.6)", async () => {
    release = await newRelease();
    checkpoint = await builtCheckpoint(release);
    const block = (n: number, cookie = owner) =>
      call("POST", `${path()}/flip/${n}`, undefined, cookie);
    const asked = await block(0);
    expect([asked.statusCode, asked.json().state]).toEqual([200, "waiting"]);
    expect(builds.queues.flip.added.at(-1)).toEqual({
      id: flipJobId({ checkpointId: checkpoint, block: 0 }),
      job: { checkpointId: checkpoint, block: 0 },
    });
    // Asking again doesn't queue it twice, and the image isn't there yet.
    expect((await block(0)).json().state).toBe("waiting");
    expect((await call("GET", `${path()}/flip/1`)).statusCode).toBe(404);
    await builds.store.put(
      flipImage(checkpoint, 1),
      new Uint8Array([137, 80, 78, 71]),
      "image/png",
    );
    expect((await block(0)).json().state).toBe("done");
    const image = await call("GET", `${path()}/flip/1`);
    expect([image.statusCode, image.headers["content-type"]]).toEqual([200, "image/png"]);
    // Someone else's checkpoint isn't theirs to see.
    expect((await block(0, other)).statusCode).toBeGreaterThanOrEqual(400);
    expect(
      (await call("GET", `${path()}/flip/1`, undefined, other)).statusCode,
    ).toBeGreaterThanOrEqual(400);
  });

  it("needs a new build for a print built before the text was kept, then makes the saved one", async () => {
    const r = await newRelease();
    const id = await builtCheckpoint(r);
    const at = `/api/releases/${r}/checkpoints/${id}`;
    await call("PUT", `${at}/arrangement`, { fixed: {}, inserts: [leaf("b", 1)] });
    for (const f of ["text.pdf", "text-read.pdf", "pages.json"])
      await builds.store.removeAll(`${checkpointPrefix(id)}${f}`);
    const res = await call("GET", `${at}/arrangement`);
    expect([res.statusCode, res.json().code]).toEqual([409, "text-missing"]);
    // The three PDFs are there, but without the text it may be built again.
    expect((await call("POST", `${at}/build`)).statusCode).toBe(201);
    await finishBuild(id);
    const listed = (await call("GET", `/api/releases/${r}`))
      .json()
      .checkpoints.find((c: { id: string }) => c.id === id);
    expect(listed).toMatchObject({ arrangement: { revision: 1, made: 0, status: "queued" } });
    expect(builds.queues.arrange.added.at(-1)?.id).toBe(
      arrangeJobId({ checkpointId: id, revision: 1 }),
    );
  });
});

describe("book-designer.md §6.6: print settings are saved on a built checkpoint", () => {
  it("keeps the preview, makes the PDFs out of date, and needs a build only when the margins widen", async () => {
    const release = await newRelease();
    const id = await builtCheckpoint(release);
    const put = (body: object) =>
      call("PUT", `/api/releases/${release}/checkpoints/${id}/print`, body);
    const base = DEFAULT_LAYOUT.format;
    // To a binding that doesn't widen the inside margin: the text was set with it widened.
    const coil = await put({ binding: "coil", caliper: 0.05 });
    expect(coil.statusCode).toBe(200);
    expect(coil.json().checkpoint).toMatchObject({
      print: { binding: "coil", caliper: 0.05 },
      ready: false,
      needsBuild: true,
      downloaded: false,
    });
    // Back to the first: only its PDFs are to be made again.
    const back = await put({ binding: base.binding, caliper: base.caliper });
    expect(back.json().checkpoint).toMatchObject({ ready: false, needsBuild: false });
    // The same checkpoint: no new one was made for the print settings.
    const state = await call("GET", `/api/releases/${release}`);
    expect(state.json().checkpoints).toHaveLength(1);
    expect((await put({ binding: "nonsense", caliper: 1 })).statusCode).toBe(400);
  });
});

describe("book-designer.md §8: the build editor's Content tool", () => {
  let release: string;

  /** Previews Joel with what's left out, and plays the worker's part; its book.json as text. */
  async function previewed(content?: LayoutSettings["content"]) {
    const layout = content ? { ...settings(), content } : settings();
    const res = await preview(release, { layout });
    expect(res.statusCode).toBe(201);
    const { checkpoint } = res.json();
    const job = { checkpointId: checkpoint.id, book: "Joel", boost: true, first: "right" as const };
    const json = new TextDecoder().decode(
      (await builds.store.get(`${previewPrefix(job)}book.json`))?.body,
    );
    await finishPreview(job);
    return { id: checkpoint.id as string, json };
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
      books: [
        { osis: "Joel", chapters: 5 },
        { osis: "Amos", chapters: 1 },
      ],
      notes: [
        { id: "kjv", abbreviation: "KJV", name: "The KJV translation", books: ["Joel", "Amos"] },
      ],
      collections: [],
    });
    expect(
      (await call("GET", `/api/releases/${release}/content`, undefined, other)).statusCode,
    ).toBe(404);
  });

  it("prints only what's ticked, and keeps what's left out with the checkpoint", async () => {
    const all = await previewed();
    expect(all.json).toContain("KJV note");
    const without = await previewed({ notes: { kjv: ["Joel"] } });
    expect(without.json).not.toContain("KJV note");
    expect(without.id).not.toBe(all.id);
    // Ids the release doesn't have are dropped: these are the first settings again.
    expect((await previewed({ books: ["Ruth"], notes: { kjv: [] } })).id).toBe(all.id);
    const left = await preview(release, {
      layout: { ...settings(), content: { books: ["Joel"] } },
    });
    expect(left.statusCode).toBe(400);
    expect(left.json().code).toBe("book-left-out");
  });

  it("imports another translation's notes, left out of the checkpoints made before", async () => {
    const choices = (await call("GET", `/api/releases/${release}/content/imports`)).json();
    expect(choices.translations).toEqual([
      { id: "alt", abbreviation: "ALT", name: "The ALT translation", allowed: true },
    ]);
    const before = await db
      .select()
      .from(releaseCheckpoint)
      .where(eq(releaseCheckpoint.releaseId, release));
    const res = await call("POST", `/api/releases/${release}/content/translator-notes`, {
      translation: "alt",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().notes).toContainEqual({
      id: "alt",
      abbreviation: "ALT",
      name: "The ALT translation",
      books: ["Joel"],
    });
    for (const c of before) {
      const [now] = await db.select().from(releaseCheckpoint).where(eq(releaseCheckpoint.id, c.id));
      expect((now?.settings as LayoutSettings | undefined)?.content?.notes?.["alt"]).toEqual([
        "Joel",
      ]);
      expect(now?.key).toBe(settingsKey(now?.settings as LayoutSettings));
    }
    // New settings print them, credited.
    const fresh = await previewed();
    expect(fresh.json).toContain("ALT note");
    expect(before.some((c) => c.id === fresh.id)).toBe(false);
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
    expect(choices.collections).toContainEqual({ id: collection, title: "Studies", items: 1 });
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
    const theirs = await call(
      "POST",
      `/api/releases/${release}/content/collections`,
      { collection },
      other,
    );
    expect(theirs.statusCode).toBe(404);
  });

  it("builds the whole book with only what's ticked", async () => {
    const id = await builtCheckpoint(release, {
      ...settings({ fontSize: 9.5 }),
      content: { books: ["Amos"], notes: { alt: ["Joel"] } },
    });
    const book = JSON.stringify(await bookJson(`${checkpointPrefix(id)}book.json`));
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
    expect(view.notes).toContainEqual({ ...kjv, books: ["Amos"] });
    // Two checkpoints made before, the second with the KJV's notes on Amos left out.
    const made: string[] = [];
    for (const content of [undefined, { notes: { kjv: ["Amos"] } }]) {
      const res = await preview(release, {
        layout: content ? { ...settings(), content } : settings(),
      });
      expect(res.statusCode).toBe(201);
      const id = res.json().checkpoint.id as string;
      made.push(id);
      await finishPreview({ checkpointId: id, book: "Joel", boost: true, first: "right" });
    }
    const imports = `/api/releases/${release}/content/imports`;
    expect((await call("GET", imports)).json().translations).toContainEqual({
      ...kjv,
      allowed: true,
    });
    const res = await call("POST", `/api/releases/${release}/content/translator-notes`, {
      translation: "kjv",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().notes).toContainEqual({ ...kjv, books: ["Joel", "Amos"] });
    // On the ALT's verses of Joel, after the ALT's own.
    const joel = await db
      .select()
      .from(editionReleaseChapter)
      .where(
        and(eq(editionReleaseChapter.releaseId, release), eq(editionReleaseChapter.book, "Joel")),
      );
    const text = JSON.stringify(joel.map((c) => c.verses));
    expect(text).toContain("ALT note");
    expect(text).toContain("KJV note");
    // Each checkpoint leaves Joel's new notes out, and keeps what it left out before.
    const left = [];
    for (const id of made) {
      const [c] = await db.select().from(releaseCheckpoint).where(eq(releaseCheckpoint.id, id));
      left.push((c?.settings as LayoutSettings | undefined)?.content?.notes?.["kjv"]);
    }
    expect(left).toEqual([["Joel"], ["Amos", "Joel"]]);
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
    const res = await preview(release);
    const id = res.json().checkpoint.id as string;
    const job = { checkpointId: id, book: "Joel", boost: true, first: "right" as const };
    const url = `/api/releases/${release}/checkpoints/${id}/previews/Joel/boost/right/chapters`;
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

describe("designer.md §9: page designs belong to the release, placed by version", () => {
  const otherCookie = () => other;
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
  const leaf = { id: "p", at: 1, leaves: 1, paper: { kind: "gloss", gsm: 170 } };
  let release: string;
  let a: string;
  let b: string;
  const at = (checkpoint: string) => `/api/releases/${release}/checkpoints/${checkpoint}`;
  const place = (checkpoint: string, version?: string) =>
    call("PUT", `${at(checkpoint)}/arrangement`, {
      fixed: {},
      inserts: [{ ...leaf, ...(version ? { pages: { "0": version } } : {}) }],
    });
  const save = (checkpoint: string, design: object | null) =>
    call("PUT", `${at(checkpoint)}/pages/p/0`, { design });
  const placed = async (checkpoint: string) => {
    const view = (await call("GET", `${at(checkpoint)}/arrangement`)).json();
    const version = view.arrangement.inserts[0]?.pages?.["0"] as string | undefined;
    return { version, content: version ? view.versions[version]?.content : undefined, view };
  };
  const designs = async (of = release) =>
    (await call("GET", `/api/releases/${of}/page-designs`)).json();

  it("copies a version on write: an edit in one checkpoint never changes another, so Restore gives it back as left", async () => {
    release = await newRelease();
    a = await builtCheckpoint(release, settings({ width: 140 }));
    b = await builtCheckpoint(release, settings({ width: 141 }));
    await place(a);
    const first = await save(a, text("One"));
    expect(first.statusCode).toBe(200);
    const v1 = (await placed(a)).version ?? "";
    expect((await place(b, v1)).statusCode).toBe(200);
    // Placed on both: changing it on b makes b a version of its own.
    await save(b, text("Two"));
    const v2 = (await placed(b)).version ?? "";
    expect(v2).not.toBe(v1);
    expect((await placed(a)).content.layers[0].text).toBe("One");
    // b's version is its alone now: changed in place.
    await save(b, text("Three"));
    expect((await placed(b)).version).toBe(v2);
    const [design] = await designs();
    expect(design.latest).toMatchObject({ id: v2, content: { layers: [{ text: "Three" }] } });
    expect(design.placements).toHaveLength(2);
    expect((await placed(a)).view.versions[v1].latest).toBe(false);
  });

  it("puts one version on every page of its design, and drops the version left unplaced", async () => {
    const [design] = await designs();
    const res = await call("PUT", `/api/releases/${release}/page-designs/${design.id}/placements`, {
      version: design.latest.id,
    });
    expect(res.statusCode).toBe(200);
    expect((await placed(a)).version).toBe(design.latest.id);
    expect((await placed(a)).content.layers[0].text).toBe("Three");
    expect(
      await db.select().from(pageDesignVersion).where(eq(pageDesignVersion.designId, design.id)),
    ).toHaveLength(1);
  });

  it("sizes a version's text for the page it's placed on", async () => {
    await save(a, text("Sized", 100));
    const [design] = await designs();
    await call("PUT", `/api/releases/${release}/page-designs/${design.id}/placements`, {
      version: design.latest.id,
    });
    // Made 140 mm wide, shown and printed 141 mm wide.
    expect((await placed(b)).content.layers[0].size).toBe(100.5);
  });

  it("places only the release's own designs", async () => {
    const other = await newRelease();
    const c = await builtCheckpoint(other);
    await call("PUT", `/api/releases/${other}/checkpoints/${c}/arrangement`, {
      fixed: {},
      inserts: [leaf],
    });
    await call("PUT", `/api/releases/${other}/checkpoints/${c}/pages/p/0`, { design: text("x") });
    const theirs = (await designs(other))[0].latest.id;
    const res = await place(a, theirs);
    expect([res.statusCode, res.json().code]).toEqual([400, "design-invalid"]);
  });

  it("keeps a design no page places, and deleting one leaves its pages blank", async () => {
    await save(b, null);
    await save(a, null);
    const [kept] = await designs();
    expect(kept.placements).toEqual([]);
    await place(a, kept.latest.id);
    const gone = await call("DELETE", `/api/releases/${release}/page-designs/${kept.id}`);
    expect([gone.statusCode, gone.json()]).toEqual([200, []]);
    expect((await placed(a)).version).toBeUndefined();
  });

  it("copies a design in from another release, and Make a copy takes them all, unplaced", async () => {
    await save(a, text("Here"));
    const [mine] = await designs();
    const other = await newRelease();
    const copied = await call("POST", `/api/releases/${other}/page-designs`, { from: mine.id });
    expect(copied.statusCode).toBe(201);
    expect(copied.json()).toMatchObject([{ latest: { content: { layers: [{ text: "Here" }] } } }]);
    expect(copied.json()[0].id).not.toBe(mine.id);
    const copy = await call("POST", `/api/releases/${release}/copy`, { name: crypto.randomUUID() });
    const listed = await designs(copy.json().release.id);
    expect(listed).toMatchObject([
      { placements: [], latest: { content: { layers: [{ text: "Here" }] } } },
    ]);
    const all = (await call("GET", "/api/page-designs")).json();
    expect(all.releases.map((r: { release: { id: string } }) => r.release.id)).toContain(release);
  });

  it("empties a copied frame whose document is gone, and keeps others' designs from them", async () => {
    const gone = "22222222-2222-4222-8222-222222222222";
    const [d] = await designs();
    await db
      .update(pageDesignVersion)
      .set({
        content: {
          version: 1,
          layers: [
            {
              type: "image",
              id: "i",
              box: { x: 0, y: 0, w: 1, h: 1 },
              asset: gone,
              assetPage: 1,
              fit: "fill",
              zoom: 1,
              focus: { x: 0.5, y: 0.5 },
            },
          ],
        },
      })
      .where(eq(pageDesignVersion.id, d.latest.id));
    const other = await newRelease();
    const copied = await call("POST", `/api/releases/${other}/page-designs`, { from: d.id });
    expect(copied.json()[0].latest.content.layers[0].asset).toBeNull();
    // Someone else can neither copy into the release nor list its designs.
    const theirs = await call(
      "POST",
      `/api/releases/${other}/page-designs`,
      { from: d.id },
      otherCookie(),
    );
    expect(theirs.statusCode).toBeGreaterThanOrEqual(403);
    const listed = await call(
      "GET",
      `/api/releases/${release}/page-designs`,
      undefined,
      otherCookie(),
    );
    expect(listed.statusCode).toBeGreaterThanOrEqual(403);
    const unknown = await call("POST", `/api/releases/${other}/page-designs`, {
      from: "33333333-3333-4333-8333-333333333333",
    });
    expect([unknown.statusCode, unknown.json().code]).toEqual([404, "unknown-page-design"]);
  });

  it("checks the page is one of the insert's", async () => {
    const res = await call("PUT", `${at(a)}/pages/p/5`, { design: text("x") });
    expect([res.statusCode, res.json().code]).toEqual([404, "unknown-page"]);
  });

  it("drops the versions a deleted checkpoint alone placed, keeping each design's latest", async () => {
    release = await newRelease();
    a = await builtCheckpoint(release, settings({ width: 142 }));
    b = await builtCheckpoint(release, settings({ width: 143 }));
    await place(a);
    await save(a, text("Old"));
    const old = (await placed(a)).version ?? "";
    await place(b, old);
    await save(b, text("New"));
    const [design] = await designs();
    expect(
      await db.select().from(pageDesignVersion).where(eq(pageDesignVersion.designId, design.id)),
    ).toHaveLength(2);
    expect((await call("DELETE", at(a))).statusCode).toBe(204);
    const left = await db
      .select()
      .from(pageDesignVersion)
      .where(eq(pageDesignVersion.designId, design.id));
    expect(left.map((v) => v.id)).toEqual([design.latest.id]);
  });

  it("changes nothing in a published release", async () => {
    // A checkpoint with its PDFs made as it is: b's arrangement changed since.
    const c = await builtCheckpoint(release, settings({ width: 144 }));
    await call("GET", `${at(c)}/files/print.pdf`);
    const published = await publish(release, c, "Locked");
    expect([published.statusCode, published.json().code]).toEqual([201, undefined]);
    const [design] = await designs();
    const tries = [
      await save(b, text("Changed")),
      await call("DELETE", `/api/releases/${release}/page-designs/${design.id}`),
      await call("PUT", `/api/releases/${release}/page-designs/${design.id}/placements`, {
        version: design.latest.id,
      }),
      await call("POST", `/api/releases/${release}/page-designs`, { from: design.id }),
    ];
    for (const res of tries)
      expect([res.statusCode, res.json().code]).toEqual([409, "release-published"]);
    // Its designs stay, to copy from.
    expect(await designs()).toHaveLength(1);
  });
});

describe("designer.md §5.1: spreads across two facing pages", () => {
  const text = (words: string) => ({
    version: 1,
    layers: [
      {
        type: "text",
        id: "t",
        box: { x: 0.1, y: 0.1, w: 0.8, h: 0.1 },
        text: words,
        size: 12,
        align: "center",
        bold: false,
        italic: false,
        color: "#000000",
      },
    ],
  });
  // Two leaves after the first text leaf: the insert's pages 1 and 2 face (book pages 4 and 5).
  const leaf = { id: "p", at: 1, leaves: 2, paper: { kind: "gloss", gsm: 170 } };
  let release: string;
  let c: string;
  const at = () => `/api/releases/${release}/checkpoints/${c}`;
  const view = async () => (await call("GET", `${at()}/arrangement`)).json();
  const save = (page: number, design: object | null) =>
    call("PUT", `${at()}/pages/p/${page}`, { design });
  const spread = (page: number, on: boolean, design: object) =>
    call("PUT", `${at()}/pages/p/${page}/spread`, { spread: on, design });
  const designs = async () => (await call("GET", `/api/releases/${release}/page-designs`)).json();

  it("makes a page a spread with the next: the next page's own design is taken off it, the page's old one deleted", async () => {
    release = await newRelease();
    c = await builtCheckpoint(release, settings({}));
    await call("PUT", `${at()}/arrangement`, { fixed: {}, inserts: [leaf] });
    await save(1, text("Left page"));
    await save(2, text("Right page"));
    expect(await designs()).toHaveLength(2);
    const res = await spread(1, true, text("Across"));
    expect(res.statusCode).toBe(200);
    const pages = res.json().arrangement.inserts[0].pages;
    expect(Object.keys(pages)).toEqual(["1"]);
    expect(res.json().versions[pages["1"]]).toMatchObject({
      spread: true,
      content: { layers: [{ text: "Across" }] },
    });
    // Page 2's design is kept, unplaced; page 1's, placed nowhere else, is gone.
    const list = await designs();
    expect(list.map((d: { spread: boolean }) => d.spread).sort()).toEqual([false, true]);
    expect(list.find((d: { spread: boolean }) => !d.spread).latest.content.layers[0].text).toBe(
      "Right page",
    );
  });

  it("keeps the page after for the spread, and a spread emptied stays one", async () => {
    const taken = await save(2, text("Mine"));
    expect([taken.statusCode, taken.json().code]).toEqual([409, "page-taken"]);
    const emptied = await save(1, null);
    expect(emptied.statusCode).toBe(200);
    const v = emptied.json().arrangement.inserts[0].pages["1"];
    expect(emptied.json().versions[v]).toMatchObject({ spread: true, content: { layers: [] } });
  });

  it("refuses a spread on pages that don't face, and a design on a page a spread takes", async () => {
    const notFacing = await spread(0, true, text("Wrong way"));
    expect([notFacing.statusCode, notFacing.json().code]).toEqual([409, "spread-not-facing"]);
    const { arrangement } = await view();
    const v = arrangement.inserts[0].pages["1"];
    const other = (await designs()).find((d: { spread: boolean }) => !d.spread).latest.id;
    const clash = await call("PUT", `${at()}/arrangement`, {
      fixed: {},
      inserts: [{ ...leaf, pages: { "1": v, "2": other } }],
    });
    expect([clash.statusCode, clash.json().code]).toEqual([400, "design-invalid"]);
    // Moved onto a right-hand page by hand: refused, as it would print split.
    const moved = await call("PUT", `${at()}/arrangement`, {
      fixed: {},
      inserts: [{ ...leaf, pages: { "2": v } }],
    });
    expect([moved.statusCode, moved.json().code]).toEqual([409, "spread-not-facing"]);
  });

  it("tells the worker which versions are spreads", async () => {
    await save(1, text("Across again"));
    const { arrangement } = await view();
    const arranged = await call("POST", `${at()}/arrange`);
    expect(arranged.statusCode).toBe(201);
    const job = builds.queues.arrange.added.at(-1)?.job;
    expect(job).toMatchObject({ spreads: [arrangement.inserts[0].pages["1"]] });
    const revision = (job as { revision: number }).revision;
    builds.queues.arrange.finish(arrangeJobId({ checkpointId: c, revision }), {
      revision,
      pages: 12,
      spine: 0.9,
    });
  });

  it("makes a spread one page again, deleting the spread design it was alone on", async () => {
    const res = await spread(1, false, text("One page"));
    expect(res.statusCode).toBe(200);
    const v = res.json().arrangement.inserts[0].pages["1"];
    expect(res.json().versions[v]).toMatchObject({ spread: false });
    expect((await designs()).map((d: { spread: boolean }) => d.spread)).toEqual([false, false]);
  });
});
