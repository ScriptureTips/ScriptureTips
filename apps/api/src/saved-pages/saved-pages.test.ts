import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { type Database, document, eq, savedPage, storedFile, user } from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { signIn, testAccounts } from "../auth/test-support.ts";
import { testBuilds } from "../pdf-builds/test-support.ts";
import { MAX_SAVED_PAGES } from "./saved-pages.service.ts";

let db: Database;
let drop: () => Promise<void>;
let app: NestFastifyApplication;
let owner: string;
let other: string;
let ownerId: string;
let otherId: string;

beforeAll(async () => {
  let url: string;
  ({ db, url, drop } = await testDatabase());
  const accounts = testAccounts();
  app = await createApp({
    databaseUrl: url,
    accounts: accounts.settings,
    builds: testBuilds().settings,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = await signIn(app, accounts.sent, "designer@example.com");
  other = await signIn(app, accounts.sent, "stranger@example.com");
  const idOf = async (email: string) =>
    (await db.select().from(user).where(eq(user.email, email)))[0]?.id ?? "";
  ownerId = await idOf("designer@example.com");
  otherId = await idOf("stranger@example.com");
});

beforeEach(async () => {
  await db.delete(savedPage);
});

afterAll(async () => {
  await app?.close();
  await drop();
});

const call = (
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
  cookie = owner,
) => app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

const text = (words: string) => ({
  type: "text",
  id: "words",
  box: { x: 0.1, y: 0.1, w: 0.8, h: 0.1 },
  text: words,
  size: 12,
  align: "center",
  bold: false,
  italic: false,
  color: "#000000",
});

const image = (id: string | null) => ({
  type: "image",
  id: "picture",
  box: { x: 0, y: 0, w: 1, h: 1 },
  asset: id,
  assetPage: 1,
  fit: "fill",
  zoom: 1,
  focus: { x: 0.5, y: 0.5 },
});

const page = (name: string, ...layers: object[]) => ({
  name,
  width: 148,
  height: 210,
  design: { version: 1, layers },
});

const save = (body: object, cookie = owner) => call("POST", "/api/saved-pages", body, cookie);
const names = async (cookie = owner) =>
  (await call("GET", "/api/saved-pages", undefined, cookie))
    .json()
    .pages.map((p: { name: string }) => p.name);
const refusal = (res: { statusCode: number; json: () => { code?: string } }) => [
  res.statusCode,
  res.json().code,
];

const newDocument = async (holder: string, sha: string): Promise<string> => {
  const [file] = await db
    .insert(storedFile)
    .values({
      ownerId: holder,
      key: `documents/test/${holder}/${sha}`,
      sha256: sha.padEnd(64, "0"),
      type: "png",
      size: 10,
      fileName: "map.png",
      status: "ready",
    })
    .returning();
  const [made] = await db
    .insert(document)
    .values({ ownerId: holder, fileId: file?.id ?? "" })
    .returning();
  return made?.id ?? "";
};

describe("book-designer.md §3.3: the user's saved pages", () => {
  it("are saved, listed newest first, changed and deleted", async () => {
    const first = await save(page("  Title page  ", { ...text("Hello"), extra: true }));
    expect(first.statusCode).toBe(201);
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(first.json()).toEqual({
      id: expect.any(String),
      name: "Title page",
      width: 148,
      height: 210,
      design: { version: 1, layers: [text("Hello")] },
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    await save(page("Map"));
    expect(await names()).toEqual(["Map", "Title page"]);

    const id = first.json().id;
    const renamed = await call("PATCH", `/api/saved-pages/${id}`, { name: "Front" });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ name: "Front", design: first.json().design });
    expect(await names()).toEqual(["Front", "Map"]);
    const resized = await call("PATCH", `/api/saved-pages/${id}`, {
      width: 152,
      height: 229,
      design: { version: 1, layers: [] },
    });
    expect(resized.json()).toMatchObject({
      name: "Front",
      width: 152,
      height: 229,
      design: { version: 1, layers: [] },
    });

    expect((await call("DELETE", `/api/saved-pages/${id}`)).statusCode).toBe(204);
    expect(await names()).toEqual(["Map"]);
    expect(refusal(await call("DELETE", `/api/saved-pages/${id}`))).toEqual([
      404,
      "unknown-saved-page",
    ]);
  });

  it("need a name of 1 to 100 characters, and a design that holds together", async () => {
    for (const name of ["   ", "x".repeat(101), "a\u0000b"])
      expect(refusal(await save(page(name)))).toEqual([400, "name-invalid"]);
    expect((await save(page("x".repeat(100)))).statusCode).toBe(201);
    for (const design of [
      undefined,
      {},
      { version: 1, layers: [{ type: "shape" }] },
      { version: 1, layers: [text("a\u0000b")] },
    ])
      expect(refusal(await save({ ...page("Bad"), design }))).toEqual([400, "design-invalid"]);
    expect(refusal(await save({ ...page("Bad"), width: 1 }))).toEqual([400, "invalid-request"]);
  });

  it("have names unlike each other whatever the capitals, within one account", async () => {
    await save(page("Title"));
    expect(refusal(await save(page("TITLE")))).toEqual([409, "saved-page-name-taken"]);
    const second = (await save(page("Map"))).json();
    const renamed = await call("PATCH", `/api/saved-pages/${second.id}`, { name: "title" });
    expect(refusal(renamed)).toEqual([409, "saved-page-name-taken"]);
    expect((await save(page("Title"), other)).statusCode).toBe(201);
  });

  it("place only the owner's documents, and keep the ID of one deleted since", async () => {
    const mine = await newDocument(ownerId, "a");
    const theirs = await newDocument(otherId, "b");
    for (const id of [theirs, "22222222-2222-4222-8222-222222222222", "-".repeat(36)])
      expect(refusal(await save(page("Map", image(id))))).toEqual([400, "document-not-found"]);
    const made = await save(page("Map", image(mine)));
    expect(made.statusCode).toBe(201);
    const url = `/api/saved-pages/${made.json().id}`;
    expect(
      refusal(await call("PATCH", url, { design: { version: 1, layers: [image(theirs)] } })),
    ).toEqual([400, "document-not-found"]);

    await db.delete(document).where(eq(document.id, mine));
    const listed = (await call("GET", "/api/saved-pages")).json().pages[0];
    expect(listed.design.layers[0].asset).toBe(mine);
    const changed = await call("PATCH", url, {
      design: { version: 1, layers: [image(mine), text("Kept")] },
    });
    expect(changed.statusCode).toBe(200);
  });

  it(`are at most ${MAX_SAVED_PAGES} to an account`, async () => {
    await db.insert(savedPage).values(
      Array.from({ length: MAX_SAVED_PAGES }, (_, i) => ({
        ownerId,
        name: `Page ${i}`,
        width: 148,
        height: 210,
        design: { version: 1, layers: [] },
      })),
    );
    expect(refusal(await save(page("One more")))).toEqual([409, "too-many-saved-pages"]);
  });

  it("are private to their owner, who must be signed in", async () => {
    const id = (await save(page("Mine"))).json().id;
    expect(await names(other)).toEqual([]);
    for (const res of [
      await call("PATCH", `/api/saved-pages/${id}`, { name: "Taken" }, other),
      await call("DELETE", `/api/saved-pages/${id}`, undefined, other),
    ])
      expect(refusal(res)).toEqual([404, "unknown-saved-page"]);
    expect(await names()).toEqual(["Mine"]);
    for (const res of [
      await call("GET", "/api/saved-pages", undefined, ""),
      await save(page("Anyone"), ""),
      await call("DELETE", `/api/saved-pages/${id}`, undefined, ""),
    ])
      expect(refusal(res)).toEqual([401, "signed-out"]);
  });
});
