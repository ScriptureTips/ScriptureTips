import {
  checkpointPrefix,
  describeCompilation,
  layoutSettings,
  type SourceVerse,
} from "@scripturetips/book";
import {
  compilation,
  type Database,
  edition,
  editionRelease,
  editionReleaseChapter,
  eq,
  pdfJob,
  releaseCheckpoint,
  sql,
  translation,
  user,
} from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { type FileStore, memoryStore } from "@scripturetips/storage";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { pgJobQueue } from "../workers/jobs.ts";
import { PREPARE_LEASE_SECONDS, prepareNext } from "./prepare.ts";

/** Full builds prepared on the server, one Bible book at a time (book-designer.md §9). */

let db: Database;
let drop: () => Promise<void>;
let releaseId: string;
const store = memoryStore();
const quiet = () => {};

const verse = (chapter: number, n: number, text: string): SourceVerse => ({
  chapter,
  verse: n,
  to: null,
  published: null,
  headings: [],
  content: [text],
  notes: [],
  source: "kjv",
});
const CHAPTERS = [
  { book: "Ruth", chapter: 1, verses: [verse(1, 1, "In the days"), verse(1, 2, "A man went")] },
  { book: "Ruth", chapter: 2, verses: [verse(2, 1, "Boaz")] },
  { book: "Jonah", chapter: 1, verses: [verse(1, 1, "Now the word")] },
];
const ATTRIBUTIONS = [
  { source: "kjv", abbreviation: "KJV", designation: "KJV", statement: "The King James Version." },
];

beforeAll(async () => {
  ({ db, drop } = await testDatabase());
  const [t] = await db
    .insert(translation)
    .values({
      catalogId: "kjv",
      abbreviation: "KJV",
      name: "KJV",
      language: "en",
      direction: "ltr",
      scheme: "kjv",
      licenseKey: "public-domain",
    })
    .returning();
  const [u] = await db.insert(user).values({ email: "p@example.com" }).returning();
  if (!t || !u) throw new Error("no fixture");
  const [c] = await db
    .insert(compilation)
    .values({
      ownerId: u.id,
      slug: "c",
      title: "C",
      abbreviation: "C",
      baseTranslationId: t.id,
      scheme: "kjv",
    })
    .returning();
  if (!c) throw new Error("no compilation");
  const [e] = await db
    .insert(edition)
    .values({ compilationId: c.id, ownerId: u.id, title: "E" })
    .returning();
  if (!e) throw new Error("no edition");
  const [r] = await db
    .insert(editionRelease)
    .values({
      editionId: e.id,
      content: {
        title: "My Bible",
        abbreviation: "MB",
        attributions: ATTRIBUTIONS,
        sources: [{ catalogId: "kjv", abbreviation: "KJV" }],
        collections: [],
        contents: [
          { osis: "Ruth", chapters: 2 },
          { osis: "Jonah", chapters: 1 },
        ],
      },
    })
    .returning();
  if (!r) throw new Error("no release");
  releaseId = r.id;
  await db
    .insert(editionReleaseChapter)
    .values(CHAPTERS.map((ch, position) => ({ releaseId, position, ...ch })));
});

afterAll(async () => {
  await drop?.();
});

beforeEach(async () => {
  await db.delete(pdfJob);
});

/** A checkpoint with a full build asked for, as the API queues it. */
async function asked(width = 140): Promise<string> {
  const [cp] = await db
    .insert(releaseCheckpoint)
    .values({ releaseId, settings: { width }, key: crypto.randomUUID() })
    .returning();
  if (!cp) throw new Error("no checkpoint");
  await pgJobQueue(db).add(cp.id, { checkpointId: cp.id });
  return cp.id;
}

const stateOf = async (id: string) =>
  (await db.select({ state: pdfJob.state }).from(pdfJob).where(eq(pdfJob.id, id)))[0]?.state;

