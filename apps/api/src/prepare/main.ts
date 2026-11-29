/**
 * The `api-jobs` process (./prepare.ts): prepares full builds on the server, one at a time, apart
 * from the API, so a whole Bible's description never runs in the API's process or holds up a
 * request. Checks for work every `PREPARE_POLL_SECONDS` (default 2) while there's none. Its health
 * is the time of `/tmp/api-jobs-alive`, touched whenever the database answers. Once a minute it
 * also watches the PDF workers (./watch.ts), alerting the webmaster when none has asked for work
 * in a while.
 *
 * Environment: `DATABASE_URL`, the file store's `STORAGE_*` (packages/storage), and for the
 * workers' watch `ALERT_EMAIL`, `WORKER_SILENCE_MINUTES` (15), `SMTP_URL` and `MAIL_FROM`.
 */

import { writeFile } from "node:fs/promises";
import { connect, databaseUrl } from "@scripturetips/db";
import { s3Store, settingsFromEnv } from "@scripturetips/storage";
import { smtpMailer } from "../auth/mailer.ts";
import { prepareNext } from "./prepare.ts";
import { watchSettings, workerWatch } from "./watch.ts";

const poll = Number(process.env["PREPARE_POLL_SECONDS"] || 2);
if (!Number.isFinite(poll) || poll <= 0)
  throw new Error("PREPARE_POLL_SECONDS must be a number above 0");
const { db, close } = connect(databaseUrl());
const store = s3Store(settingsFromEnv());
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop.abort());

const watched = watchSettings(process.env);
const smtp = process.env["SMTP_URL"];
const from = process.env["MAIL_FROM"];
const watch = workerWatch(db, watched.to && smtp && from ? smtpMailer(smtp, from) : null, watched);
/** How often the workers are looked at, in milliseconds. */
const WATCH_EVERY = 60_000;
let watchedAt = 0;

console.log(`api-jobs: preparing full builds, checking every ${poll} s`);
console.log(
  watched.to && smtp && from
    ? `api-jobs: alerting ${watched.to} after ${watched.silenceMinutes} minutes without a PDF worker`
    : "api-jobs: no ALERT_EMAIL, SMTP_URL or MAIL_FROM: a silence of the PDF workers is only logged",
);
while (!stop.signal.aborted) {
  let outcome = "idle";
  if (Date.now() - watchedAt >= WATCH_EVERY) {
    watchedAt = Date.now();
    try {
      await watch.check();
    } catch (error) {
      console.error(
        `api-jobs: worker watch: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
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
