/**
 * Registers the machines allowed to take PDF jobs, and gives their tokens (book-designer.md §9,
 * infra/deploy/README.md "Remote PDF workers"). Run where the API runs, with its environment
 * (`DATABASE_URL`, `WORKER_TOKEN_SECRET`, `AUTH_URL`):
 *
 *   node dist/workers/cli.js register --name NAME [--rotate]   the token, alone on stdout
 *   node dist/workers/cli.js list [--json]
 *   node dist/workers/cli.js revoke ID-OR-NAME
 *   node dist/workers/cli.js verify < token                    exit 0 valid, 3 not, else error
 *
 * Everything but the token and the list goes to stderr, so a script can capture stdout. Exit 2 for
 * an error (a bad command, no database, a name taken without --rotate); Node itself exits 1 when
 * it can't start the script, which is why a token that isn't valid is 3, never 1.
 */

import { parseArgs } from "node:util";
import { connect, databaseUrl } from "@scripturetips/db";
import {
  authenticate,
  listWorkers,
  registerWorker,
  revokeWorker,
  type WorkerRow,
} from "./registry.ts";
import { workerTokensFromEnv } from "./settings.ts";

const USAGE =
  "Usage: cli.js register --name NAME [--rotate] | list [--json] | revoke ID-OR-NAME | verify < token";

const say = (line: string) => process.stderr.write(`${line}\n`);

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8").trim();
}

const when = (d: Date | null) => (d ? d.toISOString().replace(/\.\d+Z$/, "Z") : "-");

function table(rows: WorkerRow[]): string {
  const lines = rows.map((w) =>
    [
      w.id,
      w.name,
      w.revokedAt ? "revoked" : "active",
      when(w.createdAt),
      when(w.lastSeenAt),
      w.version ?? "-",
      w.format ?? "-",
    ].join("\t"),
  );
  return ["id\tname\tstate\tcreated\tlast seen\tversion\tformat", ...lines].join("\n");
}

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      name: { type: "string" },
      rotate: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  });
  const [command, ...rest] = positionals;
  if (!["register", "list", "revoke", "verify"].includes(command ?? "")) {
    say(USAGE);
    return 2;
  }
  const tokens = workerTokensFromEnv();
  if (!tokens && (command === "register" || command === "verify")) {
    say("WORKER_TOKEN_SECRET isn't set: set it in the API's environment first");
    return 2;
  }
  const { db, close } = connect(databaseUrl());
  try {
    if (command === "register") {
      if (!values.name || rest.length > 0) {
        say(USAGE);
        return 2;
      }
      const made = await registerWorker(db, tokens!, values.name, { rotate: values.rotate });
      process.stdout.write(`${made.token}\n`);
      say(`Registered worker "${made.worker.name}" (${made.worker.id}).`);
      return 0;
    }
    if (command === "list") {
      const rows = await listWorkers(db);
      process.stdout.write(`${values.json ? JSON.stringify(rows) : table(rows)}\n`);
      return 0;
    }
    if (command === "revoke") {
      const [which] = rest;
      if (!which || rest.length > 1) {
        say(USAGE);
        return 2;
      }
      const row = await revokeWorker(db, which);
      if (!row) {
        say(`No active worker "${which}".`);
        return 2;
      }
      say(`Revoked worker "${row.name}" (${row.id}).`);
      return 0;
    }
    const worker = await authenticate(db, tokens!, await readStdin());
    say(worker ? `Valid: worker "${worker.name}" (${worker.id}).` : "Not a valid worker token.");
    return worker ? 0 : 3;
  } finally {
    await close();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    say(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  },
);
