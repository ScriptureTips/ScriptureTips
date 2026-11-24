import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac } from "node:crypto";
import { BlockList, isIP } from "node:net";
import {
  type CODE_REQUEST_OUTCOMES,
  codeRequest,
  emailBlock,
  emailRedeemed,
  eq,
  sql,
} from "@scripturetips/db";
import type { Database } from "../database.ts";

type Outcome = (typeof CODE_REQUEST_OUTCOMES)[number];

/**
 * The address as we compare it, for the keyed hash and the per-address limit: trimmed, lowercase,
 * and without a `+tag` in the part before the `@` (`me+church@example.com` is `me@example.com`, so a
 * tag can't dodge a block or the limit). Dots are kept: only some providers ignore them.
 */
export function normalizeEmail(address: string): string {
  const lower = address.trim().toLowerCase();
  const at = lower.lastIndexOf("@");
  if (at < 1) return lower;
  const local = lower.slice(0, at);
  const plus = local.indexOf("+");
  return `${plus > 0 ? local.slice(0, plus) : local}${lower.slice(at)}`;
}

/** A token or hash: HMAC-SHA256 as base64url, always 43 characters. */
export const HASH_FORMAT = /^[A-Za-z0-9_-]{43}$/;

/** What one request for a code leaves behind while it's handled (see `codeRequestTrace`). */
export interface CodeRequestTrace {
  emailHash?: string;
  outcome?: Outcome;
  /** The email failed to send after we had answered. */
  mailFailed?: boolean;
  /** Set once the request is logged, so a late mail error can still correct its row. */
  logged?: Promise<string | undefined>;
}

/** The trace of the sign-in code request being handled, shared with Better Auth's hooks. */
export const codeRequestTrace = new AsyncLocalStorage<CodeRequestTrace>();

/**
 * Abuse tracing and the blocklist (vision §11): the keyed hash of an address, who asked for codes
 * and when, and who asked us never to email them. Only the hash is stored, never the address.
 */
export function createAbuseGuard(o: { db: Database; secret: string; retentionDays: number }) {
  const { db } = o;
  const hash = (address: string) =>
    createHmac("sha256", o.secret).update(normalizeEmail(address)).digest("base64url");
  return {
    hash,
    retentionDays: o.retentionDays,

    async isBlocked(h: string): Promise<boolean> {
      const rows = await db.select().from(emailBlock).where(eq(emailBlock.hash, h)).limit(1);
      return rows.length > 0;
    },
    /** Blocks the address behind `h`. Safe to repeat. */
    async block(h: string): Promise<void> {
      await db.insert(emailBlock).values({ hash: h }).onConflictDoNothing();
    },
    async unblock(h: string): Promise<void> {
      await db.delete(emailBlock).where(eq(emailBlock.hash, h));
    },

    /** An account exists for the address behind `h`: its opt-out links no longer work. */
    async markRedeemed(h: string): Promise<void> {
      await db.insert(emailRedeemed).values({ hash: h }).onConflictDoNothing();
    },
    async hasRedeemed(h: string): Promise<boolean> {
      const rows = await db.select().from(emailRedeemed).where(eq(emailRedeemed.hash, h)).limit(1);
      return rows.length > 0;
    },

    /** Records one request for a code; returns the row's id. */
    async log(entry: { ip: string | null; emailHash: string | null; outcome: Outcome }) {
      const [row] = await db.insert(codeRequest).values(entry).returning({ id: codeRequest.id });
      return row?.id;
    },
    async setOutcome(id: string, outcome: Outcome): Promise<void> {
      await db.update(codeRequest).set({ outcome }).where(eq(codeRequest.id, id));
    },
    /** Deletes request records older than the retention period. */
    async purge(): Promise<void> {
      await db
        .delete(codeRequest)
        .where(sql`${codeRequest.createdAt} < now() - make_interval(days => ${o.retentionDays})`);
    },
  };
}

export type AbuseGuard = ReturnType<typeof createAbuseGuard>;

/** The page and the one-click endpoint a sign-in email's opt-out links go to. */
export function optOutLinks(baseUrl: string, token: string) {
  const origin = new URL(baseUrl).origin;
  const t = encodeURIComponent(token);
  return { page: `${origin}/email-optout?t=${t}`, endpoint: `${origin}/api/email-optout?t=${t}` };
}

/**
 * The client's address from `x-forwarded-for`: the last address in it that isn't one of our own
 * proxies (the same rule Better Auth is given), or the socket's address without the header.
 */
export function clientIp(
  forwardedFor: string | string[] | undefined,
  remote: string | undefined,
  proxies: readonly string[],
): string | null {
  const list = new BlockList();
  for (const range of proxies) {
    const [address = "", prefix = ""] = range.split("/");
    list.addSubnet(address, Number(prefix), isIP(address) === 6 ? "ipv6" : "ipv4");
  }
  const isOurs = (ip: string) => {
    const kind = isIP(ip);
    return kind === 0 || list.check(ip, kind === 6 ? "ipv6" : "ipv4");
  };
  const header = Array.isArray(forwardedFor) ? forwardedFor.join(",") : (forwardedFor ?? "");
  const chain = header
    .split(",")
    .map((a) => a.trim())
    .filter((a) => isIP(a) !== 0);
  return chain.reverse().find((a) => !isOurs(a)) ?? remote ?? null;
}
