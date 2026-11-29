import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { checkpointPrefix, DEFAULT_LAYOUT } from "@scripturetips/book";
import {
  type Database,
  translation,
  translationBook,
  translatorNote,
  verseText,
} from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { signIn, testAccounts } from "../auth/test-support.ts";
import { prepareBook } from "../prepare/prepare.ts";
import { testBuilds } from "./test-support.ts";

let db: Database;
let drop: () => Promise<void>;
let app: NestFastifyApplication;
let owner: string;
const builds = testBuilds();
/** The edition's path under each compilation, by its slug. */
const edition: Record<string, string> = {};

/** Joel 1:1–2 in one translation, with a note on each verse. */
async function translationOf(catalogId: string, abbreviation: string, licenseKey: string) {
  const [t] = await db
    .insert(translation)
    .values({
      catalogId,
      abbreviation,
      name: `The ${abbreviation} translation`,
      language: "en",
      direction: "ltr",
      scheme: "kjv",
      licenseKey,
    })
    .returning();
  if (!t) throw new Error("no translation");
  await db
    .insert(translationBook)
    .values({ translationId: t.id, book: "Joel", usfm: "JOL", position: 0, names: {} });
  for (const verse of [1, 2]) {
    const start = 29 * 10_000_000 + 10_000 + verse * 10;
    const [row] = await db
      .insert(verseText)
      .values({
        translationId: t.id,
        book: "Joel",
        chapter: 1,
        verse,
        canonical: [`Joel.1.${verse}`],
        mapping: "same",
        canonicalRange: { start, end: start + 9 },
        headings: [],
        content: [`${abbreviation} words ${verse}.`, { type: "note", position: 0 }],
      })
      .returning();
    if (!row) throw new Error("no verse");
    await db.insert(translatorNote).values({
      verseTextId: row.id,
      position: 0,
      kind: "footnote",
      marker: "f",
      caller: "+",
      body: [`${abbreviation} note ${verse}`],
    });
  }
}

/** What a new release asks for; its name is its own unless one is given. */
const aRelease = (name: string = crypto.randomUUID()) => ({
  name,
  page: { width: 152, height: 229 },
});

beforeAll(async () => {
  let url: string;
  ({ db, url, drop } = await testDatabase());
  await translationOf("leb", "LEB", "leb");
  await translationOf("bsb", "BSB", "public-domain");
  await translationOf("engnet", "NET", "net-bible");
  await translationOf("mystery", "MYS", "not-recorded");
  const accounts = testAccounts();
  app = await createApp({ databaseUrl: url, accounts: accounts.settings, builds: builds.settings });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = await signIn(app, accounts.sent, "translator-notes@example.com");
  await call("PUT", "/api/account", { handle: "noting", name: "A Noting User" });
  for (const [slug, base] of [
    ["leb1", "leb"],
    ["bsb1", "bsb"],
    ["net1", "engnet"],
  ] as const) {
    await call("POST", "/api/compilations", { title: slug, abbreviation: slug, base });
    const added = await call("POST", "/api/editions", { compilation: slug, title: "Study" });
    if (added.statusCode !== 201) throw new Error(`no edition: ${added.body}`);
    edition[slug] = `/api/editions/${added.json().edition.id}`;
  }
});

afterAll(async () => {
  await app?.close();
  await drop();
});

const call = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  app.inject({ method, url, headers: { cookie: owner }, ...(payload ? { payload } : {}) });
const include = (slug: string, translation: string, included: boolean) =>
  call("PUT", `${edition[slug]}/translator-notes/${translation}`, { included });
/** The passage's notes as text, each with whose it's marked as. */
async function notes(slug: string): Promise<string[]> {
  const res = await call("GET", `${edition[slug]}/passages?ref=Joel%201`);
  expect(res.statusCode).toBe(200);
  return res
    .json()
    .passages[0].verses.flatMap((v: { notes: { body: string[]; from?: string }[] }) =>
      v.notes.map((n) => `${n.body.join("")}${n.from ? ` (${n.from})` : ""}`),
    );
}

describe("domain-model §2.6, §8: an edition's translator's notes", () => {
  it("are listed with what the license allows, the compilation's own first and ticked", async () => {
    const res = await call("GET", `${edition["leb1"]}/translator-notes?ref=Joel.1.1-Joel.1.2`);
    expect(
      res
        .json()
        .translations.map((t: Record<string, unknown>) => [
          t["id"],
          t["source"],
          t["allowed"],
          t["included"],
          t["count"],
        ]),
    ).toEqual([
      ["leb", true, true, true, 2],
      ["bsb", false, true, false, 2],
      ["mystery", false, false, false, 2],
      ["engnet", false, false, false, 2],
    ]);
    expect(await notes("leb1")).toEqual(["LEB note 1", "LEB note 2"]);
    // Each has its notes in one chapter; the chosen ones' chapters together.
    expect(res.json().translations.map((t: { chapters: number }) => t.chapters)).toEqual([
      1, 1, 1, 1,
    ]);
    expect(res.json().chapters).toBe(1);
  });

  it("can be left out, and another translation's added", async () => {
    expect((await include("leb1", "leb", false)).statusCode).toBe(200);
    expect(await notes("leb1")).toEqual([]);
    expect((await include("leb1", "bsb", true)).statusCode).toBe(200);
    expect(await notes("leb1")).toEqual(["BSB note 1 (BSB)", "BSB note 2 (BSB)"]);
  });

  it("are refused where the license excludes them or isn't recorded", async () => {
    for (const id of ["engnet", "mystery"]) {
      const res = await include("leb1", id, true);
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe("notes-excluded");
    }
    expect((await include("leb1", "nothing", true)).statusCode).toBe(404);
    // The base's own are left out too, whatever the compilation shows.
    expect(await notes("net1")).toEqual([]);
  });

  it("are what a release prints, crediting a translation that supplies only notes", async () => {
    expect((await include("bsb1", "bsb", false)).statusCode).toBe(200);
    expect((await include("bsb1", "leb", true)).statusCode).toBe(200);
    const release = (await call("POST", `${edition["bsb1"]}/releases`, aRelease())).json().release
      .id;
    // A preview saves the settings as a checkpoint; its full build describes the whole book.
    const previewed = await call("POST", `/api/releases/${release}/previews`, {
      settings: DEFAULT_LAYOUT,
      book: "Joel",
      boost: true,
      first: "right",
    });
    expect(previewed.statusCode).toBe(201);
    const checkpoint = previewed.json().checkpoint.id;
    const res = await call("POST", `/api/releases/${release}/checkpoints/${checkpoint}/build`);
    expect(res.statusCode).toBe(201);
    await prepareBook(db, builds.store, checkpoint);
    const file = await builds.store.get(`${checkpointPrefix(checkpoint)}book.json`);
    const book = new TextDecoder().decode(file?.body as Uint8Array);
    expect(book).toContain("LEB note 1");
    expect(book).toContain(" (LEB)");
    expect(book).not.toContain("BSB note");
    expect(book).toContain("from the Lexham English Bible");
  });
});
