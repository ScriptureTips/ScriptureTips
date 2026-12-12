import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { migrate as runMigrations } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, type Database } from "./client.ts";
import { MIGRATIONS } from "./migrate.ts";
import { testServerUrl } from "./test-support/database.ts";

/** A database of its own, empty, migrated only as far as each test says. */
let db: Database;
let close: () => Promise<void>;
let name: string;
/** The migrations as production had them before 0043. */
let upTo42: string;

const admin = () => postgres(testServerUrl(), { onnotice: () => {} });

beforeAll(async () => {
  name = `test_migrations_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const a = admin();
  try {
    await a.unsafe(`CREATE DATABASE ${name}`);
  } finally {
    await a.end();
  }
  const u = new URL(testServerUrl());
  u.pathname = `/${name}`;
  ({ db, close } = connect(u.toString()));
  upTo42 = mkdtempSync(join(tmpdir(), "migrations-"));
  cpSync(MIGRATIONS, upTo42, { recursive: true });
  const file = join(upTo42, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(file, "utf8"));
  journal.entries = journal.entries.filter((e: { idx: number }) => e.idx <= 42);
  writeFileSync(file, JSON.stringify(journal));
});

afterAll(async () => {
  await close();
  rmSync(upTo42, { recursive: true, force: true });
  const a = admin();
  try {
    await a.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  } finally {
    await a.end();
  }
});

/** The first row's `id`. */
const idOf = async (query: ReturnType<typeof sql>) => {
  const [row] = await db.execute<{ id: string }>(query);
  if (!row) throw new Error("no row");
  return row.id;
};

describe("book-designer.md §8: one build per release (migration 0043)", () => {
  it("keeps a draft's latest settings and a published release's own build, and drops the rest", async () => {
    await runMigrations(db, { migrationsFolder: upTo42 });
    const user = await idOf(sql`INSERT INTO "user" (email) VALUES ('m@example.com') RETURNING id`);
    const edition = await idOf(
      sql`INSERT INTO edition (owner_id, title) VALUES (${user}, 'E') RETURNING id`,
    );
    const release = () =>
      idOf(
        sql`INSERT INTO edition_release (edition_id, content) VALUES (${edition}, '{}') RETURNING id`,
      );
    const tried = await release();
    const untried = await release();
    const published = await release();
    const checkpoint = (of: string, settings: object, print: object | null, at: string) =>
      idOf(sql`
        INSERT INTO release_checkpoint
          (release_id, settings, key, print, status, pages, spine, renderer, inner_margin, created_at)
        VALUES (${of}, ${JSON.stringify(settings)}::jsonb, ${at},
          ${print ? JSON.stringify(print) : null}::jsonb, 'done', 120, 7.5, 'typst', 19.5,
          ${at}::timestamp with time zone)
        RETURNING id`);
    const old = await checkpoint(tried, { n: "old" }, null, "2026-12-01T00:00:00Z");
    await checkpoint(tried, { n: "latest" }, { binding: "coil" }, "2026-12-02T00:00:00Z");
    // Published from its older checkpoint.
    const chosen = await checkpoint(
      published,
      { n: "chosen", format: { width: 148 } },
      { binding: "case", caliper: 0.05 },
      "2026-12-01T00:00:00Z",
    );
    await checkpoint(published, { n: "later" }, null, "2026-12-03T00:00:00Z");
    await db.execute(sql`
      UPDATE edition_release SET checkpoint_id = ${chosen}, version = 1, name = 'One',
        published_at = now()
      WHERE id = ${published}`);
    await db.execute(
      sql`INSERT INTO pdf_job (id, kind, checkpoint_id, payload) VALUES (${old}, 'full', ${old}, '{}')`,
    );
    const design = await idOf(
      sql`INSERT INTO page_design (release_id) VALUES (${tried}) RETURNING id`,
    );
    await db.execute(
      sql`INSERT INTO page_design_version (design_id, content, width) VALUES (${design}, '{}', 148)`,
    );

    await runMigrations(db, { migrationsFolder: MIGRATIONS });

    const rows = await db.execute<{
      id: string;
      settings: unknown;
      print: unknown;
      build_status: string;
      built_settings: unknown;
      pages: number | null;
    }>(sql`SELECT id, settings, print, build_status, built_settings, pages FROM edition_release`);
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(tried)).toMatchObject({
      settings: { n: "latest" },
      print: { binding: "coil" },
      build_status: "none",
    });
    expect(byId.get(untried)).toMatchObject({ settings: null, print: null });
    // A published release keeps the checkpoint it was published from, and its build.
    expect(byId.get(published)).toMatchObject({
      settings: { n: "chosen" },
      print: { binding: "case" },
      build_status: "done",
      pages: 120,
      built_settings: { n: "chosen", format: { width: 148, binding: "case", caliper: 0.05 } },
    });
    const tables = await db.execute<{ t: string }>(
      sql`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const names = tables.map((r) => r.t);
    expect(names).toContain("release_preview");
    for (const gone of [
      "release_checkpoint",
      "checkpoint_preview",
      "page_design",
      "page_design_version",
    ])
      expect(names).not.toContain(gone);
    expect(await db.execute(sql`SELECT * FROM pdf_job`)).toHaveLength(0);
  });
});
