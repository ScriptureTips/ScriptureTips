/**
 * The `api-jobs` process (./prepare.ts): prepares full builds on the server, one at a time, apart
 * from the API, so a whole Bible's description never runs in the API's process or holds up a
 * request. Checks for work every `PREPARE_POLL_SECONDS` (default 2) while there's none. Its health
 * is the time of `/tmp/api-jobs-alive`, touched whenever the database answers.
 *
 * Environment: `DATABASE_URL` and the file store's `STORAGE_*` (packages/storage).
 */

import { writeFile } from "node:fs/promises";
import { connect, databaseUrl } from "@scripturetips/db";
import { s3Store, settingsFromEnv } from "@scripturetips/storage";
import { prepareNext } from "./prepare.ts";

const poll = Number(process.env["PREPARE_POLL_SECONDS"] || 2);
if (!Number.isFinite(poll) || poll <= 0)
  throw new Error("PREPARE_POLL_SECONDS must be a number above 0");
const { db, close } = connect(databaseUrl());
const store = s3Store(settingsFromEnv());
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop.abort());

console.log(`api-jobs: preparing full builds, checking every ${poll} s`);
while (!stop.signal.aborted) {
  let outcome = "idle";
  try {
    outcome = await prepareNext(db, store);
    await writeFile("/tmp/api-jobs-alive", new Date().toISOString());
  } catch (error) {
    console.error(`api-jobs: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (outcome === "idle")
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, poll * 1000);
      stop.signal.addEventListener(
        "abort",
        () => {
          clearTimeout(t);
          resolve();
        },
        { once: true },
      );
    });
}
await close();
