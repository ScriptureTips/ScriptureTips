import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { type AbuseGuard, clientIp, HASH_FORMAT } from "./abuse.ts";
import { OWN_PROXIES } from "./auth.ts";
import type { AccountSettings } from "./config.ts";
import { GUARD, SETTINGS } from "./tokens.ts";

/** Opt-out requests from one IP address in 10 minutes: stops junk hashes filling the table. */
export const OPT_OUTS_PER_IP_PER_10_MINUTES = 30;

interface Reply {
  header(name: string, value: string): unknown;
}

/**
 * "I didn't ask for this" (vision §11): the link in every sign-in email carries a token, the keyed
 * hash of the address, so no account lookup is needed and nobody can make one without the secret.
 * Opening the link blocks the address (the owner's decision; mail programs that prefetch links will
 * sometimes block an address its owner never clicked on, which is why it can be undone). Undoing
 * is a POST, so a link scanner can't do it.
 */
@Controller("email-optout")
export class OptOutController {
  constructor(
    @Inject(GUARD) private readonly guard: AbuseGuard,
    @Inject(SETTINGS) private readonly settings: AccountSettings,
  ) {}

  /** Checks the token's form and the caller's rate, then runs `act` on it. */
  private async withToken(
    token: unknown,
    req: { headers: Record<string, string | string[] | undefined>; ip?: string },
    reply: Reply,
    act: (hash: string) => Promise<void>,
    { allowWithAccount = false } = {},
  ): Promise<{ ok: true }> {
    // The token is in the address: keep it out of referrers, caches and search results.
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-robots-tag", "noindex");
    const ip = clientIp(req.headers["x-forwarded-for"], req.ip, OWN_PROXIES) ?? "unknown";
    const { count } = await this.settings.store.increment(`optout:${ip}`, 10 * 60);
    if (count > OPT_OUTS_PER_IP_PER_10_MINUTES) {
      throw new BadRequestException({ code: "rate-limited" });
    }
    if (typeof token !== "string" || !HASH_FORMAT.test(token)) {
      throw new BadRequestException({ code: "invalid-token" });
    }
    // Someone who signed in has an account: they close it, not this link (which would block an
    // address that is in use). Undoing a block is harmless, so that still works.
    if (!allowWithAccount && (await this.guard.hasRedeemed(token))) {
      throw new ConflictException({ code: "account-exists" });
    }
    await act(token);
    return { ok: true };
  }

  /** Blocks the address behind the token (the page's link). */
  @Get()
  block(
    @Query("t") token: unknown,
    @Req() req: { headers: Record<string, string | string[] | undefined>; ip?: string },
    @Res({ passthrough: true }) reply: Reply,
  ) {
    return this.withToken(token, req, reply, (h) => this.guard.block(h));
  }

  /** Mail programs' one-click unsubscribe (RFC 8058): a POST to the address in the header. */
  @Post()
  @HttpCode(200)
  unsubscribe(
    @Query("t") token: unknown,
    @Req() req: { headers: Record<string, string | string[] | undefined>; ip?: string },
    @Res({ passthrough: true }) reply: Reply,
  ) {
    return this.withToken(token, req, reply, (h) => this.guard.block(h));
  }

  /** "I changed my mind": lets the address be emailed again. */
  @Post("revoke")
  @HttpCode(200)
  revoke(
    @Body() body: { t?: unknown } | undefined,
    @Req() req: { headers: Record<string, string | string[] | undefined>; ip?: string },
    @Res({ passthrough: true }) reply: Reply,
  ) {
    return this.withToken(body?.t, req, reply, (h) => this.guard.unblock(h), {
      allowWithAccount: true,
    });
  }
}
