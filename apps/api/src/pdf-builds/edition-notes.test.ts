import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  type Database,
  editionCollection,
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
let base: string;
let first: string;
let second: string;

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
  await db.insert(verseText).values(
    [
      [1, 1],
      [1, 2],
      [2, 1],
    ].map(([chapter = 0, verse = 0]) => {
      const start = 29 * 10_000_000 + chapter * 10_000 + verse * 10;
      return {
        translationId: t.id,
        book: "Joel",
        chapter,
        verse,
        canonical: [`Joel.${chapter}.${verse}`],
        mapping: "same" as const,
        canonicalRange: { start, end: start + 9 },
        headings: [],
        content: [`KJV ${chapter}:${verse}.`],
      };
    }),
  );
  const accounts = testAccounts();
  app = await createApp({
    databaseUrl: url,
    accounts: accounts.settings,
    builds: testBuilds().settings,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = await signIn(app, accounts.sent, "notes@example.com");
  await call("PUT", "/api/account", { handle: "noter", name: "A Noter" });
  other = await signIn(app, accounts.sent, "other@example.com");
  await call("PUT", "/api/account", { handle: "other3", name: "Someone Else" }, other);
  await call("POST", "/api/compilations", { title: "My Bible", abbreviation: "Mine", base: "kjv" });
  const added = await call("POST", "/api/editions", { compilation: "mine", title: "Study" });
  if (added.statusCode !== 201) throw new Error(`no edition: ${added.body}`);
  base = `/api/editions/${added.json().edition.id}`;
  first = (await call("POST", "/api/collections", { title: "Alpha" })).json().id;
  second = (await call("POST", "/api/collections", { title: "Beta" })).json().id;
});

afterAll(async () => {
  await app?.close();
  await drop();
});

const call = (
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  payload?: object,
  cookie = owner,
) =>
  app.inject({ method, url, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const annotate = (source: string, body: string, collections: string[]) =>
  call("POST", "/api/annotations", { source, body, collections });
const link = (source: string, target: string, note: string, collections: string[]) =>
  call("POST", "/api/links", {
    source,
    target: { reference: target, translation: "kjv" },
    note,
    collections,
  });
const notes = async (ref: string) => (await call("GET", `${base}/notes?ref=${ref}`)).json().notes;
const include = (collection: string, included: boolean, cookie = owner) =>
  call("PUT", `${base}/collections/${collection}`, { included }, cookie);
/** The collections the edition prints, by title. */
const included = async (cookie = owner) =>
  (await call("GET", `${base}/collections`, undefined, cookie))
    .json()
    .collections.filter((c: { included: boolean }) => c.included)
    .map((c: { title: string }) => c.title);

describe("an edition's collections (domain-model §8, book-designer.md §8, Annotations)", () => {
  it("are none at first, so it has no notes", async () => {
    expect((await annotate("Joel.1.2", "In Alpha", [first])).statusCode).toBe(201);
    expect((await annotate("Joel.1.1", "In both", [first, second])).statusCode).toBe(201);
    expect((await annotate("Joel.1.1", "In none", [])).statusCode).toBe(201);
    // From another chapter to this one, and from this one onward.
    expect((await link("Joel.2.1", "Joel.1.2", "Comes here", [second])).statusCode).toBe(201);
    expect((await link("Joel.1.1", "Joel.2.1", "Goes on", [first])).statusCode).toBe(201);

    // Each is in Joel 1 and Joel 2: a link counts where it goes as well as where it's from.
    expect((await call("GET", `${base}/collections`)).json()).toEqual({
      collections: [
        {
          id: first,
          title: "Alpha",
          links: 1,
          annotations: 2,
          words: 6,
          chapters: 2,
          included: false,
        },
        {
          id: second,
          title: "Beta",
          links: 1,
          annotations: 1,
          words: 4,
          chapters: 2,
          included: false,
        },
      ],
      chapters: 0,
    });
    expect(await notes("Joel.1.1-Joel.1.2")).toEqual([]);
  });

  it("list the chosen collections' links and annotations on a passage, in verse order", async () => {
    expect((await include(first, true)).statusCode).toBe(200);
    expect(await included()).toEqual(["Alpha"]);
    expect(
      (await notes("Joel.1.1-Joel.1.2")).map((n: { text: string; end: string }) => [n.text, n.end]),
    ).toEqual([
      ["In both", "source"],
      ["Goes on", "source"],
      ["In Alpha", "source"],
    ]);

    expect((await include(second, true)).statusCode).toBe(200);
    expect(await included()).toEqual(["Alpha", "Beta"]);
    // The chosen ones' chapters, each counted once.
    expect((await call("GET", `${base}/collections`)).json().chapters).toBe(2);
    const all = await notes("Joel.1.1-Joel.1.2");
    // One in two collections is listed once; a link is found by where it goes too.
    expect(all.map((n: { text: string }) => n.text)).toEqual([
      "In both",
      "Goes on",
      "In Alpha",
      "Comes here",
    ]);
    expect(all.at(-1)).toMatchObject({
      kind: "link",
      end: "target",
      passage: { osis: "Joel.2.1" },
      target: { osis: "Joel.1.2" },
    });
  });

  it("drop one that is no longer chosen, or is deleted", async () => {
    expect((await include(first, false)).statusCode).toBe(200);
    expect(await included()).toEqual(["Beta"]);
    expect((await call("DELETE", `/api/collections/${second}`)).statusCode).toBe(204);
    expect(await included()).toEqual([]);
    expect(await db.select().from(editionCollection)).toEqual([]);
  });

  it("are only the owner's, on only the owner's editions", async () => {
    const theirs = (await call("POST", "/api/collections", { title: "Theirs" }, other)).json().id;
    const res = await include(theirs, true);
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("unknown-collection");
    expect((await include(first, true, other)).statusCode).toBe(404);
    expect((await call("GET", `${base}/notes?ref=Joel.1.1`, undefined, other)).statusCode).toBe(
      404,
    );
    expect((await call("GET", `${base}/collections`, undefined, "")).statusCode).toBe(401);
  });
});
