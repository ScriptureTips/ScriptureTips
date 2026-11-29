import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { DEFAULT_LAYOUT } from "@scripturetips/book";
import {
  compilation,
  type Database,
  edition,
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

/** Joel 1:1–2 and 2:1, Matthew 1:1 and Tobit 1:1, in one translation. */
/** What a new release asks for; its name is its own unless one is given. */
const aRelease = (name: string = crypto.randomUUID()) => ({
  name,
  page: { width: 152, height: 229 },
});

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
const create = (compilationSlug: string, title: string, cookie = owner) =>
  call("POST", "/api/editions", { compilation: compilationSlug, title }, cookie);

describe("wordsOf: a verse's words, wherever its text is nested", () => {
  it("counts the text runs, not the markup", () => {
    expect(wordsOf(["The word of the ", { type: "char", content: ["Lord"] }, "."])).toBe(5);
    expect(wordsOf([{ type: "block", marker: "q1" }, "Hear  this", { type: "note" }])).toBe(2);
    expect(wordsOf([])).toBe(0);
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
        method === "POST" ? { compilation: "x1", title: "A" } : undefined,
        noHandle,
      );
      expect([res.statusCode, res.json().code]).toEqual([403, "handle-required"]);
      expect(
        (
          await call(
            method,
            url,
            method === "POST" ? { compilation: "x1", title: "A" } : undefined,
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

  it("are none until one is made from a compilation and named", async () => {
    expect(await editions()).toEqual([]);
    const res = await create("mine", "Family Bible");
    expect(res.statusCode).toBe(201);
    id = res.json().edition.id;
    expect(res.json().edition).toEqual({
      id,
      title: "Family Bible",
      description: null,
      compilation: { slug: "mine", title: "My Bible" },
      releases: 0,
      createdAt: expect.any(String),
    });
  });

  it("may share a name, and are listed oldest first", async () => {
    expect((await create("two", "Family Bible")).statusCode).toBe(201);
    expect(
      (await editions()).map((e: { compilation: { slug: string } }) => e.compilation.slug),
    ).toEqual(["mine", "two"]);
  });

  it("refuse an empty name and a compilation that isn't the user's", async () => {
    expect((await create("mine", "  ")).statusCode).toBe(400);
    const res = await create("mine", "Theirs", other);
    expect([res.statusCode, res.json().code]).toEqual([404, "unknown-compilation"]);
  });

  it("can be renamed", async () => {
    const res = await call("PATCH", `/api/editions/${id}`, { title: "Pew Bible" });
    expect([res.statusCode, res.json().edition.title]).toEqual([200, "Pew Bible"]);
    expect((await call("GET", `/api/editions/${id}`)).json().edition.title).toBe("Pew Bible");
  });

  it("keep their owner's description, of at most 500 characters", async () => {
    const change = (description?: string) =>
      call("PATCH", `/api/editions/${id}`, { title: "Pew Bible", description });
    const described = async () =>
      (await call("GET", `/api/editions/${id}`)).json().edition.description;
    expect((await change("  For the pews.\r\nLarge type.  ")).statusCode).toBe(200);
    expect(await described()).toBe("For the pews.\nLarge type.");
    expect((await change("a".repeat(501))).statusCode).toBe(400);
    // A rename alone keeps it; an empty one removes it.
    await change();
    expect(await described()).toBe("For the pews.\nLarge type.");
    expect((await change("a".repeat(500))).statusCode).toBe(200);
    await change("  ");
    expect(await described()).toBeNull();
  });

  it("are their owner's alone", async () => {
    for (const [method, payload] of [
      ["GET", undefined],
      ["PATCH", { title: "Mine now" }],
      ["DELETE", undefined],
    ] as const) {
      const res = await call(method, `/api/editions/${id}`, payload, other);
      expect([res.statusCode, res.json().code]).toEqual([404, "unknown-edition"]);
    }
    expect(await editions(other)).toEqual([]);
  });

  it("count their releases, which the editor opens at once there's one", async () => {
    expect((await call("POST", `/api/editions/${id}/releases`, aRelease())).statusCode).toBe(201);
    expect((await call("GET", `/api/editions/${id}`)).json().edition.releases).toBe(1);
  });
});

describe("deleting editions (book-designer.md §8)", () => {
  /** A release of the edition, previewed and built, with its files in the store. */
  const built = async (editionId: string) => {
    const release = (await call("POST", `/api/editions/${editionId}/releases`, aRelease())).json()
      .release.id;
    const previewed = await call("POST", `/api/releases/${release}/previews`, {
      settings: DEFAULT_LAYOUT,
      book: "Joel",
      boost: true,
      first: "right",
    });
    expect(previewed.statusCode).toBe(201);
    const { checkpoint, preview } = previewed.json();
    const job = `${checkpoint.id}.Joel.boost.right`;
    builds.queues.boost.finish(job, { pages: null, images: 2 });
    await call(
      "GET",
      `/api/releases/${release}/checkpoints/${checkpoint.id}/previews/Joel/boost/right`,
    );
    expect(preview.status).toBe("queued");
    expect(
      (await call("POST", `/api/releases/${release}/checkpoints/${checkpoint.id}/build`))
        .statusCode,
    ).toBe(201);
    builds.queues.full.finish(checkpoint.id, {
      pages: 10,
      spine: 2,
      renderer: "typst",
      innerMargin: 19,
    });
    await call("GET", `/api/releases/${release}`);
    return release;
  };

  it("waits while one of its builds is being made", async () => {
    const e = (await create("mine", "Busy")).json().edition.id;
    const release = (await call("POST", `/api/editions/${e}/releases`, aRelease())).json().release
      .id;
    const { checkpoint } = (
      await call("POST", `/api/releases/${release}/previews`, {
        settings: DEFAULT_LAYOUT,
        book: "Joel",
        boost: false,
        first: "right",
      })
    ).json();
    const res = await call("DELETE", `/api/editions/${e}`);
    expect([res.statusCode, res.json().code]).toEqual([409, "build-in-progress"]);
    builds.queues.preview.fail(`${checkpoint.id}.Joel.full.right`, "stopped");
    expect((await call("DELETE", `/api/editions/${e}`)).statusCode).toBe(204);
  });

  it("removes every release, published or not, and their files", async () => {
    const e = (await create("mine", "Doomed")).json().edition.id;
    await built(e);
    expect(await builds.store.list("pdf-builds/")).not.toEqual([]);
    expect((await call("DELETE", `/api/editions/${e}`)).statusCode).toBe(204);
    expect((await call("GET", `/api/editions/${e}`)).statusCode).toBe(404);
    expect(await builds.store.list("pdf-builds/")).toEqual([]);
  });

  it("go with their compilation, files and all", async () => {
    const e = (await create("two", "Gone")).json().edition.id;
    await built(e);
    expect((await call("DELETE", "/api/compilations/two")).statusCode).toBe(204);
    expect((await db.select().from(edition)).map((r) => r.title)).not.toContain("Gone");
    expect((await db.select().from(compilation)).map((r) => r.slug)).toEqual(["mine"]);
    expect(await builds.store.list("pdf-builds/")).toEqual([]);
    expect((await db.select().from(editionRelease)).every((r) => r.editionId !== e)).toBe(true);
  });
});
