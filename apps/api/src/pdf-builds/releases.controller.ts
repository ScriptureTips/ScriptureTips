import { Body, Controller, Get, Headers, Inject, Param, Post, Put } from "@nestjs/common";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { ZodPipe } from "../zod-pipe.ts";
import { LayoutBody } from "./layout-body.ts";
import { type BuildView, PdfBuildsService } from "./pdf-builds.service.ts";
import { ReleasesService, type ReleaseView } from "./releases.service.ts";

const Slug = z.string().regex(/^[a-z0-9]{2,12}$/i);
const Id = z.uuid();

const Release = z.object({ title: z.string().trim().min(1).max(80) }).strict();

const Draft = z
  .object({
    /** The new build's layout; the default one when absent. */
    settings: LayoutBody.optional(),
    /** Books or chapters to print ("Ruth"); the whole release when absent. */
    scope: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .default({});

/**
 * The releases of the signed-in user's edition (book-designer.md §4, §8): numbered copies of its
 * content, each with the builds made of it (a draft is added here, then changed, built and
 * published as any PDF build is). Errors come back as codes.
 */
@Controller("compilations/:slug/editions/:id/releases")
export class ReleasesController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ReleasesService) private readonly releases: ReleasesService,
    @Inject(PdfBuildsService) private readonly builds: PdfBuildsService,
  ) {}

  @Post()
  async create(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(Release)) body: z.infer<typeof Release>,
  ): Promise<{ release: ReleaseView }> {
    const user = await this.user(headers);
    return { release: await this.releases.create(user, slug, id, body.title) };
  }

  @Get(":release")
  async get(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("release", new ZodPipe(Id)) release: string,
  ): Promise<{ release: ReleaseView }> {
    const user = await this.user(headers);
    return { release: await this.releases.get(user, slug, id, release) };
  }

  @Put(":release")
  async rename(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("release", new ZodPipe(Id)) release: string,
    @Body(new ZodPipe(Release)) body: z.infer<typeof Release>,
  ): Promise<{ release: ReleaseView }> {
    const user = await this.user(headers);
    return { release: await this.releases.rename(user, slug, id, release, body.title) };
  }

  @Get(":release/builds")
  async built(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("release", new ZodPipe(Id)) release: string,
  ): Promise<{ builds: BuildView[] }> {
    return { builds: await this.builds.forRelease(await this.user(headers), slug, id, release) };
  }

  /** Adds a draft build of the release; nothing is built yet. */
  @Post(":release/builds")
  async draft(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("release", new ZodPipe(Id)) release: string,
    @Body(new ZodPipe(Draft)) body: z.infer<typeof Draft>,
  ): Promise<{ build: BuildView }> {
    const user = await this.user(headers);
    return { build: await this.builds.draft(user, slug, id, release, body) };
  }

  private user(headers: Record<string, string>): Promise<User> {
    return signedInUser(this.auth, this.db, headers);
  }
}
