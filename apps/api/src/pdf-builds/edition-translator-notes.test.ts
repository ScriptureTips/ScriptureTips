import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  buildPrefix,
  DEFAULT_LAYOUT,
  type LayoutSettings,
  previewJobId,
} from "@scripturetips/book";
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
/** The first release's path for each compilation's edition, by its slug. */
const release: Record<string, string> = {};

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

const PAGE = { width: 152, height: 229 };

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
    const added = await call("POST", "/api/editions", {
      compilation: slug,
      title: "Study",
      page: PAGE,
    });
    if (added.statusCode !== 201) throw new Error(`no edition: ${added.body}`);
    release[slug] = `/api/releases/${added.json().release.id}`;
  }
});

afterAll(async () => {
  await app?.close();
  await drop();
});

const call = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  app.inject({ method, url, headers: { cookie: owner }, ...(payload ? { payload } : {}) });
const importNotes = (slug: string, translation: string) =>
  call("POST", `${release[slug]}/content/translator-notes`, { translation });

/** The release's book description, built whole with what's left out. */
async function built(slug: string, content?: LayoutSettings["content"]): Promise<string> {
  const settings = content ? { ...DEFAULT_LAYOUT, content } : DEFAULT_LAYOUT;
  const previewed = await call("POST", `${release[slug]}/previews`, {
    settings,
    base: (await call("GET", release[slug] as string)).json().build.settings,
    book: "Joel",
    boost: true,
    first: "right",
  });
  expect(previewed.statusCode).toBe(201);
  const id = (release[slug] ?? "").split("/").at(-1) ?? "";
  builds.queues.boost.finish(
    previewJobId({ releaseId: id, book: "Joel", boost: true, first: "right" }),
    { pages: null, images: 2 },
  );
  const res = await call("POST", `${release[slug]}/build`);
  expect(res.statusCode).toBe(201);
  await prepareBook(db, builds.store, id);
  const file = await builds.store.get(`${buildPrefix(id)}book.json`);
  builds.queues.full.finish(id, {
    pages: 10,
    spine: 0,
    renderer: "typst 0.15.1",
    innerMargin: 19,
  });
  return new TextDecoder().decode(file?.body as Uint8Array);
}

describe("domain-model §2.6, book-designer.md §8: a release's translator's notes", () => {
  it("are those of the translations its text is from, where their license lets them in", async () => {
    const notes = async (slug: string) =>
      (await call("GET", `${release[slug]}/content`)).json().notes.map((n: { id: string }) => n.id);
    expect(await notes("leb1")).toEqual(["leb"]);
    expect(await notes("bsb1")).toEqual(["bsb"]);
    // The NET's license doesn't let its notes be passed on.
    expect(await notes("net1")).toEqual([]);
  });

  it("can be imported from another translation, where its license lets them in", async () => {
    const choices = (await call("GET", `${release["leb1"]}/content/imports`)).json();
    expect(
      choices.translations.map((t: { id: string; allowed: boolean }) => [t.id, t.allowed]),
    ).toEqual([
      ["bsb", true],
      ["mystery", false],
      ["engnet", false],
    ]);
    for (const id of ["engnet", "mystery"]) {
      const res = await importNotes("leb1", id);
      expect([res.statusCode, res.json().code]).toEqual([400, "notes-excluded"]);
    }
    expect((await importNotes("leb1", "nothing")).statusCode).toBe(404);
    expect((await importNotes("leb1", "bsb")).statusCode).toBe(200);
  });

  it("print as ticked, crediting a translation that supplies only notes", async () => {
    expect((await importNotes("bsb1", "leb")).statusCode).toBe(200);
    const book = await built("bsb1", { notes: { bsb: ["Joel"] } });
    expect(book).toContain("LEB note 1");
    expect(book).toContain(" (LEB)");
    expect(book).not.toContain("BSB note");
    expect(book).toContain("from the Lexham English Bible");
    // With the imported notes left out, the translation isn't credited.
    const without = await built("bsb1", { notes: { leb: ["Joel"] } });
    expect(without).not.toContain("LEB note");
    expect(without).not.toContain("from the Lexham English Bible");
  });
});
