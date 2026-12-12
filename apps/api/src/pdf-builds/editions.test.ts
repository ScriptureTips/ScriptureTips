import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { DEFAULT_LAYOUT } from "@scripturetips/book";
import {
  compilation,
  type Database,
  editionRelease,
  translation,
  translationBook,
  verseText,
} from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { signIn, testAccounts } from "../auth/test-support.ts";
import { wordsOf } from "./compilation-sizes.service.ts";
import { testBuilds } from "./test-support.ts";

let db: Database;
let drop: () => Promise<void>;
let app: NestFastifyApplication;
let owner: string;
let other: string;
let noHandle: string;
const builds = testBuilds(20);

/** The paper size editions are made with here. */
const PAGE = { width: 152, height: 229 };

/** Joel 1:1–2 and 2:1, Matthew 1:1 and Tobit 1:1, in one translation. */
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
  const books = [
    ["Joel", "JOL", 29],
    ["Matt", "MAT", 40],
    ["Tob", "TOB", 67],
  ] as const;
  await db.insert(translationBook).values(
    books.map(([book, usfm], position) => ({
      translationId: t.id,
      book,
      usfm,
      position,
      names: {},
    })),
  );
  const verse = (book: string, n: number, chapter: number, v: number, content: unknown[]) => {
    const start = n * 10_000_000 + chapter * 10_000 + v * 10;
    return {
      translationId: t.id,
      book,
      chapter,
      verse: v,
      canonical: [`${book}.${chapter}.${v}`],
      mapping: "same" as const,
      canonicalRange: { start, end: start + 9 },
      headings: [],
      content,
    };
  };
  await db
    .insert(verseText)
    .values([
      verse("Joel", 29, 1, 1, ["The word of the ", { type: "char", content: ["Lord"] }, "."]),
      verse("Joel", 29, 1, 2, ["Hear this."]),
      verse("Joel", 29, 2, 1, ["Blow the trumpet."]),
      verse("Matt", 40, 1, 1, ["The book of the generation."]),
      verse("Tob", 67, 1, 1, ["The book of the words of Tobit."]),
    ]);
  const accounts = testAccounts();
  app = await createApp({ databaseUrl: url, accounts: accounts.settings, builds: builds.settings });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = await signIn(app, accounts.sent, "ed@example.com");
  await call("PUT", "/api/account", { handle: "bookmaker", name: "Edwin Author" });
  for (const [title, abbreviation] of [
    ["My Bible", "Mine"],
    ["Second", "Two"],
  ])
    await call("POST", "/api/compilations", { title, abbreviation, base: "kjv" });
  other = await signIn(app, accounts.sent, "other@example.com");
  await call("PUT", "/api/account", { handle: "other2", name: "Someone Else" }, other);
  noHandle = await signIn(app, accounts.sent, "nohandle@example.com");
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
const editions = async (cookie = owner) =>
  (await call("GET", "/api/editions", undefined, cookie)).json().editions;
/** Makes an edition of the compilation, with its first release. */
const create = (compilationSlug: string, title: string, cookie = owner, page: object = PAGE) =>
  call("POST", "/api/editions", { compilation: compilationSlug, title, page }, cookie);

describe("wordsOf: a verse's words, wherever its text is nested", () => {
  it("counts the text runs, not the markup", () => {
    expect(wordsOf(["The word of the ", { type: "char", content: ["Lord"] }, "."])).toBe(5);
    expect(wordsOf([{ type: "block", marker: "q1" }, "Hear  this", { type: "note" }])).toBe(2);
    expect(wordsOf([])).toBe(0);
  });

  it("counts a reference as one word, across the runs it's split into", () => {
    expect(wordsOf(["See ", { type: "char", content: ["John"] }, " 3:16 again."])).toBe(3);
    // As a translator's note cites one: marked, and outside the canon or in Roman numerals.
    expect(
      wordsOf([
        {
          type: "char",
          marker: "ft",
          content: [
            "Quoted in ",
            { type: "char", marker: "ref", content: ["1 Enoch 1:9"] },
            "; compare Ezra iv. 7.",
          ],
        },
      ]),
    ).toBe(5);
  });
});

