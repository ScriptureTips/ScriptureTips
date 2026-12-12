import { Controller, Get, Headers, Inject } from "@nestjs/common";
import {
  BINDINGS,
  BOOKLET_SHEETS,
  DEFAULT_BOOKLET_SHEETS,
  DEFAULT_LAYOUT,
  FONTS,
  LAYOUT_LIMITS,
  type LayoutSettings,
  PAPER_SIZES,
  SHEET_PAPER,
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
  /**
   * A saddle-stitched book's booklets: the papers its sheets may be (two pages must fit side by
   * side, landscape; the smallest that fits is the default), and how many sheets each may have.
   * The same papers and sizes are a single leaf's sheet, for the other bindings.
   */
  readonly booklet: {
    readonly papers: typeof PAPER_SIZES;
    readonly sheets: typeof BOOKLET_SHEETS;
    readonly defaultSheets: number;
    /** What a custom paper's sides may be, in mm. */
    readonly paper: typeof SHEET_PAPER;
  };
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
      booklet: {
        papers: PAPER_SIZES,
        sheets: BOOKLET_SHEETS,
        defaultSheets: DEFAULT_BOOKLET_SHEETS,
        paper: SHEET_PAPER,
      },
    };
  }
}
