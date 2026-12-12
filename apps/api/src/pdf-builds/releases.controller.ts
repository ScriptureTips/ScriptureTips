import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
} from "@nestjs/common";
import {
  MAX_INSERT_PAGES,
  PDF_FILES,
  type PdfFile,
  type PreviewChapters,
  type PrintSettings,
} from "@scripturetips/book";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { ZodPipe } from "../zod-pipe.ts";
import { LayoutBody, PrintBody } from "./layout-body.ts";
import {
  type ArrangementBase,
  type ArrangementView,
  type BuildView,
  DECLARATION_VERSION,
  type PreviewKey,
  type PreviewView,
  ReleaseBuildService,
} from "./release-build.service.ts";
import {
  type ContentView,
  type ImportChoices,
  type PageNotes,
  ReleaseContentService,
} from "./release-content.service.ts";
import { ReleasesService, type ReleaseView } from "./releases.service.ts";

const Id = z.uuid();
const Book = z.string().regex(/^[1-4]?[A-Za-z]{2,8}$/);
const Mode = z.enum(["boost", "full"]);
const First = z.enum(["left", "right"]);
const Page = z.coerce.number().int().min(1).max(5000);
const Block = z.coerce.number().int().min(0).max(1000);
const Chapter = z.coerce.number().int().min(0).max(200);
const FileName = z.enum(PDF_FILES);
const PreviewBody = z
  .object({
    settings: LayoutBody,
    /** The settings this tab changed them from. */
    base: LayoutBody,
    book: Book,
    boost: z.boolean(),
    first: First,
  })
  .strict();
/** What the stamp's route says of its answer, of Fastify's reply. */
interface Reply {
  header(name: string, value: string): Reply;
  status(code: number): Reply;
}
const SavePrintBody = z.object({ print: PrintBody, base: PrintBody }).strict();
const ArrangementBody = z
  .object({
    arrangement: z.unknown(),
    base: z
      .object({
        arrangement: z.object({ inserts: z.array(z.unknown()) }).passthrough(),
        built: z.string().nullable(),
      })
      .strict(),
  })
  .strict();
const Name = z.string().trim().min(1).max(80);
const CopyBody = z.object({ name: Name }).strict();
/** A new name for the release (null: none), or for its edition. */
const RenameBody = z.object({ title: Name.optional(), name: Name.nullable().optional() }).strict();
const CollectionBody = z.object({ collection: Id }).strict();
const InsertId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const InsertPage = z.coerce
  .number()
  .int()
  .min(0)
  .max(MAX_INSERT_PAGES - 1);
const ThumbnailPage = z.union([z.literal("back"), InsertPage]);
/** A page made a spread, or one page again: the design converted (checked by the service). */
const SpreadBody = z
  .object({
    spread: z.boolean(),
    base: z.unknown().refine((v) => v !== undefined),
    design: z.unknown(),
  })
  .strict();
/** A picture page's design (checked in packages/book `checkPageDesign`), or null for none. */
const PageBody = z
  .object({ base: z.unknown().refine((v) => v !== undefined), design: z.unknown() })
  .strict();
const NotesBody = z.object({ translation: z.string().min(1).max(100) }).strict();
const PublishBody = z
  .object({
    name: z.string().trim().min(1).max(120),
    /** The declaration wording's version the user accepted. */
    declaration: z.number().int().min(1),
    accepted: z.literal(true),
  })
  .strict();

/**
 * A release of one of the user's editions (book-designer.md §8): its settings, previews and full
 * build while it's a draft, the build's arrangement, publishing it, and its PDFs. Errors come back
 * as codes.
 */
