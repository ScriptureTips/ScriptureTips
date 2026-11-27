import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  type Book,
  BUILD_FILES,
  buildPrefix,
  DEFAULT_LAYOUT,
  type LayoutSettings,
} from "@scripturetips/book";
import {
  type Database,
  editionRelease,
  editionReleaseChapter,
  eq,
  pdfBuild,
  translation,
  translationBook,
  translatorNote,
  verseText,
} from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { signIn, testAccounts } from "../auth/test-support.ts";
import type { BuildView } from "./pdf-builds.service.ts";
import { testBuilds } from "./test-support.ts";

let db: Database;
let drop: () => Promise<void>;
let app: NestFastifyApplication;
let owner: string;
let other: string;
/** The edition's releases. */
let releases: string;
let edition: string;
const builds = testBuilds(20);

beforeAll(async () => {
  let url: string;
  ({ db, url, drop } = await testDatabase());
  // Two translations of the same verse, each with a translator's note on it.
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
    await db
      .insert(translationBook)
      .values({ translationId: t.id, book: "Joel", usfm: "JOL", position: 0, names: {} });
    const start = 29 * 10_000_000 + 1 * 10_000 + 10;
    const [verse] = await db
      .insert(verseText)
      .values({
        translationId: t.id,
        book: "Joel",
        chapter: 1,
        verse: 1,
        canonical: ["Joel.1.1"],
        mapping: "same",
        canonicalRange: { start, end: start + 9 },
        headings: [],
        content: [`${abbreviation} 1:1.`, { type: "note", position: 0 }],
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
  const accounts = testAccounts();
  app = await createApp({ databaseUrl: url, accounts: accounts.settings, builds: builds.settings });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = await signIn(app, accounts.sent, "ed@example.com");
  await call("PUT", "/api/account", { handle: "bookmaker", name: "Edwin Author" });
  const made = await call("POST", "/api/compilations", {
    title: "My Bible",
    abbreviation: "Mine",
    base: "kjv",
  });
  if (made.statusCode !== 201) throw new Error(`no compilation: ${made.body}`);
  const added = await call("POST", "/api/compilations/mine/editions", { title: "Family" });
  if (added.statusCode !== 201) throw new Error(`no edition: ${added.body}`);
  edition = added.json().edition.id;
  releases = `/api/compilations/mine/editions/${edition}/releases`;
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
  app.inject({
    method,
    url,
    headers: cookie ? { cookie } : {},
    ...(payload ? { payload } : {}),
  });

const settings = (changes: Partial<LayoutSettings["format"]> = {}): LayoutSettings => ({
  ...DEFAULT_LAYOUT,
  format: { ...DEFAULT_LAYOUT.format, ...changes },
});

describe("book-designer.md §4: an edition's releases", () => {
  let id: string;

  it("offers a build's choices, their limits and the layout a new one starts with", async () => {
    const res = await call("GET", "/api/layout-options");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.json()).toMatchObject({
      bindings: ["perfect", "case", "coil", "saddle"],
      fonts: { body: ["Gentium"] },
      limits: { margin: { min: 5, max: 60 } },
      defaults: DEFAULT_LAYOUT,
    });
    expect(res.json().presets.map((p: { id: string }) => p.id)).toContain("a4");
    expect((await call("GET", "/api/layout-options", undefined, "")).statusCode).toBe(401);
  });

  it("creates one under the edition's next number, and reads it back", async () => {
    const res = await call("POST", releases, { title: "First printing" });
    expect(res.statusCode).toBe(201);
    id = res.json().release.id;
    expect(res.json().release).toMatchObject({ number: 1, title: "First printing" });
    const read = await call("GET", `${releases}/${id}`);
    expect(read.json().release).toMatchObject({ number: 1, title: "First printing" });
  });

  it("can be renamed, as often as wanted", async () => {
    const res = await call("PUT", `${releases}/${id}`, { title: "Sermons" });
    expect(res.statusCode).toBe(200);
    expect(res.json().release).toMatchObject({ id, number: 1, title: "Sermons" });
    // Saving it again under its own name is no clash.
    const again = await call("PUT", `${releases}/${id}`, { title: "Sermons" });
    expect(again.statusCode).toBe(200);
  });

  it("keeps names apart within the edition, and uses no number on a refused one", async () => {
    const taken = await call("POST", releases, { title: "Sermons" });
    expect(taken.statusCode).toBe(409);
    expect(taken.json().code).toBe("release-title-taken");
    const second = await call("POST", releases, { title: "Study" });
    expect(second.json().release.number).toBe(2);
    const renamed = await call("PUT", `${releases}/${second.json().release.id}`, {
      title: "Sermons",
    });
    expect(renamed.json().code).toBe("release-title-taken");
    // A release holds no layout: that's its builds'.
    const layout = await call("POST", releases, { title: "Laid out", settings: settings() });
    expect(layout.statusCode).toBe(400);
  });

  it("doesn't give a number out again", async () => {
    const third = await call("POST", releases, { title: "Short-lived" });
    await db.delete(editionRelease).where(eq(editionRelease.id, third.json().release.id));
    const next = await call("POST", releases, { title: "Fourth" });
    expect(next.json().release.number).toBe(4);
    await db.delete(editionRelease).where(eq(editionRelease.id, next.json().release.id));
  });

  it("is its owner's alone, and one edition's alone", async () => {
    const body = { title: "Theirs" };
    for (const res of [
      await call("GET", `${releases}/${id}`, undefined, other),
      await call("PUT", `${releases}/${id}`, body, other),
      await call("POST", releases, body, other),
      await call("POST", `${releases}/${id}/builds`, {}, other),
    ])
      expect(res.statusCode).toBe(404);
    expect((await call("GET", `${releases}/${id}`, undefined, "")).statusCode).toBe(401);
    const second = await call("POST", "/api/compilations/mine/editions", { title: "Gift" });
    const elsewhere = `/api/compilations/mine/editions/${second.json().edition.id}/releases/${id}`;
    const res = await call("GET", elsewhere);
    expect([res.statusCode, res.json().code]).toEqual([404, "unknown-release"]);
    const draft = await call("POST", `${elsewhere}/builds`, {});
    expect([draft.statusCode, draft.json().code]).toEqual([404, "unknown-release"]);
  });

  it("is listed with its edition, in order (book-designer.md §8)", async () => {
    const res = await call("GET", "/api/editions");
    const [first, second] = res.json().editions;
    expect(first.releases).toEqual([
      { id, number: 1, title: "Sermons" },
      { id: expect.any(String), number: 2, title: "Study" },
    ]);
    expect(second).toMatchObject({ title: "Gift", releases: [] });
    // Each edition counts its own.
    const theirs = await call("POST", `/api/compilations/mine/editions/${second.id}/releases`, {
      title: "Sermons",
    });
    expect(theirs.json().release.number).toBe(1);
    await db.delete(editionRelease).where(eq(editionRelease.id, theirs.json().release.id));
  });

  describe("its builds (book-designer.md §8, EditionBuild)", () => {
    const list = async (): Promise<BuildView[]> =>
      (await call("GET", `${releases}/${id}/builds`)).json().builds;
    const of = async (buildId: string) => (await list()).find((b) => b.id === buildId);
    const add = (body: object = {}, release = id) =>
      call("POST", `${releases}/${release}/builds`, body);
    const at = (buildId: string) => `/api/compilations/mine/pdf-builds/${buildId}`;
    const save = (buildId: string, chosen: LayoutSettings, cookie = owner) =>
      call("PUT", at(buildId), { settings: chosen }, cookie);
    const build = (buildId: string, cookie = owner) =>
      call("POST", `${at(buildId)}/build`, undefined, cookie);
    const publish = (buildId: string, cookie = owner) =>
      call("POST", `${at(buildId)}/publish`, undefined, cookie);
    const remove = (buildId: string, cookie = owner) =>
      call("DELETE", at(buildId), undefined, cookie);
    const filesOf = (buildId: string) => builds.store.list(buildPrefix(buildId));
    const bookOf = async (buildId: string) => {
      const file = await builds.store.get(`${buildPrefix(buildId)}book.json`);
      return JSON.parse(new TextDecoder().decode(file?.body)) as Book;
    };
    const refused = async (res: ReturnType<typeof call>) => {
      const r = await res;
      return [r.statusCode, r.json().code];
    };
    /** Plays the worker's part. */
    const finish = async (buildId: string) => {
      for (const name of ["book.pdf", "cover.pdf", "book.typ", "cover.typ"] as const)
        await builds.store.put(`${buildPrefix(buildId)}${name}`, name, BUILD_FILES[name]);
      builds.queue.finish(buildId, {
        pages: 4,
        spine: 0.2,
        renderer: "typst 0.15.1",
        innerMargin: 19,
      });
      await list();
    };
    const pocket = settings({ width: 127 });
    const bigger = settings({ width: 127, fontSize: 11, leading: 14 });
    let first: string;
    let second: string;

    it("has none until one is added", async () => {
      expect(await list()).toEqual([]);
    });

    it("starts as a draft in the default layout, with nothing built", async () => {
      const queued = builds.queue.added.length;
      const res = await add();
      expect(res.statusCode).toBe(201);
      first = res.json().build.id;
      expect(res.json().build).toMatchObject({
        releaseId: id,
        settings: DEFAULT_LAYOUT,
        status: "unbuilt",
        outdated: false,
        publishedAt: null,
        number: null,
        files: [],
      });
      expect(builds.queue.added.length).toBe(queued);
      expect(await filesOf(first)).toEqual([]);
      // It's not among the compilation's builds until it's built.
      const all = await call("GET", "/api/compilations/mine/pdf-builds");
      expect(all.json().builds.map((b: BuildView) => b.id)).not.toContain(first);
    });

    it("keeps its own layout, changed as often as wanted", async () => {
      second = (await add({ settings: bigger })).json().build.id;
      const res = await save(first, pocket);
      expect(res.statusCode).toBe(200);
      expect(res.json().build).toMatchObject({ settings: pocket, status: "unbuilt" });
      expect((await of(second))?.settings).toEqual(bigger);
    });

    it("says what's wrong with a layout a book can't be set with, and saves nothing", async () => {
      for (const [changes, code] of [
        [{ width: 20 }, "width-out-of-range"],
        [{ fontSize: 14, leading: 12 }, "leading-too-tight"],
        [{ width: 80 }, "text-too-narrow"],
      ] as const) {
        expect(await refused(add({ settings: settings(changes) }))).toEqual([400, code]);
        expect(await refused(save(first, settings(changes)))).toEqual([400, code]);
      }
      expect((await of(first))?.settings).toEqual(pocket);
      expect(await list()).toHaveLength(2);
      expect((await add({ settings: { fonts: {} } })).statusCode).toBe(400);
    });

    it("gives an option added since a layout was saved its default", async () => {
      await db
        .update(pdfBuild)
        .set({ settings: { format: { width: 127 } } })
        .where(eq(pdfBuild.id, second));
      expect((await of(second))?.settings).toEqual(pocket);
      await save(second, bigger);
    });

    it("can't be published before it's built", async () => {
      expect(await refused(publish(first))).toEqual([409, "file-not-ready"]);
    });

    it("is built in its own place, in its layout", async () => {
      const res = await build(first);
      expect(res.statusCode).toBe(201);
      expect(res.json().build).toMatchObject({ id: first, status: "queued", outdated: false });
      expect(builds.queue.added.at(-1)).toEqual({ buildId: first });
      const book = await bookOf(first);
      expect(book.format).toEqual(pocket.format);
      expect(book.fonts).toEqual(pocket.fonts);
      expect(await list()).toHaveLength(2);
    });

    it("isn't changed, published or deleted while it's being built", async () => {
      for (const res of [save(first, bigger), build(first), publish(first), remove(first)])
        expect(await refused(res)).toEqual([409, "build-in-progress"]);
    });

    it("keeps its PDF while its layout is the one that was built", async () => {
      await finish(first);
      expect(await refused(build(first))).toEqual([409, "file-exists"]);
      // Saved unchanged, it's the same layout.
      await save(first, pocket);
      expect(await of(first)).toMatchObject({ status: "done", outdated: false });
    });

    it("is out of date once its layout changes, and can't be published until rebuilt", async () => {
      const res = await save(first, bigger);
      expect(res.json().build).toMatchObject({ status: "done", outdated: true });
      expect(res.json().build.files).toContain("book.pdf");
      expect(await refused(publish(first))).toEqual([409, "build-outdated"]);
      // Changed back, the PDF is right again.
      expect((await save(first, pocket)).json().build.outdated).toBe(false);
      await save(first, bigger);
      expect((await build(first)).statusCode).toBe(201);
      // What was made before goes: the worker sets it afresh.
      expect(await filesOf(first)).toEqual([`${buildPrefix(first)}book.json`]);
      expect((await bookOf(first)).format).toEqual(bigger.format);
      expect(builds.queue.added.at(-1)).toEqual({ buildId: first });
      await finish(first);
      expect(await of(first)).toMatchObject({ status: "done", outdated: false });
    });

    it("can be tried again when it failed", async () => {
      await build(second);
      builds.queue.fail(second, "typst: error");
      await list();
      expect((await of(second))?.status).toBe("failed");
      expect(await refused(publish(second))).toEqual([409, "file-not-ready"]);
      expect((await build(second)).statusCode).toBe(201);
      await finish(second);
    });

    it("is published under its release's next number, which locks that build only", async () => {
      expect((await publish(second, other)).statusCode).toBe(404);
      const res = await publish(second);
      expect(res.statusCode).toBe(201);
      const { publishedAt } = res.json().build;
      expect(res.json().build).toMatchObject({ number: 1, publishedAt: expect.any(String) });
      // Publishing it again changes nothing.
      expect((await publish(second)).json().build).toMatchObject({ number: 1, publishedAt });
      expect(await refused(save(second, pocket))).toEqual([409, "build-published"]);
      expect(await refused(build(second))).toEqual([409, "file-exists"]);
      expect((await of(second))?.settings).toEqual(bigger);
      // The other draft and the release carry on.
      expect((await save(first, pocket)).statusCode).toBe(200);
      expect((await call("PUT", `${releases}/${id}`, { title: "Sermons" })).statusCode).toBe(200);
      const third = await add();
      expect(third.statusCode).toBe(201);
      expect((await remove(third.json().build.id)).statusCode).toBe(204);
    });

    it("numbers the next published build of the release after it", async () => {
      await build(first);
      await finish(first);
      expect((await publish(first)).json().build.number).toBe(2);
    });

    it("builds a published one again only once its PDF is gone, as it was", async () => {
      const before = await of(first);
      await builds.store.removeAll(`${buildPrefix(first)}book.pdf`);
      expect((await of(first))?.files).not.toContain("book.pdf");
      const res = await build(first);
      expect(res.json().build).toMatchObject({
        id: first,
        status: "queued",
        number: 2,
        publishedAt: before?.publishedAt,
        settings: pocket,
      });
      // From the sources it kept.
      expect(builds.queue.added.at(-1)).toEqual({ buildId: first, stored: true });
      await finish(first);
      expect((await of(first))?.files).toContain("book.pdf");
    });

    it("describes it again, in its own layout, when nothing of it is left", async () => {
      await builds.store.removeAll(buildPrefix(second));
      // The older route for building again does the same for a release's build.
      expect((await call("POST", `${at(second)}/rerun`)).statusCode).toBe(201);
      expect((await bookOf(second)).format).toEqual(bigger.format);
      expect(builds.queue.added.at(-1)).toEqual({ buildId: second });
      await finish(second);
    });

    it("is changed and built only by its owner", async () => {
      for (const res of [save(first, pocket, other), build(first, other), remove(first, other)])
        expect((await res).statusCode).toBe(404);
      const theirs = await call("GET", `${releases}/${id}/builds`, undefined, other);
      expect(theirs.statusCode).toBe(404);
    });

    it("is deleted with its files, published or not, and its number isn't used again", async () => {
      expect((await remove(first)).statusCode).toBe(204);
      expect(await filesOf(first)).toEqual([]);
      const next = (await add()).json().build.id;
      await build(next);
      await finish(next);
      expect((await publish(next)).json().build.number).toBe(3);
      for (const buildId of [next, second]) {
        expect((await remove(buildId)).statusCode).toBe(204);
        expect(await filesOf(buildId)).toEqual([]);
      }
      expect(await list()).toEqual([]);
      expect((await call("GET", `${releases}/${id}`)).statusCode).toBe(200);
    });
  });

  describe("its content (book-designer.md §8, a release is a copy of its edition)", () => {
    const family = () => `/api/compilations/mine/editions/${edition}`;
    const draft = async (release: string, layout = settings()) => {
      const res = await call("POST", `${releases}/${release}/builds`, { settings: layout });
      expect(res.statusCode).toBe(201);
      return res.json().build.id as string;
    };
    const request = async (release: string, layout = settings()) =>
      call("POST", `/api/compilations/mine/pdf-builds/${await draft(release, layout)}/build`);
    /** Builds a release in a layout and gives back the book described for the worker. */
    const built = async (release: string, layout = settings()): Promise<Book> => {
      const res = await request(release, layout);
      expect(res.statusCode).toBe(201);
      const id = res.json().build.id;
      const file = await builds.store.get(`${buildPrefix(id)}book.json`);
      // One build at a time: this one is over, as far as the next is concerned.
      builds.queue.fail(id, "not rendered");
      await call("GET", `${releases}/${release}/builds`);
      return JSON.parse(new TextDecoder().decode(file?.body)) as Book;
    };
    const make = async (title: string) => {
      const res = await call("POST", releases, { title });
      expect(res.statusCode).toBe(201);
      return res.json().release.id as string;
    };
    const license = (catalogId: string, licenseKey: string) =>
      db.update(translation).set({ licenseKey }).where(eq(translation.catalogId, catalogId));
    let frozen: string;
    let body: Book["body"];

    it("keeps the text, notes and collections the edition had when it was made", async () => {
      const collection = (await call("POST", "/api/collections", { title: "Sermons" })).json().id;
      const noted = await call("POST", "/api/annotations", {
        source: "Joel.1.1",
        body: "As it was",
        collections: [collection],
      });
      expect(noted.statusCode).toBe(201);
      await call("PUT", `${family()}/collections`, { collections: [collection] });

      frozen = await make("Frozen");
      expect((await call("GET", `${releases}/${frozen}`)).json().release.hasContent).toBe(true);
      const [row] = await db.select().from(editionRelease).where(eq(editionRelease.id, frozen));
      expect(row?.content).toMatchObject({
        title: "My Bible",
        abbreviation: "Mine",
        collections: [{ title: "Sermons", annotations: [{ body: "As it was" }], links: [] }],
      });
      body = (await built(frozen)).body;
      expect(JSON.stringify(body)).toContain("KJV 1:1.");
      expect(JSON.stringify(body)).toContain("KJV note");
    });

    it("builds the same book at another page size, whatever has changed since", async () => {
      // The compilation, the edition's translator's notes and its collections all change.
      const source = await call("PUT", "/api/compilations/mine/books/Joel/source", {
        source: "alt",
      });
      expect(source.statusCode).toBe(200);
      for (const changed of [
        await call("PATCH", "/api/compilations/mine", { title: "Renamed" }),
        await call("PUT", `${family()}/translator-notes/alt`, { included: false }),
        await call("PUT", `${family()}/collections`, { collections: [] }),
      ])
        expect(changed.statusCode).toBe(200);

      const small = await built(frozen, settings({ width: 127, height: 203 }));
      expect(small.format).toMatchObject({ width: 127, height: 203 });
      expect(small.title).toBe("My Bible");
      expect(small.body).toEqual(body);
      const [row] = await db.select().from(editionRelease).where(eq(editionRelease.id, frozen));
      expect(row?.content).toMatchObject({
        title: "My Bible",
        collections: [{ title: "Sermons" }],
      });
    });

    it("leaves the changes to a release made after them", async () => {
      const book = await built(await make("Later"));
      expect(book.title).toBe("Renamed");
      expect(JSON.stringify(book.body)).toContain("ALT 1:1.");
      expect(JSON.stringify(book.body)).not.toContain("ALT note");
    });

    it("can't be built if it was made before releases kept their content", async () => {
      const old = await make("Old");
      await db.update(editionRelease).set({ content: null }).where(eq(editionRelease.id, old));
      expect((await call("GET", `${releases}/${old}`)).json().release.hasContent).toBe(false);
      const res = await call("POST", `${releases}/${old}/builds`, {});
      expect([res.statusCode, res.json().code]).toEqual([409, "release-without-content"]);
    });

    it("is checked against its translations' licenses as they are now", async () => {
      await license("kjv", "not-recorded");
      const res = await request(frozen);
      expect([res.statusCode, res.json().code]).toEqual([400, "build-not-allowed"]);
      await license("kjv", "public-domain");
    });

    it("isn't made when a license forbids the text, and nothing is saved", async () => {
      await license("alt", "not-recorded");
      const res = await call("POST", releases, { title: "Refused" });
      expect([res.statusCode, res.json().code]).toEqual([400, "build-not-allowed"]);
      const rows = await db.select().from(editionRelease);
      expect(rows.map((r) => r.title)).not.toContain("Refused");
      await license("alt", "public-domain");
    });
  });

  it("goes with its edition, as do its builds and their files", async () => {
    const made = await call("POST", releases, { title: "Last" });
    const release = made.json().release.id;
    const added = await call("POST", `${releases}/${release}/builds`, {});
    const asked = await call(
      "POST",
      `/api/compilations/mine/pdf-builds/${added.json().build.id}/build`,
    );
    expect(asked.statusCode).toBe(201);
    expect((await call("DELETE", `/api/compilations/mine/editions/${edition}`)).statusCode).toBe(
      204,
    );
    expect(await db.select().from(editionRelease)).toEqual([]);
    expect(await db.select().from(pdfBuild)).toEqual([]);
    expect(await builds.store.list("pdf-builds/")).toEqual([]);
    expect(await db.select().from(editionReleaseChapter)).toEqual([]);
  });
});
