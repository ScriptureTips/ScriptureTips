import { Controller, Get, Headers, Inject } from "@nestjs/common";
import {
  BINDINGS,
  DEFAULT_LAYOUT,
  FONTS,
  LAYOUT_LIMITS,
  type LayoutSettings,
  TRIM_PRESETS,
} from "@scripturetips/book";
import type { Auth } from "../auth/auth.ts";
import { signedInUser } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";

/** What a build's layout form offers: the choices, their limits and a new build's settings. */
export interface LayoutOptions {
  readonly presets: typeof TRIM_PRESETS;
  readonly bindings: typeof BINDINGS;
  readonly fonts: typeof FONTS;
  readonly limits: typeof LAYOUT_LIMITS;
  readonly defaults: LayoutSettings;
}

@Controller("layout-options")
export class LayoutOptionsController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  @Get()
  async options(@Headers() headers: Record<string, string>): Promise<LayoutOptions> {
    await signedInUser(this.auth, this.db, headers);
    return {
      presets: TRIM_PRESETS,
      bindings: BINDINGS,
      fonts: FONTS,
      limits: LAYOUT_LIMITS,
      defaults: DEFAULT_LAYOUT,
    };
  }
}
