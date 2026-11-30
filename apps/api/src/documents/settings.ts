/**
 * The fair-use limits on the user's documents (vision §7.1, domain-model §8.1): instance settings,
 * raised as capacity allows.
 */
export interface DocumentSettings {
  /** The largest file a user may upload, in bytes. */
  readonly maxFileBytes: number;
  /** The most a user's stored files may hold together, in bytes. */
  readonly storageBytes: number;
}

/** Injection token for the document settings (`@Inject(DOCUMENT_SETTINGS)`). */
export const DOCUMENT_SETTINGS = Symbol("document settings");

const MIB = 1024 * 1024;

/**
 * The largest file setting allowed: under Cloudflare's 100 MB body limit, so an upload goes in one
 * request through a CDN in front of the app.
 */
const MAX_FILE_MB = 95;

/** A whole number of MiB from the environment, or its default; anything else is refused at start. */
function mib(env: NodeJS.ProcessEnv, name: string, fallback: number, max: number): number {
  const raw = env[name];
  const mb = raw ? Number(raw) : fallback;
  if (!Number.isInteger(mb) || mb < 1 || mb > max)
    throw new Error(`${name} must be a whole number of MiB from 1 to ${max}`);
  return mb * MIB;
}

/**
 * From the environment: `DOCUMENT_MAX_MB` (MiB per file, default 50, at most 95) and
 * `DOCUMENT_STORAGE_MB` (MiB per account, default 1024).
 */
export function documentSettingsFromEnv(env: NodeJS.ProcessEnv = process.env): DocumentSettings {
  return {
    maxFileBytes: mib(env, "DOCUMENT_MAX_MB", 50, MAX_FILE_MB),
    storageBytes: mib(env, "DOCUMENT_STORAGE_MB", 1024, 1024 * 1024),
  };
}