describe("Bible printing needs a handle (book-designer.md §8)", () => {
  it("refuses a user without one on every route, and asks for a session", async () => {
    for (const [method, url] of [
      ["GET", "/api/editions"],
      ["GET", "/api/editions/compilations"],
      ["POST", "/api/editions"],
    ] as const) {
      const res = await call(
        method,
        url,
        method === "POST" ? { compilation: "x1", title: "A", page: PAGE } : undefined,
        noHandle,
      );
      expect([res.statusCode, res.json().code]).toEqual([403, "handle-required"]);
      expect(
        (
          await call(
            method,
            url,
            method === "POST" ? { compilation: "x1", title: "A", page: PAGE } : undefined,
            "",
          )
        ).statusCode,
      ).toBe(401);
    }
  });
});

describe("Choose compilation (book-designer.md §8)", () => {
  it("lists the user's compilations with their sizes by section of their canon", async () => {
    const res = await call("GET", "/api/editions/compilations");
    expect(res.statusCode).toBe(200);
    const [mine, second] = res.json().compilations;
    expect(mine).toEqual({
      slug: "mine",
      title: "My Bible",
      base: { id: "kjv", abbreviation: "KJV", name: "King James" },
      sections: {
        ot: { books: 1, chapters: 2, words: 10 },
        nt: { books: 1, chapters: 1, words: 5 },
        additional: { books: 1, chapters: 1, words: 7 },
      },
    });
    expect(second.slug).toBe("two");
    // In the Catholic canon, Tobit is in the Old Testament.
    expect((await call("PUT", "/api/account", { canon: "catholic" })).statusCode).toBe(200);
    const catholic = (await call("GET", "/api/editions/compilations")).json().compilations[0];
    expect(catholic.sections.ot).toEqual({ books: 2, chapters: 3, words: 17 });
    expect(catholic.sections.additional).toBeNull();
    await call("PUT", "/api/account", { canon: null });
  });

  it("is nobody else's", async () => {
    expect((await call("GET", "/api/editions/compilations", undefined, other)).json()).toEqual({
      compilations: [],
    });
  });
});

describe("editions (book-designer.md §8)", () => {
  let id: string;

  it("are none until one is made from a compilation, named, with its first release", async () => {
    expect(await editions()).toEqual([]);
    const res = await create("mine", "Family Bible");
    expect(res.statusCode).toBe(201);
    id = res.json().edition.id;
    expect(res.json().edition).toEqual({
      id,
      title: "Family Bible",
      compilation: { slug: "mine", title: "My Bible" },
      releases: 1,
      createdAt: expect.any(String),
    });
    expect(res.json().release).toMatchObject({
      edition: { id, title: "Family Bible", slug: "mine" },
      label: null,
      page: PAGE,
      version: null,
    });
  });

  it("may share a name, and are listed oldest first", async () => {
    expect((await create("two", "Family Bible")).statusCode).toBe(201);
    expect(
      (await editions()).map((e: { compilation: { slug: string } }) => e.compilation.slug),
    ).toEqual(["mine", "two"]);
  });

  it("refuse an empty name, a paper size out of range and a compilation that isn't the user's", async () => {
    const before = (await editions()).length;
    expect((await create("mine", "  ")).statusCode).toBe(400);
    const tiny = await create("mine", "Tiny", owner, { width: 10, height: 210 });
    expect([tiny.statusCode, tiny.json().code]).toEqual([400, "width-out-of-range"]);
    const res = await create("mine", "Theirs", other);
    expect([res.statusCode, res.json().code]).toEqual([404, "unknown-compilation"]);
    expect((await editions()).length).toBe(before);
  });

  it("are their owner's alone", async () => {
    for (const url of [`/api/editions/${id}`, `/api/editions/${id}/releases`]) {
      const res = await call("GET", url, undefined, other);
      expect([res.statusCode, res.json().code]).toEqual([404, "unknown-edition"]);
    }
    expect(await editions(other)).toEqual([]);
  });
});

