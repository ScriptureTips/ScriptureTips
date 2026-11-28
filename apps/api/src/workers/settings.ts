import type { TokenSettings } from "./registry.ts";
import { checkWorkerSecret } from "./tokens.ts";

const MIB = 1024 * 1024;
/** The largest file a worker may upload (a whole Bible's PDF is about 40 MB). */
export const MAX_FILE_BYTES = 500 * MIB;
/** The upload chunk size when `WORKER_UPLOAD_CHUNK_MB` isn't set: well under Cloudflare's 100 MB. */
export const DEFAULT_CHUNK_MB = 32;

/**
 * Worker token settings from the environment: `WORKER_TOKEN_SECRET` signs the tokens, and
 * `AUTH_URL` (the instance's origin) is their issuer. Null when the secret isn't set: the worker
 * routes then answer `503 workers-disabled`, so an instance deployed before the secret is set
 * still starts.
 */
export function workerTokensFromEnv(env: NodeJS.ProcessEnv = process.env): TokenSettings | null {
  const secret = env["WORKER_TOKEN_SECRET"];
  if (!secret) return null;
  checkWorkerSecret(secret);
  const issuer = env["AUTH_URL"];
  if (!issuer) throw new Error("AUTH_URL isn't set: worker tokens name it as their issuer");
  return { secret, issuer };
}

/**
 * The largest chunk a remote worker uploads a file in, in bytes: `WORKER_UPLOAD_CHUNK_MB`
 * (MiB, default `DEFAULT_CHUNK_MB`). Keep it under the body limit of any CDN in front of the app
 * (Cloudflare: 100 MB), so each chunk gets through and answers quickly.
 */
export function uploadChunkBytesFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env["WORKER_UPLOAD_CHUNK_MB"];
  const mb = raw ? Number(raw) : DEFAULT_CHUNK_MB;
  if (!Number.isInteger(mb) || mb < 1 || mb * MIB > MAX_FILE_BYTES)
    throw new Error(
      `WORKER_UPLOAD_CHUNK_MB must be a whole number from 1 to ${MAX_FILE_BYTES / MIB}`,
    );
  return mb * MIB;
}
