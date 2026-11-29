import { type Database, pdfWorker } from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Mailer } from "../auth/mailer.ts";
import { watchSettings, workerWatch } from "./watch.ts";

let db: Database;
let drop: () => Promise<void>;
const sent: { to: string; subject: string; headers?: Record<string, string> }[] = [];
const mailer: Mailer = {
  async send(message) {
    sent.push(message);
  },
};
const NOW = new Date("2026-11-30T00:00:00Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
const settings = { silenceMinutes: 15, to: "webmaster@example.com" };
const watch = () =>
  workerWatch(
    db,
    mailer,
    settings,
    () => {},
    () => NOW,
  );

beforeAll(async () => {
  ({ db, drop } = await testDatabase());
});
afterAll(async () => {
  await drop();
});
beforeEach(async () => {
  sent.length = 0;
  await db.delete(pdfWorker);
});

const worker = (name: string, lastSeenAt: Date | null, revokedAt: Date | null = null) =>
  db.insert(pdfWorker).values({ name, tokenId: crypto.randomUUID(), lastSeenAt, revokedAt });

describe("book-designer.md §9: the PDF workers' watch", () => {
  it("expects nothing when no worker is registered, or only revoked ones", async () => {
    expect(await watch().check()).toBe("none");
    await worker("old", minutesAgo(600), minutesAgo(500));
    expect(await watch().check()).toBe("none");
    expect(sent).toEqual([]);
  });

  it("stays quiet while any worker is taking jobs, even if another has stopped", async () => {
    await worker("asleep", minutesAgo(120));
    await worker("awake", minutesAgo(1));
    expect(await watch().check()).toBe("heard");
    expect(sent).toEqual([]);
  });

  it("alerts once when no worker has asked for 15 minutes, then says when one is back", async () => {
    await worker("a", minutesAgo(16));
    await worker("b", null);
    const w = watch();
    expect(await w.check()).toBe("alerted");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: "webmaster@example.com",
      subject: "CRITICAL: no PDF worker has asked for work in 15 minutes",
      headers: { "X-Priority": "1", Importance: "high" },
    });
    // Once for each silence.
    expect(await w.check()).toBe("silent");
    expect(sent).toHaveLength(1);
    await db.update(pdfWorker).set({ lastSeenAt: minutesAgo(0) });
    expect(await w.check()).toBe("back");
    expect(sent[1]?.subject).toBe("PDF workers are asking for work again");
  });

  it("only logs without an address", async () => {
    await worker("a", minutesAgo(30));
    const lines: string[] = [];
    const w = workerWatch(
      db,
      mailer,
      { ...settings, to: null },
      (l) => lines.push(l),
      () => NOW,
    );
    expect(await w.check()).toBe("alerted");
    expect(sent).toEqual([]);
    expect(lines[0]).toContain("CRITICAL");
  });

  it("reads its settings from the environment", () => {
    expect(watchSettings({})).toEqual({ silenceMinutes: 15, to: null });
    expect(watchSettings({ WORKER_SILENCE_MINUTES: "5", ALERT_EMAIL: " w@x.nz " })).toEqual({
      silenceMinutes: 5,
      to: "w@x.nz",
    });
    expect(() => watchSettings({ WORKER_SILENCE_MINUTES: "0" })).toThrow();
  });
});
