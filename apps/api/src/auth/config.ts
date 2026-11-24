import { type BotCheck, botCheck } from "./bot-check.ts";
import { type Mailer, smtpMailer } from "./mailer.ts";
import { type KeyStore, valkeyStore } from "./store.ts";

/** What accounts need besides the database. Tests pass their own (a memory store, a mail list). */
export interface AccountSettings {
  store: KeyStore;
  mailer: Mailer;
  botCheck: BotCheck;
  secret: string;
  baseUrl: string;
  trustedOrigins: readonly string[];
  /** Keys the hash of an email address (`EMAIL_HASH_SECRET`), apart from `secret`. */
  emailHashSecret: string;
  /** Days a sign-in code request is kept (`CODE_LOG_RETENTION_DAYS`). */
  codeLogRetentionDays: number;
}

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} isn't set (compose.yaml sets it for development)`);
  return value;
};

/**
 * From the environment: `AUTH_SECRET`, `AUTH_URL` (the web app's origin), `TRUSTED_ORIGINS`
 * (comma-separated), `VALKEY_URL`, `SMTP_URL`, `MAIL_FROM`, `EMAIL_HASH_SECRET` (at least 32
 * characters, apart from `AUTH_SECRET`), `CODE_LOG_RETENTION_DAYS` (optional, 90) and
 * `BOT_CHECK_COST` (PBKDF2 iterations per guess; optional).
 */
export function accountSettingsFromEnv(): AccountSettings {
  const secret = required("AUTH_SECRET");
  const store = valkeyStore(required("VALKEY_URL"));
  const cost = process.env["BOT_CHECK_COST"];
  const emailHashSecret = required("EMAIL_HASH_SECRET");
  if (emailHashSecret.length < 32)
    throw new Error("EMAIL_HASH_SECRET must be at least 32 characters");
  const days = Number(process.env["CODE_LOG_RETENTION_DAYS"] ?? 90);
  if (!Number.isInteger(days) || days < 1) {
    throw new Error("CODE_LOG_RETENTION_DAYS must be a whole number of days, 1 or more");
  }
  return {
    store,
    mailer: smtpMailer(required("SMTP_URL"), required("MAIL_FROM")),
    botCheck: botCheck({ secret, store, ...(cost ? { cost: Number(cost) } : {}) }),
    secret,
    baseUrl: required("AUTH_URL"),
    trustedOrigins: (process.env["TRUSTED_ORIGINS"] ?? "").split(",").filter(Boolean),
    emailHashSecret,
    codeLogRetentionDays: days,
  };
}
