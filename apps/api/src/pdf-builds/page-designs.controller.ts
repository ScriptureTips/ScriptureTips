import { Controller, Get, Headers, Inject } from "@nestjs/common";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { CheckpointsService } from "./checkpoints.service.ts";

/**
 * The page designs of all the signed-in user's releases (docs/designer.md §9), to find one to copy
 * into the release being edited (`POST /api/releases/{id}/page-designs`). Errors come back as codes.
 */
@Controller("page-designs")
export class PageDesignsController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CheckpointsService) private readonly checkpoints: CheckpointsService,
  ) {}

  @Get()
  async all(@Headers() headers: Record<string, string>) {
    return { releases: await this.checkpoints.allPageDesigns(await this.user(headers)) };
  }

  private user(headers: Record<string, string>): Promise<User> {
    return signedInUser(this.auth, this.db, headers);
  }
}
