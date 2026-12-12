/**
 * Loads ScriptureTips' library from the command line, in the API's image, with the API's own
 * environment (`DATABASE_URL`, the file store's `STORAGE_*`, `VALKEY_URL`):
 *
 *   node dist/library/cli.js /source-texts
 *
 * In development `./dev library` runs it; in production see infra/deploy/README.md.
 */

import { connect, databaseUrl } from "@scripturetips/db";
import { buildSettingsFromEnv } from "../pdf-builds/settings.ts";
import { pgJobQueue, pgMirrorQueue } from "../workers/jobs.ts";
import { loadLibrary } from "./load.ts";

async function main(): Promise<void> {
  const [root] = process.argv.slice(2);
  if (!root) throw new Error("Usage: cli.js <source-texts folder>");
  const { db, close } = connect(databaseUrl());
  const builds = buildSettingsFromEnv(pgJobQueue(db), pgMirrorQueue(db));
  try {
    const loaded = await loadLibrary({ db, builds }, root, undefined, console.log);
    console.log(`Library: ${loaded.added} added, ${loaded.kept} there already.`);
    for (const problem of loaded.problems) console.error(`Left out ${problem}`);
    if (loaded.problems.length > 0) process.exitCode = 1;
  } finally {
    const { full, preview, boost, document, arrange, flip, documentPage } = builds.queues;
    await Promise.all(
      [full, preview, boost, document, arrange, flip, documentPage].map((q) => q.close()),
    );
    await close();
  }
}

await main();
