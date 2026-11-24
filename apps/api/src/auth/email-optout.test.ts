import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { codeRequest, emailBlock, sql } from "@scripturetips/db";
import { testDatabase } from "@scripturetips/db/test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { testBuilds } from "../pdf-builds/test-support.ts";
import { type AbuseGuard, HASH_FORMAT, normalizeEmail } from "./abuse.ts";
import { OPT_OUTS_PER_IP_PER_10_MINUTES } from "./optout.controller.ts";
import { signIn, solve, testAccounts } from "./test-support.ts";
import { GUARD } from "./tokens.ts";

let app: NestFastifyApplication;
let db: Awaited<ReturnType<typeof testDatabase>>["db"];
let drop: () => Promise<void>;
let guard: AbuseGuard;
let sent: ReturnType<typeof testAccounts>["sent"];
let mailBroken = false;

beforeAll(async () => {
  let url: string;
  ({ db, url, drop } = await testDatabase());
  const accounts = testAccounts();
  sent = accounts.sent;
  const send = accounts.settings.mailer.send;
  accounts.settings.mailer = {
    send: async (message) => {
      if (mailBroken) throw new Error("SES says no");
      await send(message);
    },
  };
  app = await createApp({
    databaseUrl: url,
    accounts: accounts.settings,
    builds: testBuilds().settings,
  });
  await app.init();
  guard = app.get<AbuseGuard>(GUARD, { strict: false });
});

afterAll(async () => {
  await app.close();
  await drop();
});

/** A client address behind our own proxies, as in production. */
const from = (client: string) => ({ "x-forwarded-for": `${client}, 172.18.0.5, 10.0.0.7` });

const askForCode = async (email: string, ip: string, check?: string) =>
  app.inject({
    method: "POST",
    url: "/api/auth/email-otp/send-verification-otp",
    payload: { email, type: "sign-in" },
    headers: {
      ...from(ip),
      "x-bot-check":
        check ??
        (await solve((await app.inject({ method: "GET", url: "/api/account/bot-check" })).json())),
    },
  });

const mailTo = (email: string) => sent.filter((m) => m.to === email);

const tokenIn = (text: string) => /\/email-optout\?t=([A-Za-z0-9_-]{43})(?:\s|$)/.exec(text)?.[1];

const logFor = async (email: string) =>
  (await db.select().from(codeRequest)).filter((r) => r.emailHash === guard.hash(email));

describe("vision §11: normalizing addresses", () => {
  it("trims, lowercases and drops a +tag, but keeps dots", () => {
    expect(normalizeEmail("  Me+Church@Example.COM ")).toBe("me@example.com");
    expect(normalizeEmail("a.b@example.com")).toBe("a.b@example.com");
    expect(normalizeEmail("+odd@example.com")).toBe("+odd@example.com");
  });

  it("makes one keyed hash for every spelling, and a different one for another address", () => {
    expect(guard.hash("Me+x@example.com")).toBe(guard.hash("me@example.com"));
    expect(guard.hash("me@example.com")).not.toBe(guard.hash("you@example.com"));
    expect(guard.hash("me@example.com")).toMatch(HASH_FORMAT);
  });
});

