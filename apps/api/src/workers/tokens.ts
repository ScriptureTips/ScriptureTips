/**
 * A PDF worker's token: a JWT (RFC 7519) signed with HS256 and the instance's
 * `WORKER_TOKEN_SECRET`, naming the worker (`sub`) and the token (`jti`, its `pdf_worker.token_id`).
 * It doesn't expire: it's valid while its worker isn't revoked (registry.ts). Only HS256 is
 * accepted, signatures are compared in constant time, and the issuer and audience must be this
 * instance's before the worker is even looked up. Pure.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

/** The audience every worker token names. */
export const WORKER_AUDIENCE = "scripturetips-pdf-worker";

export interface WorkerClaims {
  /** The instance that issued it: its `AUTH_URL`. */
  readonly iss: string;
  readonly aud: typeof WORKER_AUDIENCE;
  /** The worker's ID. */
  readonly sub: string;
  /** The token's ID. */
  readonly jti: string;
  /** When it was issued, in seconds since 1970. */
  readonly iat: number;
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

const sign = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest();

export function signWorkerToken(secret: string, claims: Omit<WorkerClaims, "aud">): string {
  const data = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ ...claims, aud: WORKER_AUDIENCE })}`;
  return `${data}.${sign(secret, data).toString("base64url")}`;
}

const json = (part: string): unknown => {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  } catch {
    return null;
  }
};

/** The token's claims if this instance signed it for a worker; null for anything else. */
export function verifyWorkerToken(
  secret: string,
  issuer: string,
  token: string,
): WorkerClaims | null {
  const parts = token.trim().split(".");
  if (parts.length !== 3) return null;
  const [head = "", body = "", signature = ""] = parts;
  const header = json(head) as { alg?: unknown } | null;
  if (header?.alg !== "HS256") return null;
  const expected = sign(secret, `${head}.${body}`);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const claims = json(body) as Partial<WorkerClaims> | null;
  if (claims?.iss !== issuer || claims.aud !== WORKER_AUDIENCE) return null;
  if (typeof claims.sub !== "string" || typeof claims.jti !== "string") return null;
  return claims as WorkerClaims;
}

/** A new `WORKER_TOKEN_SECRET` must be long enough to resist guessing. */
export function checkWorkerSecret(secret: string): void {
  if (secret.length < 32) throw new Error("WORKER_TOKEN_SECRET must be at least 32 characters");
}
