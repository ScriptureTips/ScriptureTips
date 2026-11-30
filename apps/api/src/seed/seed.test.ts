import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  DEFAULT_LAYOUT,
  type PreviewJob,
  previewImage,
  previewJobId,
  previewPrefix,
} from "@scripturetips/book";
import {
  annotation,
  type Database,
  eq,
  seededAccount,
  sql,
  translation,
  translationBook,
  user,
  verseText,
} from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AnnotationsService } from "../annotations/annotations.service.ts";
import { CollectionsService } from "../annotations/collections.service.ts";
import { createApp } from "../app.ts";
import { createAbuseGuard } from "../auth/abuse.ts";
import { signIn, testAccounts } from "../auth/test-support.ts";
import { CompilationsService } from "../compilations/compilations.service.ts";
import { LinksService } from "../links/links.service.ts";
import { testBuilds } from "../pdf-builds/test-support.ts";
import { PERSONAS, SCENARIO_TRANSLATIONS } from "./scenario.ts";
import { type SeedServices, seed } from "./seed.ts";
import { applyTeardown, planTeardown, type TeardownSettings } from "./teardown.ts";

let db: Database;
let drop: () => Promise<void>;
let app: NestFastifyApplication;
let services: SeedServices;
let teardown: TeardownSettings;
const accounts = testAccounts();
const builds = testBuilds();

/** The chapters the scenario reads (with their book's place in the canon, and its verse count). */
const CHAPTERS: [book: string, number: number, chapter: number, verses: number][] = [
  ["Gen", 1, 1, 31],
  ["Ps", 19, 23, 6],
  ["John", 43, 1, 51],
  ["John", 43, 3, 36],
  ["John", 43, 10, 42],
  ["John", 43, 17, 26],
  ["Rom", 45, 8, 39],
  ["Rom", 45, 12, 21],
  ["1John", 62, 2, 29],
];

/** The KJV's words for the verses the scenario quotes; the rest are placeholders. */
const WORDS: Record<string, string> = {
  "Gen.1.1": "In the beginning God created the heaven and the earth.",
  "Gen.1.3": "And God said, Let there be light: and there was light.",
  "Ps.23.1": "The LORD is my shepherd; I shall not want.",
  "Ps.23.4":
    "Yea, though I walk through the valley of the shadow of death, I will fear no evil: for thou art with me; thy rod and thy staff they comfort me.",
  "John.1.1": "In the beginning was the Word, and the Word was with God, and the Word was God.",
  "John.1.14": "And the Word was made flesh, and dwelt among us, full of grace and truth.",
  "John.3.16":
    "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.",
  "Rom.8.28":
    "And we know that all things work together for good to them that love God, to them who are the called according to his purpose.",
  "Rom.12.2":
    "And be not conformed to this world: but be ye transformed by the renewing of your mind.",
};

async function loadTranslation(catalogId: string) {
  const [t] = await db
    .insert(translation)
    .values({
      catalogId,
      abbreviation: catalogId.toUpperCase(),
      name: `The ${catalogId} translation`,
      language: "en",
      direction: "ltr",
      scheme: "kjv",
      licenseKey: "public-domain",
    })
    .returning();
  if (!t) throw new Error("no translation");
  const books = [...new Set(CHAPTERS.map(([book]) => book))];
  await db.insert(translationBook).values(
    books.map((book, position) => ({
      translationId: t.id,
      book,
      usfm: book,
      position,
      names: {},
    })),
  );
  for (const [book, number, chapter, count] of CHAPTERS)
    await db.insert(verseText).values(
      Array.from({ length: count }, (_, i) => {
        const verse = i + 1;
        const osis = `${book}.${chapter}.${verse}`;
        const start = number * 10_000_000 + chapter * 10_000 + verse * 10;
        return {
          translationId: t.id,
          book,
          chapter,
          verse,
          canonical: [osis],
          mapping: "same",
          canonicalRange: { start, end: start + 9 },
          headings: [],
          content: [WORDS[osis] ?? `${catalogId} words of ${osis}.`],
        };
      }),
    );
}

