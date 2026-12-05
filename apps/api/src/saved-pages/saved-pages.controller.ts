import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import { LIMITS } from "@scripturetips/book";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { ZodPipe } from "../zod-pipe.ts";
import { SavedPagesService, type SavedPageView } from "./saved-pages.service.ts";

const Id = z.uuid();
// The name's length and the design are checked by the service, which says which is wrong.
const Name = z.string();
const Width = z.number().min(LIMITS.width.min).max(LIMITS.width.max);
const Height = z.number().min(LIMITS.height.min).max(LIMITS.height.max);
const NewPage = z
  .object({ name: Name, width: Width, height: Height, design: z.unknown().optional() })
  .strict();
const Changes = z
  .object({
    name: Name.optional(),
    width: Width.optional(),
    height: Height.optional(),
    design: z.unknown().optional(),
  })
  .strict();

/** The user's saved pages (book-designer.md §3.3). Errors come back as codes. */
@Controller("saved-pages")
export class SavedPagesController {
  constructor(
    @Inject(SavedPagesService) private readonly pages: SavedPagesService,
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  /** Every saved page, the one changed last first. */
  @Get()
  async list(@Headers() headers: Record<string, string>): Promise<{ pages: SavedPageView[] }> {
    return this.pages.list(await this.user(headers));
  }

  @Post()
  async create(
    @Headers() headers: Record<string, string>,
    @Body(new ZodPipe(NewPage)) body: z.infer<typeof NewPage>,
  ): Promise<SavedPageView> {
    return this.pages.create(await this.user(headers), body);
  }

  @Patch(":id")
  async change(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(Changes)) body: z.infer<typeof Changes>,
  ): Promise<SavedPageView> {
    // A field left out isn't changed.
    const { name, width, height, design } = body;
    return this.pages.change(await this.user(headers), id, {
      ...(name === undefined ? {} : { name }),
      ...(width === undefined ? {} : { width }),
      ...(height === undefined ? {} : { height }),
      ...(design === undefined ? {} : { design }),
    });
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<void> {
    await this.pages.remove(await this.user(headers), id);
  }

  private user(headers: Record<string, string>): Promise<User> {
    return signedInUser(this.auth, this.db, headers);
  }
}
