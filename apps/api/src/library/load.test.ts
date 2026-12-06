import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Database, document, isNull, storedFile } from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testBuilds } from "../pdf-builds/test-support.ts";
import { loadLibrary } from "./load.ts";

let db: Database;
let drop: () => Promise<void>;
let root: string;
const builds = testBuilds();

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const hash = createHash("sha256").update(png).digest("hex");

beforeAll(async () => {
  ({ db, drop } = await testDatabase());
  root = await mkdtemp(join(tmpdir(), "library-"));
  await writeFile(join(root, "map.png"), png);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
  await drop();
});

describe("domain-model §8.1: the library", () => {
  it("stores each picture once, with no owner, and leaves out what isn't recorded", async () => {
    const pictures = [
      ["maps-atlas", "map.png", hash, "A map"],
      ["watercolors", "gone.png", hash, "Gone"],
    ] as const;
    const first = await loadLibrary({ db, builds: builds.settings }, root, pictures);
    expect(first).toEqual({ added: 1, kept: 0, problems: ["gone.png: not found"] });
    const again = await loadLibrary({ db, builds: builds.settings }, root, pictures);
    expect(again).toMatchObject({ added: 0, kept: 1 });
    const docs = await db.select().from(document).where(isNull(document.ownerId));
    expect(docs).toMatchObject([
      { title: "A map", rights: "licensed", credit: "Map © David P. Barrett, biblemapper.com" },
    ]);
    expect(await db.select().from(storedFile)).toHaveLength(1);
  });
});
