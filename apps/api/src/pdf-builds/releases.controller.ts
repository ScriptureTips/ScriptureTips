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
  Put,
  Query,
  StreamableFile,
} from "@nestjs/common";
import {
  PDF_FILES,
  type PdfFile,
  type PreviewChapters,
  type PreviewJob,
  type PrintSettings,
} from "@scripturetips/book";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { ZodPipe } from "../zod-pipe.ts";
import {
  type ArrangementView,
  CheckpointsService,
  type CheckpointView,
  DECLARATION_VERSION,
  type PreviewView,
} from "./checkpoints.service.ts";
import { LayoutBody, PrintBody } from "./layout-body.ts";
import type { PageDesignView } from "./page-designs.ts";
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
  .object({ settings: LayoutBody, book: Book, boost: z.boolean(), first: First })
  .strict();
const Name = z.string().trim().min(1).max(80);
const CopyBody = z.object({ name: Name }).strict();
/** A new name for the release (null: none), or for its edition. */
const RenameBody = z.object({ title: Name.optional(), name: Name.nullable().optional() }).strict();
const CollectionBody = z.object({ collection: Id }).strict();
const InsertId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const InsertPage = z.coerce.number().int().min(0).max(7);
/** A picture page's design (checked in packages/book `checkPageDesign`), or null for none. */
/** A page made a spread, or one page again: the design converted (checked by the service). */
const SpreadBody = z.object({ spread: z.boolean(), design: z.unknown() }).strict();

const PageBody = z.object({ design: z.unknown() }).strict();
const CopyDesignBody = z.object({ from: Id }).strict();
const VersionBody = z.object({ version: Id }).strict();
const NotesBody = z.object({ translation: z.string().min(1).max(100) }).strict();
const PublishBody = z
  .object({
    checkpoint: Id,
    name: z.string().trim().min(1).max(120),
    /** The declaration wording's version the user accepted. */
    declaration: z.number().int().min(1),
    accepted: z.literal(true),
  })
  .strict();

/**
 * A release of one of the user's editions (book-designer.md §8): its checkpoints and their
 * previews and full builds while it's a draft, publishing it, and its PDFs. Errors come back as
 * codes.
 */