describe("vision §11: the log of requests for sign-in codes", () => {
  it("records a sent code with the client's IP and the address's hash, never the address", async () => {
    const email = "logged@example.com";
    expect((await askForCode(email, "198.51.100.10")).statusCode).toBe(200);
    const rows = await logFor(email);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: "sent", ip: "198.51.100.10" });
    expect(JSON.stringify(await db.select().from(codeRequest))).not.toContain("logged@");
  });

  it("records refused requests too: bot check, per-address limit and bad address", async () => {
    const email = "refused@example.com";
    const none = await app.inject({
      method: "POST",
      url: "/api/auth/email-otp/send-verification-otp",
      payload: { email, type: "sign-in" },
      headers: from("198.51.100.11"),
    });
    expect(none.statusCode).toBe(403);
    expect((await logFor(email)).map((r) => r.outcome)).toEqual(["bot-check-failed"]);

    for (let i = 0; i < 5; i++) await askForCode(email, "198.51.100.11");
    expect((await askForCode(email, "198.51.100.11")).statusCode).toBe(429);
    expect((await logFor(email)).map((r) => r.outcome).sort()).toEqual([
      "bot-check-failed",
      "rate-limited",
      "sent",
      "sent",
      "sent",
      "sent",
      "sent",
    ]);

    const bad = await askForCode("not-an-address", "198.51.100.11");
    expect(bad.statusCode).toBe(400);
    const invalid = (await db.select().from(codeRequest)).filter((r) => r.outcome === "invalid");
    expect(invalid).toHaveLength(1);
  });

  it("counts +tag spellings of an address against one limit", async () => {
    for (let i = 0; i < 5; i++) await askForCode(`tag+${i}@example.com`, "198.51.100.12");
    expect((await askForCode("tag@example.com", "198.51.100.12")).statusCode).toBe(429);
  });

  it("marks a request mail-error when the email fails after the reply", async () => {
    mailBroken = true;
    try {
      const email = "broken@example.com";
      expect((await askForCode(email, "198.51.100.13")).statusCode).toBe(200);
      await new Promise((r) => setTimeout(r, 100));
      expect((await logFor(email)).map((r) => r.outcome)).toEqual(["mail-error"]);
    } finally {
      mailBroken = false;
    }
  });

  it("is purged after the retention period, and only then", async () => {
    await db.insert(codeRequest).values({
      ip: "203.0.113.9",
      emailHash: "old",
      outcome: "sent",
      createdAt: sql`now() - interval '91 days'`,
    });
    await db.insert(codeRequest).values({
      ip: "203.0.113.9",
      emailHash: "recent",
      outcome: "sent",
      createdAt: sql`now() - interval '89 days'`,
    });
    await guard.purge();
    const kept = (await db.select().from(codeRequest)).map((r) => r.emailHash);
    expect(kept).toContain("recent");
    expect(kept).not.toContain("old");
  });
});

