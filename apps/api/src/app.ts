import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module.ts";
import { type AccountSettings, accountSettingsFromEnv } from "./auth/config.ts";
import { DataModule } from "./data.module.ts";
import type { DocumentSettings } from "./documents/settings.ts";
import type { BuildSettings } from "./pdf-builds/settings.ts";
import { ReaderModule } from "./reader.module.ts";
import type { TokenSettings } from "./workers/registry.ts";
import { workerTokensFromEnv } from "./workers/settings.ts";
import { WORKER_BASE } from "./workers/worker.controller.ts";

/**
 * What the API serves (vision §7.2): `app`, an app instance; `data`, the data server, with only
 * the public routes the extension and website plugins read.
 */
export type ApiRole = "app" | "data";

/** The role from `API_ROLE` (`app` when not set); anything else is refused at start. */
export function apiRoleFromEnv(value = process.env["API_ROLE"]): ApiRole {
  if (value === undefined || value === "" || value === "app") return "app";
  if (value === "data") return "data";
  throw new Error(`API_ROLE must be "app" or "data", not "${value}"`);
}

/**
 * Whether an app instance has accounts (instance policy, vision §7.1): `ACCOUNTS=closed` serves
 * only the reader's public routes, until accounts open. Open when not set; anything else is
 * refused at start.
 */
export function accountsOpenFromEnv(value = process.env["ACCOUNTS"]): boolean {
  if (value === undefined || value === "" || value === "open") return true;
  if (value === "closed") return false;
  throw new Error(`ACCOUNTS must be "open" or "closed", not "${value}"`);
}

export interface AppOptions {
  /** From `API_ROLE` when not given. */
  role?: ApiRole;
  /** From `ACCOUNTS` when not given. Only an app instance has accounts. */
  accountsOpen?: boolean;
  /** Tests pass their own database. */
  databaseUrl?: string;
  /** From the environment when not given; tests pass a memory store and a mail list. */
  accounts?: AccountSettings;
  /** From the environment when not given; tests pass a memory store and queue. */
  builds?: BuildSettings;
  /** The limits on users' documents, from the environment when not given. */
  documents?: DocumentSettings;
  /** Remote workers' token settings, from the environment when not given; null disables them. */
  workers?: TokenSettings | null;
  /** The chunk size remote workers upload in, from the environment when not given. */
  uploadChunkBytes?: number;
}

/** The module for a role: the data server and a closed instance never read account settings. */
function moduleFor(options: AppOptions) {
  if ((options.role ?? apiRoleFromEnv()) === "data") return DataModule.create(options.databaseUrl);
  if (!(options.accountsOpen ?? accountsOpenFromEnv())) {
    return ReaderModule.create(options.databaseUrl);
  }
  return AppModule.create(
    options.accounts ?? accountSettingsFromEnv(),
    options.builds,
    options.workers === undefined ? workerTokensFromEnv() : options.workers,
    options.databaseUrl,
    options.uploadChunkBytes,
    options.documents,
  );
}

/**
 * Routes whose answers are per visitor or single use (a bot-check puzzle works once, an account
 * is one person's): a shared cache such as Cloudflare's must never keep them.
 */
const PRIVATE_ROUTES =
  /^\/api\/(?:auth|account|email-optout|links|annotations|collections|compilations|editions|releases|layout-options|worker|documents|document-collections|page-designs)(?:[/?]|$)/;

/** The API on Fastify, under `/api`. */
export async function createApp(options: AppOptions = {}): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    moduleFor(options),
    new FastifyAdapter(),
    { logger: ["error", "warn"] },
  );
  app.setGlobalPrefix("api");
  const fastify = app.getHttpAdapter().getInstance();
  // A worker's file upload (worker.controller.ts) and a user's document (documents.controller.ts)
  // are passed to their routes unread, so the token or the session is checked before a byte is
  // read, and they're streamed to the file store rather than held. Only those routes take this
  // type.
  fastify.addContentTypeParser("application/octet-stream", (request, payload, done) => {
    if (
      (request.method === "PUT" && request.url.startsWith(`${WORKER_BASE}/jobs/`)) ||
      (request.method === "POST" && /^\/api\/documents(?:\?|$)/.test(request.url))
    )
      done(null, payload);
    else done(Object.assign(new Error("Unsupported media type"), { statusCode: 415 }), undefined);
  });
  // Only where a route set no policy of its own.
  app
    .getHttpAdapter()
    .getInstance()
    .addHook("onSend", async (request, reply) => {
      if (PRIVATE_ROUTES.test(request.url) && !reply.hasHeader("cache-control")) {
        reply.header("cache-control", "no-store");
      }
    });
  app.enableShutdownHooks();
  return app;
}
