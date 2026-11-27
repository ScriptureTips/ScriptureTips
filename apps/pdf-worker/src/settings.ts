import type { RenderSettings } from "./render.ts";

/** A whole positive number from the environment, or none when it isn't set. */
function positive(env: Record<string, string | undefined>, name: string): number | undefined {
  const value = env[name];
  if (value === undefined || value === "") return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a whole number above 0`);
  return n;
}

/**
 * The worker's render settings from its environment: `FONT_PATH` (default /fonts), `TYPST_JOBS`
 * (threads per Typst run; production sets it to the container's CPU limit, as Typst otherwise
 * starts one per core the host has) and `TYPST_TIMEOUT_SECONDS` (how long one run may take).
 */
export function renderSettings(env: Record<string, string | undefined>): RenderSettings {
  const jobs = positive(env, "TYPST_JOBS");
  const timeout = positive(env, "TYPST_TIMEOUT_SECONDS");
  return {
    fontPath: env["FONT_PATH"] || "/fonts",
    ...(jobs ? { jobs } : {}),
    ...(timeout ? { timeout: timeout * 1000 } : {}),
  };
}

/** The file the worker touches while it's connected; its health check reads how recent it is. */
export const HEARTBEAT_FILE = "/tmp/pdf-worker-alive";
/** How often it's touched, in ms. The health check allows a minute or two. */
export const HEARTBEAT_EVERY = 20_000;