describe('vision §11: "didn\'t ask for this"', () => {
  it("puts a link and one-click unsubscribe headers in every sign-in email", async () => {
    const email = "footer@example.com";
    await askForCode(email, "198.51.100.20");
    const mail = mailTo(email)[0];
    expect(mail?.text).toContain("Didn't ask for this?");
    const token = tokenIn(mail?.text ?? "");
    expect(token).toBe(guard.hash(email));
    expect(mail?.text).toContain(`http://localhost:3000/email-optout?t=${token}`);
    expect(mail?.headers).toEqual({
      "List-Unsubscribe": `<http://localhost:3000/api/email-optout?t=${token}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });

  it("blocks the address from the link, quietly: the same reply, no email, logged as blocked", async () => {
    const email = "stop-me@example.com";
    const first = await askForCode(email, "198.51.100.21");
    const token = tokenIn(mailTo(email)[0]?.text ?? "");

    const opened = await app.inject({
      method: "GET",
      url: `/api/email-optout?t=${token}`,
      headers: from("198.51.100.22"),
    });
    expect(opened.statusCode).toBe(200);
    expect(opened.headers["cache-control"]).toBe("no-store");
    expect(opened.headers["referrer-policy"]).toBe("no-referrer");
    expect(opened.headers["x-robots-tag"]).toBe("noindex");
    // Opening it again changes nothing.
    expect(
      (await app.inject({ method: "GET", url: `/api/email-optout?t=${token}` })).statusCode,
    ).toBe(200);
    expect(await db.select().from(emailBlock)).toHaveLength(1);

    // Any spelling of the address is silent, and looks like a normal send.
    for (const spelling of [email, "Stop-Me+again@Example.com"]) {
      const again = await askForCode(spelling, "198.51.100.23");
      expect(again.statusCode).toBe(first.statusCode);
      expect(again.body).toBe(first.body);
    }
    expect(mailTo(email)).toHaveLength(1);
    expect(mailTo("Stop-Me+again@Example.com")).toHaveLength(0);
    expect((await logFor(email)).map((r) => r.outcome)).toEqual(["sent", "blocked", "blocked"]);
  });

  it("lets the address be emailed again after a revoke, which only a POST can do", async () => {
    const email = "changed-mind@example.com";
    await askForCode(email, "198.51.100.24");
    const token = tokenIn(mailTo(email)[0]?.text ?? "");
    await app.inject({ method: "GET", url: `/api/email-optout?t=${token}` });
    await askForCode(email, "198.51.100.24");
    expect(mailTo(email)).toHaveLength(1);

    // A scanner that opens addresses can't undo it.
    const get = await app.inject({ method: "GET", url: "/api/email-optout/revoke" });
    expect(get.statusCode).toBeGreaterThanOrEqual(400);
    expect(await guard.isBlocked(guard.hash(email))).toBe(true);

    const revoked = await app.inject({
      method: "POST",
      url: "/api/email-optout/revoke",
      payload: { t: token },
    });
    expect(revoked.statusCode).toBe(200);
    await askForCode(email, "198.51.100.24");
    expect(mailTo(email)).toHaveLength(2);
  });

  it("blocks on a mail program's one-click POST, with its form body", async () => {
    const email = "one-click@example.com";
    await askForCode(email, "198.51.100.25");
    const token = tokenIn(mailTo(email)[0]?.text ?? "");
    const res = await app.inject({
      method: "POST",
      url: `/api/email-optout?t=${token}`,
      payload: "List-Unsubscribe=One-Click",
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect(res.statusCode).toBe(200);
    expect(await guard.isBlocked(guard.hash(email))).toBe(true);
  });

  it("stops working once a code is redeemed: the person closes their account instead", async () => {
    const email = "has-account@example.com";
    await askForCode(email, "198.51.100.26");
    const early = tokenIn(mailTo(email)[0]?.text ?? "");
    await signIn(app, sent, email);

    // The link from before signing in no longer blocks, by GET or by a mail program's POST.
    for (const method of ["GET", "POST"] as const) {
      const res = await app.inject({ method, url: `/api/email-optout?t=${early}` });
      expect(res.statusCode, method).toBe(409);
      expect(res.json()).toMatchObject({ code: "account-exists" });
    }
    expect(await guard.isBlocked(guard.hash(email))).toBe(false);
    // Another address is unaffected.
    expect(await guard.hasRedeemed(guard.hash("someone-else@example.com"))).toBe(false);
  });

  it("leaves the footer and unsubscribe headers out for an address that has an account", async () => {
    const email = "registered@example.com";
    await askForCode(email, "198.51.100.27");
    expect(mailTo(email)[0]?.text).toContain("Didn't ask for this?");
    await signIn(app, sent, email);
    await askForCode(email, "198.51.100.27");
    const later = mailTo(email).at(-1);
    expect(later?.text).not.toContain("Didn't ask for this?");
    expect(later?.text).not.toContain("email-optout");
    expect(later?.headers ?? {}).toEqual({});
    // Someone with no account still gets them.
    await askForCode("unregistered@example.com", "198.51.100.27");
    expect(mailTo("unregistered@example.com")[0]?.headers?.["List-Unsubscribe"]).toBeDefined();
  });

  it("refuses anything that isn't a token of exactly the right form", async () => {
    for (const t of ["", "short", `${"a".repeat(42)}!`, "a".repeat(44), "a".repeat(43) + "%0a"]) {
      const res = await app.inject({
        method: "GET",
        url: `/api/email-optout?t=${encodeURIComponent(t)}`,
      });
      expect(res.statusCode, t).toBe(400);
      expect(res.json()).toMatchObject({ code: "invalid-token" });
    }
    expect((await app.inject({ method: "GET", url: "/api/email-optout" })).statusCode).toBe(400);
  });

  it("limits opt-outs per client address, so junk hashes can't fill the table", async () => {
    const junk = (i: number) =>
      app.inject({
        method: "GET",
        url: `/api/email-optout?t=${String(i).padStart(43, "x")}`,
        headers: from("198.51.100.30"),
      });
    for (let i = 0; i < OPT_OUTS_PER_IP_PER_10_MINUTES; i++)
      expect((await junk(i)).statusCode).toBe(200);
    const over = await junk(999);
    expect(over.statusCode).toBe(400);
    expect(over.json()).toMatchObject({ code: "rate-limited" });
  });
});
