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
import { BINDINGS, LIMITS } from "@scripturetips/book";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { ZodPipe } from "../zod-pipe.ts";
import { EditionsService, type EditionView } from "./editions.service.ts";

const Slug = z.string().regex(/^[a-z0-9]{2,12}$/i);
const EditionId = z.uuid();

const Format = {
  width: z.number().min(LIMITS.width.min).max(LIMITS.width.max),
  height: z.number().min(LIMITS.height.min).max(LIMITS.height.max),
  binding: z.enum(BINDINGS),
  caliper: z.number().min(LIMITS.caliper.min).max(LIMITS.caliper.max),
  color: z.boolean(),
  bleed: z.number().min(LIMITS.bleed.min).max(LIMITS.bleed.max),
};
const Title = z.string().trim().min(1).max(80);
const NewEdition = z.object({ title: Title, ...partial(Format) }).strict();
const EditionChanges = z.object({ title: Title.optional(), ...partial(Format) }).strict();

function partial<T extends Record<string, z.ZodType>>(shape: T) {
  return Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, v.optional()])) as {
    [K in keyof T]: z.ZodOptional<T[K]>;
  };
}

/**
 * The editions of the signed-in user's compilation (book-designer.md §4, §8): the formats its
 * PDFs are built in. Errors come back as codes.
 */
@Controller("compilations/:slug/editions")
export class EditionsController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(EditionsService) private readonly editions: EditionsService,
  ) {}

  @Get()
  async list(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
  ): Promise<{ editions: EditionView[] }> {
    return { editions: await this.editions.list(await this.user(headers), slug) };
  }

  @Post()
  async create(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Body(new ZodPipe(NewEdition)) body: z.infer<typeof NewEdition>,
  ): Promise<{ edition: EditionView }> {
    return { edition: await this.editions.create(await this.user(headers), slug, body) };
  }

  @Patch(":id")
  async update(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(EditionId)) id: string,
    @Body(new ZodPipe(EditionChanges)) body: z.infer<typeof EditionChanges>,
  ): Promise<{ edition: EditionView }> {
    return { edition: await this.editions.update(await this.user(headers), slug, id, body) };
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(EditionId)) id: string,
  ): Promise<void> {
    await this.editions.remove(await this.user(headers), slug, id);
  }

  private user(headers: Record<string, string>): Promise<User> {
    return signedInUser(this.auth, this.db, headers);
  }
}
