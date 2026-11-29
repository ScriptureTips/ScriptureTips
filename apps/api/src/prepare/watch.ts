/**
 * The workers' watch, run by `api-jobs` (./main.ts): when no registered PDF worker (not revoked)
 * has asked for work for `silenceMinutes`, the webmaster is sent a critical alert, once for each
 * silence; when one asks again, a note that they're back. With no workers registered there's
 * nothing to expect, and nothing is sent. A worker asks every `PDF_WORKER_POLL_SECONDS` (60 by
 * default), recorded as its `last_seen_at` (../workers/jobs.ts).
 *
 * Plain functions, no Nest: `api-jobs` runs from source in development.
 */

import { type Database, isNull, pdfWorker } from "@scripturetips/db";
import type { Mailer } from "../auth/mailer.ts";

export interface WatchSettings {
  /** Minutes without a worker asking before the alert (`WORKER_SILENCE_MINUTES`, 15). */
  readonly silenceMinutes: number;
  /** The webmaster's address (`ALERT_EMAIL`); without it, the alert is only logged. */
  readonly to: string | null;
}

/** Settings from the environment: `WORKER_SILENCE_MINUTES` and `ALERT_EMAIL`. */
export function watchSettings(env: Record<string, string | undefined>): WatchSettings {
  const silenceMinutes = Number(env["WORKER_SILENCE_MINUTES"] || 15);
  if (!Number.isFinite(silenceMinutes) || silenceMinutes <= 0)
    throw new Error("WORKER_SILENCE_MINUTES must be a number above 0");
  return { silenceMinutes, to: env["ALERT_EMAIL"]?.trim() || null };
}

export interface WorkerWatch {
  /** Looks at the workers, and sends what's due. Its outcome, for tests and the log. */
  check(): Promise<"none" | "heard" | "silent" | "alerted" | "back">;
}

/**
 * The watch, remembering whether it has alerted (in memory: after a restart during a silence,
 * it alerts once more).
 */
export function workerWatch(
  db: Database,
  mailer: Mailer | null,
  settings: WatchSettings,
  log: (line: string) => void = console.log,
  now: () => Date = () => new Date(),
): WorkerWatch {
  let alerted = false;
  const send = async (subject: string, text: string, critical: boolean) => {
    log(`worker watch: ${subject}`);
    if (!mailer || !settings.to) return;
    await mailer.send({
      to: settings.to,
      subject,
      text,
      ...(critical ? { headers: { "X-Priority": "1", Importance: "high" } } : {}),
    });
  };
  return {
    async check() {
      const workers = await db
        .select({ name: pdfWorker.name, lastSeenAt: pdfWorker.lastSeenAt })
        .from(pdfWorker)
        .where(isNull(pdfWorker.revokedAt));
      if (workers.length === 0) {
        alerted = false;
        return "none";
      }
      const at = now();
      const latest = Math.max(0, ...workers.map((w) => w.lastSeenAt?.getTime() ?? 0));
      const silent = at.getTime() - latest > settings.silenceMinutes * 60_000;
      const list = workers
        .map((w) => `- ${w.name}: last asked ${w.lastSeenAt?.toISOString() ?? "never"}`)
        .join("\n");
      if (silent && !alerted) {
        await send(
          `CRITICAL: no PDF worker has asked for work in ${settings.silenceMinutes} minutes`,
          [
            `No registered PDF worker has asked the app for work since ${
              latest ? new Date(latest).toISOString() : "it was registered"
            } (checked ${at.toISOString()}).`,
            "",
            "Full PDF builds wait as Queued until a worker asks. Check that the workers are running and can reach the app.",
            "",
            "Workers:",
            list,
            "",
            "You'll be told when one asks again.",
          ].join("\n"),
          true,
        );
        alerted = true;
        return "alerted";
      }
      if (!silent && alerted) {
        await send(
          "PDF workers are asking for work again",
          [`A PDF worker asked for work again (checked ${at.toISOString()}).`, "", list].join("\n"),
          false,
        );
        alerted = false;
        return "back";
      }
      return silent ? "silent" : "heard";
    },
  };
}