/** Rows in every table, the files kept and the queues' jobs: what must be as it was after teardown. */
async function snapshot() {
  const tables = await db.execute<{ table_name: string }>(
    sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`,
  );
  const rows: Record<string, number> = {};
  for (const { table_name } of tables)
    rows[table_name] = Number(
      (await db.execute<{ n: string }>(sql.raw(`select count(*) as n from "${table_name}"`)))[0]?.n,
    );
  // The log of code requests is kept on purpose: sign-ins add to it.
  delete rows["code_request"];
  const { full, preview, boost, document } = builds.queues;
  return {
    rows,
    files: await builds.store.list(""),
    jobs: [
      ...full.jobs.keys(),
      ...preview.jobs.keys(),
      ...boost.jobs.keys(),
      ...document.jobs.keys(),
    ].sort(),
  };
}

const call = (cookie: string, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

/** What a new release asks for; its name is its own unless one is given. */
const aRelease = (name: string = crypto.randomUUID()) => ({
  name,
  page: { width: 152, height: 229 },
});

beforeAll(async () => {
  let url: string;
  ({ db, url, drop } = await testDatabase());
  for (const id of SCENARIO_TRANSLATIONS) await loadTranslation(id);
  app = await createApp({ databaseUrl: url, accounts: accounts.settings, builds: builds.settings });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  services = {
    db,
    compilations: app.get(CompilationsService),
    annotations: app.get(AnnotationsService),
    links: app.get(LinksService),
    collections: app.get(CollectionsService),
  };
  teardown = {
    db,
    store: builds.settings.store,
    queues: builds.settings.queues,
    emailHash: createAbuseGuard({
      db,
      secret: accounts.settings.emailHashSecret,
      retentionDays: 1,
    }).hash,
  };
  // Someone real: the owner's own address, with data of their own, which nothing may touch.
  const real = await signIn(app, accounts.sent, "tester@example.com");
  await call(real, "PUT", "/api/account", { handle: "tester", name: "The Tester" });
  await call(real, "POST", "/api/compilations", {
    title: "Real",
    abbreviation: "real",
    base: "eng-kjv",
  });
  await call(real, "POST", "/api/collections", { title: "Real notes" });
});

afterAll(async () => {
  await app?.close();
  await drop();
});

const seeded = ["tester+ruth@example.com", "Tester+Silas@example.com "];

describe("testing.md §2: the test data seeder and its teardown", () => {
  let before: Awaited<ReturnType<typeof snapshot>>;

  it("refuses an address that has an account, and changes nothing", async () => {
    before = await snapshot();
    await expect(seed(services, ["tester@example.com"])).rejects.toThrow(/already have an account/);
    await expect(seed(services, ["a@example.com", "A@example.com"])).rejects.toThrow(/twice/);
    expect(await snapshot()).toEqual(before);
  });

  it("makes each account as a persona, which signs in with a code and finds its data", async () => {
    const made = await seed(services, seeded);
    expect(made.map((m) => [m.email, m.persona])).toEqual([
      ["tester+ruth@example.com", "ruth"],
      ["tester+silas@example.com", "silas"],
    ]);
    expect(made[0]?.handle).toMatch(/^ruth-test-[0-9a-f]{4}$/);
    expect(await db.select().from(seededAccount)).toHaveLength(2);

    const ruth = await signIn(app, accounts.sent, "tester+ruth@example.com");
    const account = (await call(ruth, "GET", "/api/account")).json();
    expect(account).toMatchObject({ handle: made[0]?.handle, canon: "protestant", country: "NZ" });
    const { compilations } = (await call(ruth, "GET", "/api/compilations")).json();
    expect(compilations.map((c: { abbreviation: string }) => c.abbreviation)).toEqual(
      expect.arrayContaining(["RSB", "PLR"]),
    );
    const rsb = (await call(ruth, "GET", "/api/compilations/rsb")).json();
    expect(rsb.rules).toHaveLength(2);
    expect(rsb.verses.length).toBeGreaterThanOrEqual(2);
    const collections = (await call(ruth, "GET", "/api/collections")).json();
    expect(collections.collections.map((c: { title: string }) => c.title)).toEqual(
      expect.arrayContaining(PERSONAS[0]?.collections.map((c) => c.title) ?? []),
    );
    // The year of study: its themes as collections, and items dated through the past year.
    expect(collections.collections.map((c: { title: string }) => c.title)).toEqual(
      expect.arrayContaining(["Light and darkness", "Reading Genesis", "Reading John"]),
    );
    expect(collections.unsorted).toBeGreaterThan(1);
    const [owner] = await db.select().from(user).where(eq(user.email, "tester+ruth@example.com"));
    const dates = await db
      .select({ at: annotation.createdAt })
      .from(annotation)
      .where(eq(annotation.ownerId, owner?.id ?? ""));
    const days = dates.map((d) => (Date.now() - d.at.getTime()) / 86_400_000);
    expect(Math.max(...days)).toBeGreaterThan(300);
    expect(Math.min(...days)).toBeLessThan(60);
    // The words are pinned where the reader would find them.
    const notes = (await call(ruth, "GET", "/api/annotations?ref=Gen.1.3")).json();
    expect(JSON.stringify(notes)).toContain('"offset":14');
  });

  it("tears down nothing on a dry run, and leaves a real account at an address given alone", async () => {
    const after = await snapshot();
    const plan = await planTeardown(db, [
      ...seeded,
      "tester@example.com",
      "tester+nobody@example.com",
    ]);
    expect(plan.accounts.map((a) => a.email)).toEqual([
      "tester+ruth@example.com",
      "tester+silas@example.com",
    ]);
    expect(plan.skipped).toEqual([
      { email: "tester@example.com", reason: "not made by the seeder: left alone" },
      { email: "tester+nobody@example.com", reason: "no account" },
    ]);
    expect(await snapshot()).toEqual(after);
  });

  it("removes everything of theirs, with what they added by hand: previews, files, jobs, publications, documents", async () => {
    const ruth = await signIn(app, accounts.sent, "tester+ruth@example.com");
    const edition = (
      await call(ruth, "POST", "/api/editions", { compilation: "rsb", title: "Family" })
    ).json().edition.id;
    const release = (
      await call(ruth, "POST", `/api/editions/${edition}/releases`, aRelease())
    ).json().release.id;
    const asked = await call(ruth, "POST", `/api/releases/${release}/previews`, {
      settings: DEFAULT_LAYOUT,
      book: "Gen",
      boost: true,
      first: "right",
    });
    expect(asked.statusCode).toBe(201);
    const job: PreviewJob = {
      checkpointId: asked.json().checkpoint.id,
      book: "Gen",
      boost: true,
      first: "right",
    };
    await builds.store.put(`${previewPrefix(job)}${previewImage(1)}`, "png", "image/png");
    builds.queues.boost.finish(previewJobId(job), { pages: null, images: 1 });
    const published = await call(ruth, "POST", "/api/compilations/plr/publication", {
      consent: 1,
      visibility: "unlisted",
    });
    expect(published.json().publication).toMatchObject({ status: "active" });
    const maps = (await call(ruth, "POST", "/api/document-collections", { title: "Maps" })).json();
    const uploaded = await app.inject({
      method: "POST",
      url: `/api/documents?in=${maps.id}&name=map.pdf`,
      headers: { cookie: ruth, "content-type": "application/octet-stream" },
      payload: Buffer.from("%PDF-1.7\nA map"),
    });
    expect(uploaded.statusCode).toBe(201);
    expect(await builds.store.list("")).not.toEqual([]);

    const plan = await planTeardown(db, seeded);
    expect(plan.accounts[0]?.counts).toMatchObject({
      compilations: 2,
      editions: 1,
      checkpoints: 1,
      previews: 1,
      publications: 1,
      documents: 1,
      "document collections": 1,
      sessions: 2,
    });
    await applyTeardown(teardown, plan);

    expect(await snapshot()).toEqual(before);
    const [real] = await db.select().from(user).where(eq(user.email, "tester@example.com"));
    expect(real?.handle).toBe("tester");
    // Run again, it finds nothing.
    expect((await planTeardown(db, seeded)).accounts).toEqual([]);
  });

  it("stops, changing nothing, while the PDF worker runs one of their jobs", async () => {
    await seed(services, ["busy@example.com"]);
    const busy = await signIn(app, accounts.sent, "busy@example.com");
    const edition = (
      await call(busy, "POST", "/api/editions", { compilation: "rsb", title: "Busy" })
    ).json().edition.id;
    const release = (
      await call(busy, "POST", `/api/editions/${edition}/releases`, aRelease())
    ).json().release.id;
    const checkpoint = (
      await call(busy, "POST", `/api/releases/${release}/previews`, {
        settings: DEFAULT_LAYOUT,
        book: "Gen",
        boost: true,
        first: "right",
      })
    ).json().checkpoint.id;
    const id = previewJobId({ checkpointId: checkpoint, book: "Gen", boost: true, first: "right" });
    builds.queues.boost.start(id);
    const plan = await planTeardown(db, ["busy@example.com"]);
    await expect(applyTeardown(teardown, plan)).rejects.toThrow(/running 1 of their jobs/);
    expect(await planTeardown(db, ["busy@example.com"])).toEqual(plan);
    builds.queues.boost.fail(id, "stopped");
    await applyTeardown(teardown, plan);
    expect((await planTeardown(db, ["busy@example.com"])).accounts).toEqual([]);
    expect(await snapshot()).toEqual(before);
  });
});
