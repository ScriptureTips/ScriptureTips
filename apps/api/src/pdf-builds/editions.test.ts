import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { type Book, BUILD_FILES, buildPrefix } from "@scripturetips/book";
import {
  compilation,
  type Database,
  edition,
  eq,
  pdfBuild,
  translation,
  translationBook,
  verseText,
} from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { signIn, testAccounts } from "../auth/test-support.ts";
import { testBuilds } from "./test-support.ts";

let db: Database;
let drop: () => Promise<void>;
let app: NestFastifyApplication;
let owner: string;
let other: string;
const builds = testBuilds(20);

beforeAll(async () => {
  let url: string;
  ({ db, url, drop } = await testDatabase());
  const [t] = await db
    .insert(translation)
    .values({
      catalogId: "kjv",
      abbreviation: "KJV",
      name: "King James",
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
  await db.insert(verseText).values({
    translationId: t.id,
    book: "Joel",
    chapter: 1,
    verse: 1,
    canonical: ["Joel.1.1"],
    mapping: "same",
    canonicalRange: { start, end: start + 9 },
    headings: [],
    content: ["KJV 1:1."],
  });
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
const bookOf = async (id: string) =>
  JSON.parse(
    new TextDecoder().decode((await builds.store.get(`${buildPrefix(id)}book.json`))?.body),
  ) as Book;
const editions = async () => (await call("GET", "/api/compilations/mine/editions")).json().editions;
/** Plays the worker's part. */
async function finish(id: string, pages = 12) {
  for (const name of ["book.pdf", "cover.pdf", "book.typ", "cover.typ"] as const)
    await builds.store.put(`${buildPrefix(id)}${name}`, `${name} of ${id}`, BUILD_FILES[name]);
  builds.queue.finish(id, { pages, spine: 0.5, renderer: "typst 0.15.1", innerMargin: 19 });
}

describe("editions (book-designer.md §4, §8)", () => {
  it("are only the ones added: none is made automatically", async () => {
    expect(await editions()).toEqual([]);
    const early = await call("POST", "/api/compilations/mine/pdf-builds", {});
    expect(early.statusCode).toBe(404);
    expect(early.json().code).toBe("unknown-edition");
    expect(await editions()).toEqual([]);
  });

  it("start at 152 × 229 mm, perfect-bound, when no format is given", async () => {
    const res = await call("POST", "/api/compilations/mine/editions", { title: "Standard" });
    expect(res.statusCode).toBe(201);
    const [first, ...rest] = await editions();
    expect(rest).toEqual([]);
    expect(first).toMatchObject({
      title: "Standard",
      width: 152,
      height: 229,
      binding: "perfect",
      caliper: 0.0399,
      color: false,
      bleed: 0,
      preset: "152x229",
    });
  });

  it("add an edition with its own trim size, binding and paper", async () => {
    const res = await call("POST", "/api/compilations/mine/editions", {
      title: "Pocket",
      width: 127,
      height: 203,
      binding: "coil",
      caliper: 0.05,
      color: true,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().edition).toMatchObject({ title: "Pocket", preset: "127x203", color: true });
    expect((await editions()).map((e: { title: string }) => e.title)).toEqual([
      "Standard",
      "Pocket",
    ]);
  });

  it("name a trim size that is no preset a custom one", async () => {
    const res = await call("POST", "/api/compilations/mine/editions", {
      title: "Odd",
      width: 130,
      height: 190,
    });
    expect(res.json().edition).toMatchObject({ width: 130, height: 190, preset: null });
  });

  it("print past the trim only when asked, and refuse a bleed that is too wide", async () => {
    const res = await call("POST", "/api/compilations/mine/editions", {
      title: "Trimmed",
      bleed: 3,
    });
    expect(res.json().edition).toMatchObject({ title: "Trimmed", bleed: 3 });
    const wide = await call("POST", "/api/compilations/mine/editions", {
      title: "Wide",
      bleed: 20,
    });
    expect(wide.statusCode).toBe(400);
    const built = await call("POST", "/api/compilations/mine/pdf-builds", {
      edition: res.json().edition.id,
    });
    expect((await bookOf(built.json().build.id)).format.bleed).toBe(3);
    await finish(built.json().build.id);
    await call("DELETE", `/api/compilations/mine/editions/${res.json().edition.id}`);
  });

  it("refuse a size no book has, a repeated title, and unknown settings", async () => {
    const tiny = await call("POST", "/api/compilations/mine/editions", {
      title: "Tiny",
      width: 10,
    });
    expect(tiny.statusCode).toBe(400);
    const same = await call("POST", "/api/compilations/mine/editions", { title: "Pocket" });
    expect(same.statusCode).toBe(409);
    expect(same.json().code).toBe("edition-title-taken");
    const extra = await call("POST", "/api/compilations/mine/editions", {
      title: "X",
      margins: 3,
    });
    expect(extra.statusCode).toBe(400);
  });

  it("build in the edition asked for, at its trim size (the first when none is named)", async () => {
    const all = await editions();
    const pocket = all.find((e: { title: string }) => e.title === "Pocket");
    const small = await call("POST", "/api/compilations/mine/pdf-builds", { edition: pocket.id });
    expect(small.statusCode).toBe(201);
    expect(small.json().build).toMatchObject({ edition: "Pocket", editionId: pocket.id });
    expect((await bookOf(small.json().build.id)).format).toMatchObject({
      width: 127,
      height: 203,
      binding: "coil",
      caliper: 0.05,
      color: true,
    });
    await finish(small.json().build.id);

    const standard = await call("POST", "/api/compilations/mine/pdf-builds", {});
    expect(standard.json().build.edition).toBe("Standard");
    expect((await bookOf(standard.json().build.id)).format).toMatchObject({
      width: 152,
      height: 229,
      binding: "perfect",
    });
    await finish(standard.json().build.id);
  });

  it("change an edition, and build from then on in its new format", async () => {
    const [first] = await editions();
    const res = await call("PATCH", `/api/compilations/mine/editions/${first.id}`, {
      title: "Paperback",
      width: 140,
      height: 216,
    });
    expect(res.json().edition).toMatchObject({ title: "Paperback", preset: "140x216" });
    const taken = await call("PATCH", `/api/compilations/mine/editions/${first.id}`, {
      title: "Pocket",
    });
    expect(taken.statusCode).toBe(409);
    const build = (await call("POST", "/api/compilations/mine/pdf-builds", {})).json().build;
    expect(build.edition).toBe("Paperback");
    expect((await bookOf(build.id)).format).toMatchObject({ width: 140, height: 216 });
    await finish(build.id);
  });

  it("reject an edition that isn't the compilation's", async () => {
    const res = await call("POST", "/api/compilations/mine/pdf-builds", {
      edition: "00000000-0000-4000-8000-000000000000",
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("unknown-edition");
  });
});

describe("all of the user's editions (book-designer.md §8)", () => {
  const own = async (cookie = owner) =>
    (await call("GET", "/api/editions", undefined, cookie)).json().editions;
  // The tests after these expect "mine" to be the only compilation.
  afterAll(async () => {
    await call("DELETE", "/api/compilations/two");
  });

  it("are listed with their compilations", async () => {
    const before = await own();
    expect(before[0]).toMatchObject({ compilation: { slug: "mine", title: "My Bible" } });
    const made = await call("POST", "/api/compilations", {
      title: "Second Book",
      abbreviation: "Two",
      base: "kjv",
    });
    expect(made.statusCode).toBe(201);
    expect(await own()).toEqual(before);

    const res = await call("POST", "/api/compilations/two/editions", { title: "Standard" });
    expect(res.statusCode).toBe(201);
    const after = await own();
    expect(after).toHaveLength(before.length + 1);
    expect(after.at(-1)).toMatchObject({
      title: "Standard",
      compilation: { slug: "two", title: "Second Book" },
    });
    const theirs = await call("GET", "/api/compilations/two/editions");
    expect(theirs.json().editions).toHaveLength(1);
  });

  it("are nobody else's, and need a session", async () => {
    expect(await own(other)).toEqual([]);
    const anonymous = await call("GET", "/api/editions", undefined, "");
    expect(anonymous.statusCode).toBe(401);
  });
});

describe("rebuilding a build (book-designer.md §8, EditionBuild)", () => {
  it("queue the build again from its own book.json, in its edition, and keep it apart", async () => {
    const original = (await call("GET", "/api/compilations/mine/pdf-builds"))
      .json()
      .builds.find((b: { edition: string }) => b.edition === "Pocket");
    // Even if the edition is changed since, the rerun is the print it was.
    const pocket = original.editionId;
    await call("PATCH", `/api/compilations/mine/editions/${pocket}`, { width: 100, height: 160 });

    const res = await call("POST", `/api/compilations/mine/pdf-builds/${original.id}/rerun`);
    expect(res.statusCode).toBe(201);
    const { build } = res.json();
    expect(build).toMatchObject({
      rerunOf: original.id,
      edition: "Pocket",
      status: "queued",
      scope: null,
    });
    expect(build.id).not.toBe(original.id);
    expect(await bookOf(build.id)).toEqual(await bookOf(original.id));
    expect((await bookOf(build.id)).format).toMatchObject({ width: 127, height: 203 });
    // The worker is told to compile the Typst sources stored with the original.
    const kept = await builds.store.get(`${buildPrefix(build.id)}book.typ`);
    expect(new TextDecoder().decode(kept?.body)).toBe(`book.typ of ${original.id}`);
    expect(builds.queue.added.at(-1)).toEqual({ buildId: build.id, stored: true });
    await finish(build.id);
  });

  it("build a failed build again with the templates as they are, when it stored no sources", async () => {
    const { build } = (await call("POST", "/api/compilations/mine/pdf-builds", {})).json();
    builds.queue.fail(build.id, "typst: error");
    const res = await call("POST", `/api/compilations/mine/pdf-builds/${build.id}/rerun`);
    expect(res.statusCode).toBe(201);
    expect(builds.queue.added.at(-1)).toEqual({ buildId: res.json().build.id });
    await finish(res.json().build.id);
  });

  it("wait for a build in progress, like a new one", async () => {
    const [done] = (await call("GET", "/api/compilations/mine/pdf-builds")).json().builds;
    const queued = await call("POST", `/api/compilations/mine/pdf-builds/${done.id}/rerun`);
    expect(queued.statusCode).toBe(201);
    const again = await call("POST", `/api/compilations/mine/pdf-builds/${done.id}/rerun`);
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("build-in-progress");
    await finish(queued.json().build.id);
  });

  it("belong to the compilation's owner", async () => {
    const [done] = (await call("GET", "/api/compilations/mine/pdf-builds")).json().builds;
    const res = await call(
      "POST",
      `/api/compilations/mine/pdf-builds/${done.id}/rerun`,
      undefined,
      other,
    );
    expect(res.statusCode).toBe(404);
    expect(
      (await call("GET", "/api/compilations/mine/editions", undefined, other)).statusCode,
    ).toBe(404);
  });
});

describe("deleting editions", () => {
  it("remove an edition's builds, files and all, down to none", async () => {
    const all = await editions();
    const pocket = all.find((e: { title: string }) => e.title === "Pocket");
    const ids = (
      await db.select({ id: pdfBuild.id }).from(pdfBuild).where(eq(pdfBuild.editionId, pocket.id))
    ).map((r) => r.id);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(await builds.store.list(buildPrefix(id))).not.toEqual([]);

    expect((await call("DELETE", `/api/compilations/mine/editions/${pocket.id}`)).statusCode).toBe(
      204,
    );
    for (const id of ids) expect(await builds.store.list(buildPrefix(id))).toEqual([]);
    expect(await db.select().from(pdfBuild).where(eq(pdfBuild.editionId, pocket.id))).toEqual([]);

    for (const e of await editions()) {
      const res = await call("DELETE", `/api/compilations/mine/editions/${e.id}`);
      expect(res.statusCode).toBe(204);
    }
    expect(await editions()).toEqual([]);
    expect(await builds.store.list("pdf-builds/")).toEqual([]);
  });

  it("go with their compilation", async () => {
    await call("POST", "/api/compilations/mine/editions", { title: "Again" });
    await finish((await call("POST", "/api/compilations/mine/pdf-builds", {})).json().build.id);
    expect((await call("DELETE", "/api/compilations/mine")).statusCode).toBe(204);
    expect(await db.select().from(edition)).toEqual([]);
    expect(await db.select().from(compilation)).toEqual([]);
    expect(await builds.store.list("pdf-builds/")).toEqual([]);
  });
});
