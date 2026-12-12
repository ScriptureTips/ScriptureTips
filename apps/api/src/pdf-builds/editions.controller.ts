import { Body, Controller, Get, Headers, Inject, Param, Post } from "@nestjs/common";
import { BINDINGS } from "@scripturetips/book";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { ZodPipe } from "../zod-pipe.ts";
import { type CompilationChoice, CompilationSizesService } from "./compilation-sizes.service.ts";
import { EditionsService, type EditionView } from "./editions.service.ts";
import { ReleasesService, type ReleaseView } from "./releases.service.ts";

const Id = z.uuid();
const Slug = z.string().regex(/^[a-z0-9]{2,12}$/i);
const Title = z.string().trim().min(1).max(80);
const Page = z.object({ width: z.number(), height: z.number() }).strict();
/** The binding is chosen when the release is made (book-designer.md §8): perfect unless said. */
const NewEdition = z
  .object({ compilation: Slug, title: Title, page: Page, binding: z.enum(BINDINGS).optional() })
  .strict();

/**
 * The signed-in user's editions (book-designer.md §8): making one from a compilation, which makes
 * its first release, and its releases. Renaming and deleting are the releases' own
 * (`ReleasesController`). Every route needs a handle. Errors come back as codes.
 */
@Controller("editions")
export class EditionsController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(EditionsService) private readonly editions: EditionsService,
    @Inject(CompilationSizesService) private readonly sizes: CompilationSizesService,
    @Inject(ReleasesService) private readonly releases: ReleasesService,
  ) {}

  @Get()
  async list(@Headers() headers: Record<string, string>): Promise<{ editions: EditionView[] }> {
    return { editions: await this.editions.list(await this.user(headers)) };
  }

  /** The compilations an edition can be made from, with their sizes (*Choose compilation*). */
  @Get("compilations")
  async compilations(
    @Headers() headers: Record<string, string>,
  ): Promise<{ compilations: CompilationChoice[] }> {
    return { compilations: await this.sizes.list(await this.user(headers)) };
  }

  /**
   * A new edition with its first release, on the paper size chosen: a copy of the compilation's
   * text now, checked against its licenses. Neither is made if the release is refused.
   */
  @Post()
  async create(
    @Headers() headers: Record<string, string>,
    @Body(new ZodPipe(NewEdition)) body: z.infer<typeof NewEdition>,
  ): Promise<{ edition: EditionView; release: ReleaseView }> {
    return this.releases.createEdition(await this.user(headers), body);
  }

  @Get(":id")
  async get(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<{ edition: EditionView }> {
    return { edition: await this.editions.get(await this.user(headers), id) };
  }

  /** Its releases: published ones by version, newest first, then drafts. */
  @Get(":id/releases")
  async releaseList(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<{ releases: ReleaseView[] }> {
    return { releases: await this.releases.list(await this.user(headers), id) };
  }

  private user(headers: Record<string, string>): Promise<User> {
    return signedInUser(this.auth, this.db, headers);
  }
}
