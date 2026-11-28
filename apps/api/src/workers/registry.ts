/**
 * The machines allowed to take PDF jobs (`pdf_worker`): registering one gives its token, once;
 * `rotate` replaces the token of a worker with that name, revoking the old one; a revoked worker's
 * token stops working at once, and its name can be used again.
 */

import { randomUUID } from "node:crypto";
import { and, type Database, eq, isNull, or, pdfWorker, sql } from "@scripturetips/db";
import { signWorkerToken, verifyWorkerToken } from "./tokens.ts";

export type WorkerRow = typeof pdfWorker.$inferSelect;

/** What signing and checking tokens needs: the secret, and this instance's `AUTH_URL`. */
export interface TokenSettings {
  readonly secret: string;
  readonly issuer: string;
}

/** 1–60 letters, digits, dots, hyphens and underscores: a machine's name. */
export const WORKER_NAME = /^[A-Za-z0-9._-]{1,60}$/;

export class WorkerNameTaken extends Error {
  constructor(name: string) {
    super(`A worker named "${name}" is registered: revoke it, or register again with --rotate`);
  }
}

/** Registers a worker and gives its token. With `rotate`, a worker of that name is revoked first. */
export async function registerWorker(
  db: Database,
  tokens: TokenSettings,
  name: string,
  { rotate = false }: { rotate?: boolean } = {},
): Promise<{ worker: WorkerRow; token: string }> {
  if (!WORKER_NAME.test(name))
    throw new Error("A worker's name is 1–60 letters, digits, dots, hyphens or underscores");
  const worker = await db.transaction(async (tx) => {
    const [active] = await tx
      .select()
      .from(pdfWorker)
      .where(and(eq(pdfWorker.name, name), isNull(pdfWorker.revokedAt)))
      .for("update");
    if (active && !rotate) throw new WorkerNameTaken(name);
    if (active)
      await tx.update(pdfWorker).set({ revokedAt: new Date() }).where(eq(pdfWorker.id, active.id));
    const [row] = await tx.insert(pdfWorker).values({ name, tokenId: randomUUID() }).returning();
    if (!row) throw new Error("No worker was registered");
    return row;
  });
  const token = signWorkerToken(tokens.secret, {
    iss: tokens.issuer,
    sub: worker.id,
    jti: worker.tokenId,
    iat: Math.floor(worker.createdAt.getTime() / 1000),
  });
  return { worker, token };
}

/** The worker a token belongs to, if it's this instance's and not revoked. */
export async function authenticate(
  db: Database,
  tokens: TokenSettings,
  token: string,
): Promise<WorkerRow | null> {
  const claims = verifyWorkerToken(tokens.secret, tokens.issuer, token);
  if (!claims) return null;
  const [row] = await db
    .select()
    .from(pdfWorker)
    .where(
      and(
        sql`${pdfWorker.id}::text = ${claims.sub}`,
        sql`${pdfWorker.tokenId}::text = ${claims.jti}`,
        isNull(pdfWorker.revokedAt),
      ),
    );
  return row ?? null;
}

/** Every worker registered, the active ones first, newest first. */
export async function listWorkers(db: Database): Promise<WorkerRow[]> {
  return db
    .select()
    .from(pdfWorker)
    .orderBy(sql`${pdfWorker.revokedAt} IS NOT NULL`, sql`${pdfWorker.createdAt} DESC`);
}

/** Revokes the active worker with that ID or name; null if there's none. */
export async function revokeWorker(db: Database, idOrName: string): Promise<WorkerRow | null> {
  const [row] = await db
    .update(pdfWorker)
    .set({ revokedAt: new Date() })
    .where(
      and(
        isNull(pdfWorker.revokedAt),
        or(eq(pdfWorker.name, idOrName), sql`${pdfWorker.id}::text = ${idOrName}`),
      ),
    )
    .returning();
  return row ?? null;
}
