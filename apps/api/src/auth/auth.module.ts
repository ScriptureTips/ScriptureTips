import {
  type DynamicModule,
  Inject,
  Module,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { DATABASE, type Database } from "../database.ts";
import {
  type AbuseGuard,
  type CodeRequestTrace,
  clientIp,
  codeRequestTrace,
  createAbuseGuard,
} from "./abuse.ts";
import { AccountController } from "./account.controller.ts";
import { type Auth, createAuth, OWN_PROXIES } from "./auth.ts";
import type { AccountSettings } from "./config.ts";
import { OptOutController } from "./optout.controller.ts";
import {
  AUTH,
  type FastifyReplyLike,
  type FastifyRequestLike,
  fetchHeaders,
  GUARD,
  SETTINGS,
} from "./tokens.ts";

/** Accounts: Better Auth's endpoints under `/api/auth`, and our own under `/api/account`. */
@Module({ controllers: [AccountController, OptOutController] })
export class AuthModule implements OnModuleInit, OnApplicationShutdown {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(SETTINGS) private readonly settings: AccountSettings,
    @Inject(GUARD) private readonly guard: AbuseGuard,
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
  ) {}

  static forSettings(settings: AccountSettings): DynamicModule {
    return {
      module: AuthModule,
      providers: [
        { provide: SETTINGS, useValue: settings },
        {
          provide: GUARD,
          inject: [DATABASE],
          useFactory: (db: Database) =>
            createAbuseGuard({
              db,
              secret: settings.emailHashSecret,
              retentionDays: settings.codeLogRetentionDays,
            }),
        },
        {
          provide: AUTH,
          inject: [DATABASE, GUARD],
          useFactory: (db: Database, guard: AbuseGuard) => createAuth({ ...settings, db, guard }),
        },
      ],
      exports: [AUTH, SETTINGS, GUARD],
    };
  }

  private purgeTimer: NodeJS.Timeout | undefined;

  /**
   * Hands every `/api/auth/*` request to Better Auth, as a Fetch request, and keeps the log of
   * requests for sign-in codes (what each did, from which IP address) and its purge.
   */
  onModuleInit(): void {
    const purge = () =>
      this.guard.purge().catch((e: unknown) => console.error("Purging the code log failed:", e));
    void purge();
    this.purgeTimer = setInterval(purge, 24 * 60 * 60 * 1000);
    this.purgeTimer.unref();
    const fastify = this.adapterHost.httpAdapter.getInstance();
    fastify.route({
      method: ["GET", "POST"],
      url: "/api/auth/*",
      handler: async (request: FastifyRequestLike, reply: FastifyReplyLike) => {
        const headers = fetchHeaders(request.headers);
        const url = new URL(request.url, `http://${headers.get("host") ?? "localhost"}`);
        const isCodeRequest =
          request.method === "POST" && url.pathname === "/api/auth/email-otp/send-verification-otp";
        const trace: CodeRequestTrace | undefined = isCodeRequest ? {} : undefined;
        const handle = () =>
          this.auth.handler(
            new Request(url, {
              method: request.method,
              headers,
              ...(request.method === "POST" && request.body !== undefined
                ? { body: JSON.stringify(request.body) }
                : {}),
            }),
          );
        const response = trace ? await codeRequestTrace.run(trace, handle) : await handle();
        if (trace) await this.logCodeRequest(trace, request, response.status);
        reply.status(response.status);
        response.headers.forEach((value, name) => {
          if (name !== "set-cookie") reply.header(name, value);
        });
        const cookies = response.headers.getSetCookie();
        if (cookies.length > 0) reply.header("set-cookie", cookies);
        return reply.send(response.body ? await response.text() : null);
      },
    });
  }

  /** Records a request for a code, whatever came of it. Never gets in the response's way. */
  private async logCodeRequest(
    trace: CodeRequestTrace,
    request: FastifyRequestLike,
    status: number,
  ): Promise<void> {
    // A refusal before our own checks ran: Better Auth's per-IP limit, or a bad request.
    const outcome =
      trace.outcome ?? (status === 429 ? "rate-limited" : status >= 400 ? "invalid" : "sent");
    trace.logged = this.guard
      .log({
        ip: clientIp(request.headers["x-forwarded-for"], request.ip, OWN_PROXIES),
        emailHash: trace.emailHash ?? null,
        outcome: trace.mailFailed ? "mail-error" : outcome,
      })
      .catch((e: unknown) => {
        console.error("Logging a code request failed:", e);
        return undefined;
      });
    await trace.logged;
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.purgeTimer);
    await this.settings.store.close();
  }
}
