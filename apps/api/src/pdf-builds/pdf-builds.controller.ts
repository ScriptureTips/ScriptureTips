import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  StreamableFile,
} from "@nestjs/common";
import { BUILD_FILES, type BuildFile } from "@scripturetips/book";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { ZodPipe } from "../zod-pipe.ts";
import { LayoutBody } from "./layout-body.ts";
import { type BuildView, PdfBuildsService } from "./pdf-builds.service.ts";

const Slug = z.string().regex(/^[a-z0-9]{2,12}$/i);
const BuildId = z.uuid();
const FileName = z.enum(Object.keys(BUILD_FILES) as [BuildFile, ...BuildFile[]]);

const NewBuild = z
  .object({
    /** Books or chapters to build ("Ruth"); the whole compilation when absent. */
    scope: z.string().trim().min(1).max(200).optional(),
    /** The edition to build in; the compilation's first when absent. */
    edition: z.uuid().optional(),
  })
  .strict();

const Change = z.object({ settings: LayoutBody }).strict();

/**
 * PDF builds of the signed-in user's compilation (book-designer.md §8, §9): request one of it as
 * it is, follow it, run it again; change, build and publish a release's build (added under its
 * release, `ReleasesController`); delete a build, and download its files (the PDFs, `book.json`
 * and the Typst sources). Errors come back as codes.
 */
@Controller("compilations/:slug/pdf-builds")
export class PdfBuildsController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(PdfBuildsService) private readonly builds: PdfBuildsService,
  ) {}

  @Get()
  async list(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
  ): Promise<{ builds: BuildView[] }> {
    return { builds: await this.builds.list(await this.user(headers), slug) };
  }

  @Post()
  async request(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Body(new ZodPipe(NewBuild)) body: z.infer<typeof NewBuild>,
  ): Promise<{ build: BuildView }> {
    return { build: await this.builds.request(await this.user(headers), slug, body) };
  }

  /**
   * Builds a past build again from the files it kept: as a new one, but a release's in its own
   * place.
   */
  @Post(":id/rerun")
  async rerun(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(BuildId)) id: string,
  ): Promise<{ build: BuildView }> {
    return { build: await this.builds.rerun(await this.user(headers), slug, id) };
  }

  /** Changes a release's draft's layout. */
  @Put(":id")
  async change(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(BuildId)) id: string,
    @Body(new ZodPipe(Change)) body: z.infer<typeof Change>,
  ): Promise<{ build: BuildView }> {
    return {
      build: await this.builds.change(await this.user(headers), slug, id, body.settings),
    };
  }

  /** Builds a release's build in its own place. */
  @Post(":id/build")
  async build(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(BuildId)) id: string,
  ): Promise<{ build: BuildView }> {
    return { build: await this.builds.build(await this.user(headers), slug, id) };
  }

  /** Locks and numbers a release's draft. */
  @Post(":id/publish")
  async publish(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(BuildId)) id: string,
  ): Promise<{ build: BuildView }> {
    return { build: await this.builds.publish(await this.user(headers), slug, id) };
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(BuildId)) id: string,
  ): Promise<void> {
    await this.builds.remove(await this.user(headers), slug, id);
  }

  @Get(":id/:file")
  async file(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(BuildId)) id: string,
    @Param("file", new ZodPipe(FileName)) name: BuildFile,
  ): Promise<StreamableFile> {
    const file = await this.builds.file(await this.user(headers), slug, id, name);
    return new StreamableFile(file.body, {
      type: file.contentType,
      length: file.size,
      disposition: `attachment; filename="${file.name}"`,
    });
  }

  private user(headers: Record<string, string>): Promise<User> {
    return signedInUser(this.auth, this.db, headers);
  }
}