@Controller("releases")
export class ReleasesController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ReleasesService) private readonly releases: ReleasesService,
    @Inject(ReleaseBuildService) private readonly builds: ReleaseBuildService,
    @Inject(ReleaseContentService) private readonly content: ReleaseContentService,
  ) {}

  /** What the release holds, for the build editor's *Content* tool. */
  @Get(":id/content")
  async contentOf(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<ContentView> {
    return this.content.view(await this.user(headers), id);
  }

  /** A book's translator's notes in chapters `from` to `to`, for *Notes on this page*. */
  @Get(":id/content/notes/:book")
  async pageNotes(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("book", new ZodPipe(Book)) book: string,
    @Query("from", new ZodPipe(Chapter)) from: number,
    @Query("to", new ZodPipe(Chapter)) to: number,
  ): Promise<PageNotes> {
    return this.content.pageNotes(await this.user(headers), id, book, from, to);
  }

  /** The user's collections, and the translations with notes, that the release hasn't. */
  @Get(":id/content/imports")
  async importable(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<ImportChoices> {
    return this.content.importable(await this.user(headers), id);
  }

  /** Copies one of the user's collections into a draft. */
  @Post(":id/content/collections")
  @HttpCode(200)
  async importCollection(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(CollectionBody)) body: z.infer<typeof CollectionBody>,
  ): Promise<ContentView> {
    return this.content.importCollection(await this.user(headers), id, body.collection);
  }

  /** Adds another translation's notes to a draft. */
  @Post(":id/content/translator-notes")
  @HttpCode(200)
  async importNotes(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(NotesBody)) body: z.infer<typeof NotesBody>,
  ): Promise<ContentView> {
    return this.content.importNotes(await this.user(headers), id, body.translation);
  }

  /** Every release of the user's editions, by edition (*Bible printing*). */
  @Get()
  async all(@Headers() headers: Record<string, string>): Promise<{ releases: ReleaseView[] }> {
    return { releases: await this.releases.all(await this.user(headers)) };
  }

  /** Renames the release, or its edition. */
  @Patch(":id")
  async rename(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(RenameBody)) body: z.infer<typeof RenameBody>,
  ): Promise<{ release: ReleaseView }> {
    return { release: await this.releases.rename(await this.user(headers), id, body) };
  }

  /** A copy of the release, published or not, named: a new draft (*Make a copy*). */
  @Post(":id/copy")
  async copy(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(CopyBody)) body: z.infer<typeof CopyBody>,
  ): Promise<{ release: ReleaseView }> {
    return { release: await this.releases.copy(await this.user(headers), id, body.name) };
  }

  /**
   * The release's mark, asked for every few seconds by an open editor: unchanged, a 304 with
   * nothing in it. Private to its user and always checked again.
   */
  @Get(":id/stamp")
  async stamp(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Res({ passthrough: true }) reply: Reply,
  ): Promise<{ stamp: string } | undefined> {
    const stamp = await this.builds.stamp(await this.user(headers), id);
    const etag = `"${stamp}"`;
    reply.header("etag", etag).header("cache-control", "private, no-cache");
    if (headers["if-none-match"] !== etag) return { stamp };
    reply.status(304);
    return undefined;
  }

  /** The release, its build, and the publishing declaration's current version. */
  @Get(":id")
  async get(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<{ release: ReleaseView; build: BuildView; declaration: number }> {
    const user = await this.user(headers);
    return {
      release: await this.releases.get(user, id),
      build: await this.builds.view(user, id),
      declaration: DECLARATION_VERSION,
    };
  }

  /**
   * Deletes the release, published or not, with its build, previews and files; its edition goes
   * with its last release.
   */
  @Delete(":id")
  @HttpCode(204)
  async remove(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<void> {
    await this.builds.removeRelease(await this.user(headers), id);
  }

  /** The leaves the last build moved have been seen: told no more, with the arrangement as it is. */
  @Delete(":id/moved")
  @HttpCode(204)
  async seenMoved(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<void> {
    await this.builds.seenMoved(await this.user(headers), id);
  }

  /** Saves the settings on the release and previews a book with them. */
  @Post(":id/previews")
  async preview(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(PreviewBody)) body: z.infer<typeof PreviewBody>,
  ): Promise<{ build: BuildView; preview: PreviewView }> {
    return this.builds.preview(await this.user(headers), id, body);
  }

  @Get(":id/previews/:book/:mode/:first")
  async previewState(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("book", new ZodPipe(Book)) book: string,
    @Param("mode", new ZodPipe(Mode)) mode: "boost" | "full",
    @Param("first", new ZodPipe(First)) first: "left" | "right",
  ): Promise<{ preview: PreviewView }> {
    const key: PreviewKey = { book, boost: mode === "boost", first };
    return { preview: await this.builds.previewState(await this.user(headers), id, key) };
  }

  /** The chapters on each of a preview's page images: null when it hasn't them. */
  @Get(":id/previews/:book/:mode/:first/chapters")
  async previewChapters(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("book", new ZodPipe(Book)) book: string,
    @Param("mode", new ZodPipe(Mode)) mode: "boost" | "full",
    @Param("first", new ZodPipe(First)) first: "left" | "right",
  ): Promise<{ chapters: PreviewChapters | null }> {
    const key: PreviewKey = { book, boost: mode === "boost", first };
    return { chapters: await this.builds.previewChapters(await this.user(headers), id, key) };
  }

  /** A preview's page image, from 1. */
  @Get(":id/previews/:book/:mode/:first/:page")
  // The same address shows other settings' pages once they change: never kept by the browser.
  @Header("Cache-Control", "no-store")
  async previewPage(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("book", new ZodPipe(Book)) book: string,
    @Param("mode", new ZodPipe(Mode)) mode: "boost" | "full",
    @Param("first", new ZodPipe(First)) first: "left" | "right",
    @Param("page", new ZodPipe(Page)) page: number,
  ): Promise<StreamableFile> {
    const key: PreviewKey = { book, boost: mode === "boost", first };
    const file = await this.builds.previewPage(await this.user(headers), id, key, page);
    return new StreamableFile(file.body, { type: file.contentType, length: file.size });
  }

  /**
   * Asks for a block of page images of the build's kept text (`?mirrored=1`: of its mirrored
   * one); says whether it's there.
   */
  @Post(":id/flip/:block")
  @HttpCode(200)
  async flipBlock(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("block", new ZodPipe(Block)) block: number,
    @Query("mirrored") mirrored?: string,
  ): Promise<{ state: "done" | "waiting" | "failed"; error: string | null }> {
    return this.builds.flipBlock(await this.user(headers), id, block, mirrored === "1");
  }

  /**
   * A picture page's thumbnail (`back`: the empty page's): the image, or 204 while the worker
   * makes it. Asked for by its fingerprint (`?v=`, from the arrangement), the image may be kept
   * for good, since another design has another address; nothing else is cached.
   */
  @Get(":id/thumbnails/:insert/:page")
  async thumbnail(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("insert", new ZodPipe(InsertId)) insert: string,
    @Param("page", new ZodPipe(ThumbnailPage)) page: number | "back",
    @Query("v") version: string | undefined,
    @Res({ passthrough: true })
    reply: { status(code: number): unknown; header(name: string, value: string): unknown },
  ): Promise<StreamableFile | undefined> {
    reply.header("Cache-Control", "no-store");
    const made = await this.builds.thumbnail(await this.user(headers), id, insert, page);
    if (made.state === "failed") throw new ConflictException({ code: "thumbnail-failed" });
    if (made.state === "waiting") {
      reply.status(204);
      return undefined;
    }
    if (version === made.hash)
      reply.header("Cache-Control", "private, max-age=31536000, immutable");
    const { body, contentType, size } = made.file;
    return new StreamableFile(body, { type: contentType, length: size });
  }

  /** A page image of the build's kept text, from 1 (`?mirrored=1`: of its mirrored one). */
  @Get(":id/flip/:page")
  // A new build replaces them at the same addresses.
  @Header("Cache-Control", "no-store")
  async flipPage(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("page", new ZodPipe(Page)) page: number,
    @Query("mirrored") mirrored?: string,
  ): Promise<StreamableFile> {
    const file = await this.builds.flipPage(await this.user(headers), id, page, mirrored === "1");
    return new StreamableFile(file.body, { type: file.contentType, length: file.size });
  }

  /** Queues the release's full PDF build with its settings now. */
  @Post(":id/build")
  async build(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<{ build: BuildView }> {
    return { build: await this.builds.build(await this.user(headers), id) };
  }

  /**
   * The build's arrangement (book-designer.md §6.6): the one saved last, its plan, and the text's
   * page map.
   */
  @Get(":id/arrangement")
  async arrangement(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<ArrangementView> {
    return this.builds.arrangement(await this.user(headers), id);
  }

  /**
   * Saves the build's arrangement (checked in packages/book `checkArrangement`); its pages'
   * designs are kept by insert.
   */
  @Put(":id/arrangement")
  async saveArrangement(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(ArrangementBody)) body: z.infer<typeof ArrangementBody>,
  ): Promise<ArrangementView> {
    return this.builds.saveArrangement(
      await this.user(headers),
      id,
      body.arrangement,
      body.base as unknown as ArrangementBase,
    );
  }

  /** Saves the design of the empty page before an insert's pictures, or none. */
  @Put(":id/pages/:insert/back")
  async saveBack(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("insert", new ZodPipe(InsertId)) insert: string,
    @Body(new ZodPipe(PageBody)) body: z.infer<typeof PageBody>,
  ): Promise<ArrangementView> {
    return this.builds.saveBack(
      await this.user(headers),
      id,
      insert,
      body.design ?? null,
      body.base,
    );
  }

  /** Saves one picture page's design (docs/designer.md §9), or none. */
  @Put(":id/pages/:insert/:page")
  async savePage(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("insert", new ZodPipe(InsertId)) insert: string,
    @Param("page", new ZodPipe(InsertPage)) page: number,
    @Body(new ZodPipe(PageBody)) body: z.infer<typeof PageBody>,
  ): Promise<ArrangementView> {
    return this.builds.savePage(
      await this.user(headers),
      id,
      { insert, page },
      body.design ?? null,
      body.base,
    );
  }

  /**
   * Makes a picture page a spread across it and the page after, or one page again (designer.md
   * §5.1): `{spread, design}`, the design converted for its canvas.
   */
  @Put(":id/pages/:insert/:page/spread")
  async setSpread(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("insert", new ZodPipe(InsertId)) insert: string,
    @Param("page", new ZodPipe(InsertPage)) page: number,
    @Body(new ZodPipe(SpreadBody)) body: z.infer<typeof SpreadBody>,
  ): Promise<ArrangementView> {
    return this.builds.setSpread(await this.user(headers), id, { insert, page }, body);
  }

  /** Saves how the release is printed: binding, paper thickness, booklets (no new preview). */
  @Put(":id/print")
  async savePrint(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(SavePrintBody)) body: z.infer<typeof SavePrintBody>,
  ): Promise<{ build: BuildView }> {
    const user = await this.user(headers);
    return { build: await this.builds.savePrint(user, id, body.print, body.base) };
  }

  /** Queues making the build's PDFs again with the arrangement saved last. */
  @Post(":id/arrange")
  async arrange(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<{ build: BuildView }> {
    return { build: await this.builds.arrange(await this.user(headers), id) };
  }

  /** The sizes of the release's PDFs, in bytes. */
  @Get(":id/files")
  async files(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<{ files: Record<PdfFile, number | null> }> {
    return { files: await this.builds.fileSizes(await this.user(headers), id) };
  }

  /** One of the release's PDFs; a draft's print or reading PDF lets it be published. */
  @Get(":id/files/:file")
  async file(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("file", new ZodPipe(FileName)) name: PdfFile,
  ): Promise<StreamableFile> {
    return download(await this.builds.file(await this.user(headers), id, name));
  }

  /** Publishes the draft's build, with a name and the declaration accepted. */
  @Post(":id/publish")
  async publish(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(PublishBody)) body: z.infer<typeof PublishBody>,
  ): Promise<{ release: ReleaseView }> {
    return { release: await this.builds.publish(await this.user(headers), id, body) };
  }

  private user(headers: Record<string, string>): Promise<User> {
    return signedInUser(this.auth, this.db, headers);
  }
}

function download(file: { body: unknown; contentType: string; size: number; name: string }) {
  return new StreamableFile(file.body as ConstructorParameters<typeof StreamableFile>[0], {
    type: file.contentType,
    length: file.size,
    disposition: `attachment; filename="${file.name}"`,
  });
}