@Controller("releases")
export class ReleasesController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ReleasesService) private readonly releases: ReleasesService,
    @Inject(CheckpointsService) private readonly checkpoints: CheckpointsService,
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

  /** The release, its checkpoints (newest first), and the declaration's current version. */
  @Get(":id")
  async get(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<{ release: ReleaseView; checkpoints: CheckpointView[]; declaration: number }> {
    const user = await this.user(headers);
    return {
      release: await this.releases.get(user, id),
      checkpoints: await this.checkpoints.list(user, id),
      declaration: DECLARATION_VERSION,
    };
  }

  /**
   * Deletes the release, published or not, with its checkpoints and files; its edition goes with
   * its last release.
   */
  @Delete(":id")
  @HttpCode(204)
  async remove(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<void> {
    await this.checkpoints.removeRelease(await this.user(headers), id);
  }

  /** Previews a book with settings, saved as a checkpoint if none has them. */
  @Post(":id/previews")
  async preview(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(PreviewBody)) body: z.infer<typeof PreviewBody>,
  ): Promise<{ checkpoint: CheckpointView; preview: PreviewView }> {
    return this.checkpoints.preview(await this.user(headers), id, body);
  }

  @Get(":id/checkpoints/:checkpoint/previews/:book/:mode/:first")
  async previewState(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
    @Param("book", new ZodPipe(Book)) book: string,
    @Param("mode", new ZodPipe(Mode)) mode: "boost" | "full",
    @Param("first", new ZodPipe(First)) first: "left" | "right",
  ): Promise<{ preview: PreviewView }> {
    const key: PreviewJob = { checkpointId: checkpoint, book, boost: mode === "boost", first };
    return { preview: await this.checkpoints.previewState(await this.user(headers), id, key) };
  }

  /** The chapters on each of a preview's page images: null when it hasn't them. */
  @Get(":id/checkpoints/:checkpoint/previews/:book/:mode/:first/chapters")
  async previewChapters(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
    @Param("book", new ZodPipe(Book)) book: string,
    @Param("mode", new ZodPipe(Mode)) mode: "boost" | "full",
    @Param("first", new ZodPipe(First)) first: "left" | "right",
  ): Promise<{ chapters: PreviewChapters | null }> {
    const key: PreviewJob = { checkpointId: checkpoint, book, boost: mode === "boost", first };
    return {
      chapters: await this.checkpoints.previewChapters(await this.user(headers), id, key),
    };
  }

  /** A preview's page image, from 1. */
  @Get(":id/checkpoints/:checkpoint/previews/:book/:mode/:first/:page")
  async previewPage(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
    @Param("book", new ZodPipe(Book)) book: string,
    @Param("mode", new ZodPipe(Mode)) mode: "boost" | "full",
    @Param("first", new ZodPipe(First)) first: "left" | "right",
    @Param("page", new ZodPipe(Page)) page: number,
  ): Promise<StreamableFile> {
    const key: PreviewJob = { checkpointId: checkpoint, book, boost: mode === "boost", first };
    const file = await this.checkpoints.previewPage(await this.user(headers), id, key, page);
    return new StreamableFile(file.body, { type: file.contentType, length: file.size });
  }

  /** Asks for a block of page images of the checkpoint's kept text; says whether it's there. */
  @Post(":id/checkpoints/:checkpoint/flip/:block")
  @HttpCode(200)
  async flipBlock(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
    @Param("block", new ZodPipe(Block)) block: number,
  ): Promise<{ state: "done" | "waiting" | "failed"; error: string | null }> {
    return this.checkpoints.flipBlock(await this.user(headers), id, checkpoint, block);
  }

  /** A page image of the kept text, from 1. */
  @Get(":id/checkpoints/:checkpoint/flip/:page")
  async flipPage(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
    @Param("page", new ZodPipe(Page)) page: number,
  ): Promise<StreamableFile> {
    const file = await this.checkpoints.flipPage(await this.user(headers), id, checkpoint, page);
    return new StreamableFile(file.body, { type: file.contentType, length: file.size });
  }

  /** Deletes a draft's checkpoint and its files. */
  @Delete(":id/checkpoints/:checkpoint")
  @HttpCode(204)
  async removeCheckpoint(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
  ): Promise<void> {
    await this.checkpoints.remove(await this.user(headers), id, checkpoint);
  }

  /** Queues the checkpoint's full PDF build. */
  @Post(":id/checkpoints/:checkpoint/build")
  async build(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
  ): Promise<{ checkpoint: CheckpointView }> {
    return { checkpoint: await this.checkpoints.build(await this.user(headers), id, checkpoint) };
  }

  /**
   * A built checkpoint's arrangement (book-designer.md §6.6): the one saved last, its plan, and
   * the text's page map.
   */
  @Get(":id/checkpoints/:checkpoint/arrangement")
  async arrangement(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
  ): Promise<ArrangementView> {
    return this.checkpoints.arrangement(await this.user(headers), id, checkpoint);
  }

  /** Saves a built checkpoint's arrangement (checked in packages/book `checkArrangement`). */
  @Put(":id/checkpoints/:checkpoint/arrangement")
  async saveArrangement(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
    @Body() body: unknown,
  ): Promise<ArrangementView> {
    return this.checkpoints.saveArrangement(await this.user(headers), id, checkpoint, body);
  }

  /**
   * Saves one picture page's design in a checkpoint (docs/designer.md §9): changed in place, or a
   * new version when other pages place the one it had.
   */
  @Put(":id/checkpoints/:checkpoint/pages/:insert/:page")
  async savePage(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
    @Param("insert", new ZodPipe(InsertId)) insert: string,
    @Param("page", new ZodPipe(InsertPage)) page: number,
    @Body(new ZodPipe(PageBody)) body: z.infer<typeof PageBody>,
  ): Promise<ArrangementView> {
    return this.checkpoints.savePage(
      await this.user(headers),
      id,
      checkpoint,
      { insert, page },
      body.design ?? null,
    );
  }

  /**
   * Makes a picture page a spread across it and the page after, or one page again (designer.md
   * §5.1): `{spread, design}`, the design converted for its canvas.
   */
  @Put(":id/checkpoints/:checkpoint/pages/:insert/:page/spread")
  async setSpread(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
    @Param("insert", new ZodPipe(InsertId)) insert: string,
    @Param("page", new ZodPipe(InsertPage)) page: number,
    @Body(new ZodPipe(SpreadBody)) body: z.infer<typeof SpreadBody>,
  ): Promise<ArrangementView> {
    return this.checkpoints.setSpread(
      await this.user(headers),
      id,
      checkpoint,
      { insert, page },
      body,
    );
  }

  /** The release's page designs: each one's latest version and the pages placing it. */
  @Get(":id/page-designs")
  async pageDesigns(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<PageDesignView[]> {
    return this.checkpoints.pageDesigns(await this.user(headers), id);
  }

  /** Copies a page design of any of the user's releases into this draft. */
  @Post(":id/page-designs")
  async copyPageDesign(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(CopyDesignBody)) body: z.infer<typeof CopyDesignBody>,
  ): Promise<PageDesignView[]> {
    return this.checkpoints.copyPageDesign(await this.user(headers), id, body.from);
  }

  /** Places one version of a page design on every page placing any of its versions. */
  @Put(":id/page-designs/:design/placements")
  async usePageVersion(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("design", new ZodPipe(Id)) design: string,
    @Body(new ZodPipe(VersionBody)) body: z.infer<typeof VersionBody>,
  ): Promise<PageDesignView[]> {
    return this.checkpoints.usePageVersion(await this.user(headers), id, design, body.version);
  }

  /** Deletes a page design: the pages placing it become blank. */
  @Delete(":id/page-designs/:design")
  async deletePageDesign(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("design", new ZodPipe(Id)) design: string,
  ): Promise<PageDesignView[]> {
    return this.checkpoints.deletePageDesign(await this.user(headers), id, design);
  }

  /** Saves how a checkpoint is printed: binding, paper thickness, booklets (no new preview). */
  @Put(":id/checkpoints/:checkpoint/print")
  async savePrint(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
    @Body(new ZodPipe(PrintBody)) body: PrintSettings,
  ): Promise<{ checkpoint: CheckpointView }> {
    return {
      checkpoint: await this.checkpoints.savePrint(await this.user(headers), id, checkpoint, body),
    };
  }

  /** Queues making the checkpoint's PDFs again with the arrangement saved last. */
  @Post(":id/checkpoints/:checkpoint/arrange")
  async arrange(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
  ): Promise<{ checkpoint: CheckpointView }> {
    return { checkpoint: await this.checkpoints.arrange(await this.user(headers), id, checkpoint) };
  }

  /** The sizes of a draft checkpoint's PDFs, in bytes. */
  @Get(":id/checkpoints/:checkpoint/files")
  async checkpointFiles(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
  ): Promise<{ files: Record<PdfFile, number | null> }> {
    const user = await this.user(headers);
    return { files: await this.checkpoints.fileSizes(user, id, checkpoint) };
  }

  /** A draft checkpoint's PDF; the print or reading PDF lets the release be published. */
  @Get(":id/checkpoints/:checkpoint/files/:file")
  async checkpointFile(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("checkpoint", new ZodPipe(Id)) checkpoint: string,
    @Param("file", new ZodPipe(FileName)) name: PdfFile,
  ): Promise<StreamableFile> {
    const user = await this.user(headers);
    return download(await this.checkpoints.file(user, id, checkpoint, name));
  }

  /** Publishes the draft from a checkpoint, with a name and the declaration accepted. */
  @Post(":id/publish")
  async publish(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(PublishBody)) body: z.infer<typeof PublishBody>,
  ): Promise<{ release: ReleaseView }> {
    return { release: await this.checkpoints.publish(await this.user(headers), id, body) };
  }

  /** A published release's PDF. */
  @Get(":id/files/:file")
  async file(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("file", new ZodPipe(FileName)) name: PdfFile,
  ): Promise<StreamableFile> {
    return download(await this.checkpoints.publishedFile(await this.user(headers), id, name));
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
