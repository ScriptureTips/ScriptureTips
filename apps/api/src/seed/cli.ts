/**
 * The test data seeder and its teardown, from the command line, in the API's image (it's compiled
 * with the API, to dist/seed/cli.js). Reads the API's own environment: `DATABASE_URL`, and for the
 * teardown the file store's `STORAGE_*`, `VALKEY_URL` and `EMAIL_HASH_SECRET`.
 *
 *   node dist/seed/cli.js seed you+ruth@example.com you+silas@example.com
 *   node dist/seed/cli.js teardown you+ruth@example.com you+silas@example.com            (dry run)
 *   node dist/seed/cli.js teardown you+ruth@example.com you+silas@example.com --confirm
 *
 * In development `./dev seed …` and `./dev unseed …` run it in the API's container; in production,
 * `docker compose run --rm --no-deps api node dist/seed/cli.js …` (infra/deploy/README.md).
 */

import "reflect-metadata";
import { parseArgs } from "node:util";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { databaseUrl } from "@scripturetips/db";
import { AnnotationsService } from "../annotations/annotations.service.ts";
import { CollectionsService } from "../annotations/collections.service.ts";
import { createAbuseGuard } from "../auth/abuse.ts";
import type { AccountSettings } from "../auth/config.ts";
import { memoryStore } from "../auth/store.ts";
import { SETTINGS } from "../auth/tokens.ts";
import { AuthorshipService } from "../compilations/authorship.service.ts";
import { CompilationsService } from "../compilations/compilations.service.ts";
import { DATABASE, type Database, DatabaseModule } from "../database.ts";
import { LinksService } from "../links/links.service.ts";
import { EditionContentService } from "../pdf-builds/edition-content.service.ts";
import { EditionTranslatorNotesService } from "../pdf-builds/edition-translator-notes.service.ts";
import { EditionsService } from "../pdf-builds/editions.service.ts";
import { ReleaseBuildService } from "../pdf-builds/release-build.service.ts";
import { ReleasesService } from "../pdf-builds/releases.service.ts";
import { type BuildSettings, buildSettingsFromEnv } from "../pdf-builds/settings.ts";
import { BUILD_SETTINGS } from "../pdf-builds/tokens.ts";
import { TranslationsService } from "../translations/translations.service.ts";
import { pgJobQueue, pgMirrorQueue } from "../workers/jobs.ts";
import { seed } from "./seed.ts";
import { applyTeardown, describePlan, planTeardown } from "./teardown.ts";

const unused = (what: string) => () => {
  throw new Error(`The seeder doesn't ${what}`);
};

/**
 * What the services need of the account settings: only a cache (the composition view's), here in
 * memory. The seeder sends no email and signs no one in.
 */
const seedAccounts: AccountSettings = {
  store: memoryStore(),
  mailer: { send: unused("send email") },
  botCheck: { challenge: unused("make bot checks"), verify: async () => false },
  secret: "",
  baseUrl: "",
  trustedOrigins: [],
  emailHashSecret: "",
  codeLogRetentionDays: 1,
};

/** Closes the PDF queues' connections. */
const closeQueues = (builds: BuildSettings) =>
  Promise.all(Object.values(builds.queues).map((q) => q.close()));

/**
 * The services the seeder makes data with, on the database; the PDF builds' (`builds`), where
 * it asks for them, with the file store and queues.
 */
@Module({})
class SeedModule {
  static forUrl(url: string, builds?: (db: Database) => BuildSettings) {
    return {
      module: SeedModule,
      imports: [DatabaseModule.forUrl(url)],
      providers: [
        { provide: SETTINGS, useValue: seedAccounts },
        ...(builds
          ? [
              { provide: BUILD_SETTINGS, useFactory: builds, inject: [DATABASE] },
              EditionsService,
              EditionTranslatorNotesService,
              EditionContentService,
              ReleasesService,
              ReleaseBuildService,
            ]
          : []),
        TranslationsService,
        AuthorshipService,
        CompilationsService,
        AnnotationsService,
        LinksService,
        CollectionsService,
      ],
    };
  }
}

const USAGE = "Usage: cli.js seed <email>… | cli.js teardown <email>… [--confirm]";

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { confirm: { type: "boolean", default: false } },
  });
  const [command, ...emails] = positionals;
  if (command === "seed") {
    if (values.confirm) throw new Error(USAGE);
    const app = await NestFactory.createApplicationContext(
      SeedModule.forUrl(databaseUrl(), (db) =>
        buildSettingsFromEnv(pgJobQueue(db), pgMirrorQueue(db)),
      ),
      { logger: ["error", "warn"] },
    );
    try {
      const made = await seed(
        {
          db: app.get<Database>(DATABASE),
          compilations: app.get(CompilationsService),
          annotations: app.get(AnnotationsService),
          links: app.get(LinksService),
          collections: app.get(CollectionsService),
          releases: app.get(ReleasesService),
          builds: app.get(ReleaseBuildService),
        },
        emails,
        console.log,
      );
      console.log(`Seeded: ${made.length}. Each account signs in with a code emailed to it.`);
    } finally {
      await closeQueues(app.get<BuildSettings>(BUILD_SETTINGS));
      await app.close();
    }
    return;
  }
  if (command === "teardown") {
    const app = await NestFactory.createApplicationContext(SeedModule.forUrl(databaseUrl()), {
      logger: ["error", "warn"],
    });
    const db = app.get<Database>(DATABASE);
    try {
      const plan = await planTeardown(db, emails);
      if (values.confirm && plan.userIds.length > 0) {
        const builds = buildSettingsFromEnv(pgJobQueue(db), pgMirrorQueue(db));
        const secret = process.env["EMAIL_HASH_SECRET"];
        try {
          await applyTeardown(
            {
              db,
              store: builds.store,
              queues: builds.queues,
              emailHash: secret
                ? createAbuseGuard({ db, secret, retentionDays: 1 }).hash
                : undefined,
            },
            plan,
          );
        } finally {
          await closeQueues(builds);
        }
      }
      console.log(describePlan(plan, values.confirm));
    } finally {
      await app.close();
    }
    return;
  }
  throw new Error(USAGE);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