describe("an edition's releases are deleted one by one (book-designer.md §8)", () => {
  /** A release of a new edition, previewed and built, with its files in the store. */
  const built = async (compilationSlug: string, title: string) => {
    const made = (await create(compilationSlug, title)).json();
    const release = made.release.id;
    const previewed = await call("POST", `/api/releases/${release}/previews`, {
      settings: DEFAULT_LAYOUT,
      base: (await call("GET", `/api/releases/${release}`)).json().build.settings,
      book: "Joel",
      boost: true,
      first: "right",
    });
    expect(previewed.statusCode).toBe(201);
    const { preview } = previewed.json();
    builds.queues.boost.finish(`${release}.Joel.boost.right`, { pages: null, images: 2 });
    await call("GET", `/api/releases/${release}/previews/Joel/boost/right`);
    expect(preview.status).toBe("queued");
    expect((await call("POST", `/api/releases/${release}/build`)).statusCode).toBe(201);
    builds.queues.full.finish(release, {
      pages: 10,
      spine: 2,
      renderer: "typst",
      innerMargin: 19,
    });
    await call("GET", `/api/releases/${release}`);
    return { edition: made.edition.id as string, release: release as string };
  };

  it("wait while one of their builds is being made", async () => {
    const made = (await create("mine", "Busy")).json();
    const release = made.release.id;
    await call("POST", `/api/releases/${release}/previews`, {
      settings: DEFAULT_LAYOUT,
      base: (await call("GET", `/api/releases/${release}`)).json().build.settings,
      book: "Joel",
      boost: false,
      first: "right",
    });
    const res = await call("DELETE", `/api/releases/${release}`);
    expect([res.statusCode, res.json().code]).toEqual([409, "build-in-progress"]);
    builds.queues.preview.fail(`${release}.Joel.full.right`, "stopped");
    expect((await call("DELETE", `/api/releases/${release}`)).statusCode).toBe(204);
    expect((await call("GET", `/api/editions/${made.edition.id}`)).statusCode).toBe(404);
  });

  it("with their files; the edition goes with its last", async () => {
    // Other tests' files, which stay.
    const others = await builds.store.list("pdf-builds/");
    const { edition: e, release } = await built("mine", "Doomed");
    const copy = (await call("POST", `/api/releases/${release}/copy`, { name: "Smaller" })).json()
      .release.id;
    expect(await builds.store.list("pdf-builds/")).not.toEqual(others);
    expect((await call("DELETE", `/api/releases/${release}`)).statusCode).toBe(204);
    expect(await builds.store.list("pdf-builds/")).toEqual(others);
    expect((await call("GET", `/api/editions/${e}`)).json().edition.releases).toBe(1);
    expect((await call("DELETE", `/api/releases/${copy}`)).statusCode).toBe(204);
    expect((await call("GET", `/api/editions/${e}`)).statusCode).toBe(404);
  });

  it("but stay, with their files, when their compilation is deleted", async () => {
    const { edition: e, release } = await built("two", "Kept");
    const files = await builds.store.list("pdf-builds/");
    expect(files).not.toEqual([]);
    expect((await call("DELETE", "/api/compilations/two")).statusCode).toBe(204);
    expect((await db.select().from(compilation)).map((r) => r.slug)).toEqual(["mine"]);
    expect((await call("GET", `/api/editions/${e}`)).json().edition).toMatchObject({
      title: "Kept",
      compilation: null,
      releases: 1,
    });
    expect((await call("GET", `/api/releases/${release}`)).json().release.edition.slug).toBeNull();
    expect(await builds.store.list("pdf-builds/")).toEqual(files);
    // A copy is of the release, so it needs no compilation.
    const copy = await call("POST", `/api/releases/${release}/copy`, { name: "Again" });
    expect(copy.statusCode).toBe(201);
    expect((await db.select().from(editionRelease)).some((r) => r.editionId === e)).toBe(true);
    for (const r of [copy.json().release.id, release]) await call("DELETE", `/api/releases/${r}`);
  });
});