describe("preparing a full build (book-designer.md §9)", () => {
  it("is queued, and only then described: book by book, exactly as a whole, then waits for a worker", async () => {
    const id = await asked();
    expect(await stateOf(id)).toBe("preparing");
    expect(await pgJobQueue(db).state(id)).toEqual({ state: "waiting" });
    expect(await store.get(`${checkpointPrefix(id)}book.json`)).toBeNull();

    expect(await prepareNext(db, store, quiet)).toBe("prepared");
    expect(await stateOf(id)).toBe("waiting");
    const file = await store.get(`${checkpointPrefix(id)}book.json`);
    const whole = describeCompilation({
      ...layoutSettings({ width: 140 } as never),
      parts: "whole",
      title: "My Bible",
      subtitle: "MB",
      attributions: ATTRIBUTIONS,
      books: [
        {
          osis: "Ruth",
          chapters: CHAPTERS.filter((c) => c.book === "Ruth").map(({ chapter, verses }) => ({
            chapter,
            verses,
          })),
        },
        { osis: "Jonah", chapters: [{ chapter: 1, verses: CHAPTERS[2]!.verses }] },
      ],
    });
    expect(new TextDecoder().decode(file?.body)).toBe(JSON.stringify(whole));
    expect(await prepareNext(db, store, quiet)).toBe("idle");
  });

  it("describes only the books the checkpoint prints (book-designer.md §8, Content)", async () => {
    const [cp] = await db
      .insert(releaseCheckpoint)
      .values({
        releaseId,
        settings: { width: 144, content: { books: ["Jonah"] } },
        key: crypto.randomUUID(),
      })
      .returning();
    if (!cp) throw new Error("no checkpoint");
    await pgJobQueue(db).add(cp.id, { checkpointId: cp.id });
    expect(await prepareNext(db, store, quiet)).toBe("prepared");
    const text = new TextDecoder().decode(
      (await store.get(`${checkpointPrefix(cp.id)}book.json`))?.body,
    );
    expect(text).toContain("In the days");
    expect(text).not.toContain("Now the word");
  });

  it("describes the books in the order the checkpoint sorts them (book-designer.md §8, Content)", async () => {
    const [cp] = await db
      .insert(releaseCheckpoint)
      .values({
        releaseId,
        settings: { width: 146, content: { order: ["Jonah", "Ruth"] } },
        key: crypto.randomUUID(),
      })
      .returning();
    if (!cp) throw new Error("no checkpoint");
    await pgJobQueue(db).add(cp.id, { checkpointId: cp.id });
    expect(await prepareNext(db, store, quiet)).toBe("prepared");
    const text = new TextDecoder().decode(
      (await store.get(`${checkpointPrefix(cp.id)}book.json`))?.body,
    );
    expect(text.indexOf("Now the word")).toBeGreaterThan(-1);
    expect(text.indexOf("Now the word")).toBeLessThan(text.indexOf("In the days"));
  });

  it("fails a job it can't prepare, with the reason, and doesn't try it again", async () => {
    const id = await asked(141);
    const failing: FileStore = {
      ...store,
      putStream: async () => {
        throw new Error("store unavailable");
      },
    };
    expect(await prepareNext(db, failing, quiet)).toBe("failed");
    expect(await pgJobQueue(db).state(id)).toEqual({
      state: "failed",
      error: "prepare: store unavailable",
    });
    expect(await prepareNext(db, store, quiet)).toBe("idle");
  });

  it("drops what it wrote when the checkpoint is deleted while it's prepared", async () => {
    const id = await asked(142);
    const deleting: FileStore = {
      ...store,
      putStream: async (key, body, size, type) => {
        await db.delete(releaseCheckpoint).where(eq(releaseCheckpoint.id, id));
        await store.putStream(key, body, size, type);
      },
    };
    expect(await prepareNext(db, deleting, quiet)).toBe("gone");
    expect(await store.list(checkpointPrefix(id))).toEqual([]);
  });

  it("fails a job whose preparation went quiet", async () => {
    const id = await asked(143);
    await db.execute(sql`
      UPDATE pdf_job SET claimed_at = now(),
        heartbeat_at = now() - make_interval(secs => ${PREPARE_LEASE_SECONDS + 1})`);
    expect(await pgJobQueue(db).state(id)).toEqual({ state: "failed", error: "prepare-lost" });
    expect(await prepareNext(db, store, quiet)).toBe("idle");
  });
});
