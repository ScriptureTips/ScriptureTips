import type { Database } from "@scripturetips/db";
import { authAccount, eq, session, user, verification } from "@scripturetips/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins/email-otp";
import { type AbuseGuard, codeRequestTrace, optOutLinks } from "./abuse.ts";
import type { BotCheck } from "./bot-check.ts";
import type { Mailer } from "./mailer.ts";
import { signInEmail } from "./messages.ts";
import type { KeyStore } from "./store.ts";

/** Sign-in codes: 6 digits, valid for 10 minutes, 3 attempts each (vision §11, Decided). */
export const CODE = { length: 6, minutes: 10, attempts: 3 } as const;

/** Most codes sent to one address in an hour, whoever asks: stops an inbox being flooded. */
export const CODES_PER_ADDRESS_PER_HOUR = 5;

/** Most code requests from one IP address in an hour. Generous: a church's wifi is one address. */
export const CODE_REQUESTS_PER_IP_PER_HOUR = 60;

/** Most sign-in attempts (a code entered) from one IP address in 10 minutes. */
export const SIGN_INS_PER_IP_PER_10_MINUTES = 20;

/**
 * Our own proxies' addresses: private networks (Docker's, the host's). The client is the last
 * address in `x-forwarded-for` that isn't one of these. Without them, a header that has passed
 * through more than one of our proxies (Caddy, then the web app) names no client, and every
 * request shares one rate limit.
 */
export const OWN_PROXIES = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "127.0.0.0/8",
  "fc00::/7",
  "::1/128",
] as const;

export interface AuthOptions {
  db: Database;
  mailer: Mailer;
  store: KeyStore;
  botCheck: BotCheck;
  guard: AbuseGuard;
  /** Signs session cookies: `AUTH_SECRET`. */
  secret: string;
  /** The web app's origin, where users sign in (`AUTH_URL`). */
  baseUrl: string;
  /** Other origins the web app is served on (`TRUSTED_ORIGINS`). */
  trustedOrigins: readonly string[];
}

/**
 * Accounts on Better Auth: sign-in with a one-time email code and no passwords. A new address
 * becomes an account on its first sign-in. Asking for a code takes a solved bot check
 * (`x-bot-check` header) and is rate limited per address and per IP.
 */
export function createAuth(o: AuthOptions) {
  return betterAuth({
    appName: "ScriptureTips",
    baseURL: o.baseUrl,
    basePath: "/api/auth",
    secret: o.secret,
    trustedOrigins: [...o.trustedOrigins],
    database: drizzleAdapter(o.db, {
      provider: "pg",
      schema: { user, session, account: authAccount, verification },
    }),
    advanced: {
      // PostgreSQL makes UUIDv7 keys (domain-model §1.1).
      database: { generateId: false },
      // Requests reach the API through the web app's proxy (and the site's, before it).
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"], trustedProxies: [...OWN_PROXIES] },
    },
    user: {
      additionalFields: {
        handle: { type: "string", required: false, input: false },
        locale: { type: "string", required: false, input: false },
        trustLevel: { type: "number", required: false, input: false },
      },
    },
    // A month, renewed daily while in use, so sign-in emails stay few.
    session: { expiresIn: 30 * 24 * 60 * 60, updateAge: 24 * 60 * 60 },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customStorage: {
        consume: async (key, { window, max }) => {
          const { count, expiresIn } = await o.store.increment(`rate:${key}`, window);
          return count <= max
            ? { allowed: true, retryAfter: null }
            : { allowed: false, retryAfter: expiresIn };
        },
      },
      customRules: {
        "/email-otp/send-verification-otp": { window: 60 * 60, max: CODE_REQUESTS_PER_IP_PER_HOUR },
        "/sign-in/email-otp": { window: 10 * 60, max: SIGN_INS_PER_IP_PER_10_MINUTES },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/email-otp/send-verification-otp") return;
        const trace = codeRequestTrace.getStore();
        const fail = (outcome: "bot-check-failed" | "rate-limited") => {
          if (trace) trace.outcome = outcome;
        };
        const email = String((ctx.body as { email?: unknown } | undefined)?.email ?? "");
        const emailHash = o.guard.hash(email);
        if (trace) trace.emailHash = emailHash;
        if (!(await o.botCheck.verify(ctx.headers?.get("x-bot-check") ?? undefined))) {
          fail("bot-check-failed");
          throw new APIError("FORBIDDEN", {
            code: "BOT_CHECK_FAILED",
            message: "Bot check failed",
          });
        }
        // By the normalized address (the hash), so `+tag` spellings share one limit.
        const { count } = await o.store.increment(`codes:${emailHash}`, 60 * 60);
        if (count > CODES_PER_ADDRESS_PER_HOUR) {
          fail("rate-limited");
          throw new APIError("TOO_MANY_REQUESTS", {
            code: "TOO_MANY_CODES",
            message: "Too many codes",
          });
        }
      }),
      // Redeeming a code makes an account of the address: the links in its sign-in emails stop
      // working (they would block an address that now has an account).
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-in/email-otp") return;
        const email = ctx.context.newSession?.user.email;
        if (!email) return;
        try {
          await o.guard.markRedeemed(o.guard.hash(email));
        } catch (e) {
          console.error("Marking an address as having an account failed:", e);
        }
      }),
    },
    plugins: [
      emailOTP({
        otpLength: CODE.length,
        expiresIn: CODE.minutes * 60,
        allowedAttempts: CODE.attempts,
        storeOTP: "hashed",
        rateLimit: { window: 60 * 60, max: CODE_REQUESTS_PER_IP_PER_HOUR },
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (type !== "sign-in") return;
          const trace = codeRequestTrace.getStore();
          const emailHash = o.guard.hash(email);
          // Looked up for every address, so the answer takes as long either way. Someone who
          // asked never to be emailed gets the same reply as everyone, and no email.
          if (await o.guard.isBlocked(emailHash)) {
            if (trace) trace.outcome = "blocked";
            return;
          }
          if (trace) trace.outcome = "sent";
          // An address with an account asked for this email by signing in: no opt-out footer.
          const registered =
            (
              await o.db
                .select({ id: user.id })
                .from(user)
                .where(eq(user.email, email.trim().toLowerCase()))
                .limit(1)
            ).length > 0;
          // Not awaited, so the response time doesn't reveal anything about the address.
          o.mailer
            .send({
              to: email,
              ...signInEmail(
                otp,
                CODE.minutes,
                registered ? null : optOutLinks(o.baseUrl, emailHash),
              ),
            })
            .catch((e: unknown) => {
              console.error("Sign-in email failed:", e);
              if (!trace) return;
              trace.mailFailed = true;
              // Already logged as sent: correct the row.
              void trace.logged?.then(async (id) => {
                if (id) await o.guard.setOutcome(id, "mail-error");
              });
            });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
