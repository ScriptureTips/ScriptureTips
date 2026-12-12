import type { Readable } from "node:stream";
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
} from "@nestjs/common";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH, type FastifyReplyLike } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { ZodPipe } from "../zod-pipe.ts";
import {
  type DocumentCollectionView,
  type DocumentFilter,
  DocumentsService,
  type DocumentView,
  RIGHTS,
} from "./documents.service.ts";
import { attachment } from "./upload.ts";

const Title = z.string().trim().min(1).max(80);
const Collections = z.array(z.uuid()).max(100);
const Where = z.union([z.literal("default"), z.uuid()]);

const ListQuery = z
  .object({
    /** `all`, `default` (the documents in no collection), or a collection's ID. */
    in: z.union([z.literal("all"), Where]).default("all"),
    from: z.coerce.number().int().min(0).max(1_000_000).default(0),
    /** Words that its title, caption, credit or file name all contain. */
    q: z.string().trim().max(100).optional(),
  })
  .strict();

const UploadQuery = z
  .object({
    /** The collection it's uploaded into: its ID, or `default` (none). */
    in: Where.default("default"),
    /** The file's name, as the user's device has it. */
    name: z.string().max(1000).optional(),
  })
  .strict();

const TakeOut = z
  .object({
    /** The collection it's taken out of: its ID, or `default` (the documents in no collection). */
    from: Where,
    keep: z.enum(["true", "false"]).optional(),
  })
  .strict();

/** A document's changes: a field left out isn't changed; empty or null clears it. */
const Changes = z
  .object({
    title: z.string().max(200).nullable().optional(),
    caption: z.string().max(1000).nullable().optional(),
    rights: z.enum(RIGHTS).nullable().optional(),
    license: z.string().max(200).nullable().optional(),
    credit: z.string().max(300).nullable().optional(),
  })
  .strict();

/** An upload's request: its body passed through unread (app.ts), as a stream. */
interface UploadRequest {
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: unknown;
}

/**
 * The user's document collections (domain-model §8.1): made, renamed and deleted.
 */
@Controller("document-collections")
export class DocumentCollectionsController {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  /**
   * The collections and how many documents are in each, in the default collection and in all, and
   * the storage the user's files take and are allowed (bytes).
   */
  @Get()
  async list(@Headers() headers: Record<string, string>) {
    return this.documents.collections(await signedInUser(this.auth, this.db, headers));
  }

  @Post()
  async create(
    @Headers() headers: Record<string, string>,
    @Body(new ZodPipe(z.object({ title: Title }).strict())) body: { title: string },
  ): Promise<DocumentCollectionView> {
    return this.documents.createCollection(
      await signedInUser(this.auth, this.db, headers),
      body.title,
    );
  }

  @Patch(":id")
  async rename(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
    @Body(new ZodPipe(z.object({ title: Title }).strict())) body: { title: string },
  ): Promise<DocumentCollectionView> {
    return this.documents.renameCollection(
      await signedInUser(this.auth, this.db, headers),
      id,
      body.title,
    );
  }

  /** Deletes a collection; its documents stay (in the default one, if in no other). */
  @Delete(":id")
  @HttpCode(204)
  async remove(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
  ): Promise<void> {
    await this.documents.removeCollection(await signedInUser(this.auth, this.db, headers), id);
  }
}

/**
 * The user's documents (domain-model §8.1): uploaded, listed, changed, put in collections, copied,
 * taken out of collections and deleted, and their files and thumbnails downloaded.
 */
@Controller("documents")
export class DocumentsController {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  /** A page of the documents: `?in=all|default|{id}&from=0`. */
  @Get()
  async list(
    @Headers() headers: Record<string, string>,
    @Query(new ZodPipe(ListQuery)) query: z.infer<typeof ListQuery>,
  ): Promise<{ documents: DocumentView[]; more: boolean }> {
    const filter: DocumentFilter =
      query.in === "all" || query.in === "default" ? query.in : { collection: query.in };
    return this.documents.list(await this.user(headers), filter, query.from, query.q);
  }

  /**
   * A file uploaded as the request's body (`application/octet-stream`, with its
   * `Content-Length`), into a collection: `?in={id}|default&name=…`. The session is checked before
   * a byte of it is read (app.ts passes the body through unread), and it's streamed to the file
   * store.
   */
  @Post()
  @HttpCode(201)
  async upload(
    @Headers() headers: Record<string, string>,
    @Query(new ZodPipe(UploadQuery)) query: z.infer<typeof UploadQuery>,
    @Req() request: UploadRequest,
  ): Promise<DocumentView> {
    const user = await this.user(headers);
    const length = Number(request.headers["content-length"]);
    if (!Number.isInteger(length) || length < 1)
      throw new HttpException({ code: "length-required" }, 411);
    const body = request.body as Readable | undefined;
    if (!body || typeof body.pipe !== "function")
      throw new HttpException({ code: "octet-stream-required" }, 415);
    return this.documents.upload(user, query.in, query.name, length, body);
  }

  @Get(":id")
  async one(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
  ): Promise<DocumentView> {
    return this.documents.one(await this.user(headers), id);
  }

  /** Changes a document's title, caption, rights status, license or credit line. */
  @Patch(":id")
  async change(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
    @Body(new ZodPipe(Changes)) body: z.infer<typeof Changes>,
  ): Promise<DocumentView> {
    return this.documents.change(await this.user(headers), id, body);
  }

  /** Puts a document in exactly these collections (none: the default one). */
  @Put(":id/collections")
  async place(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
    @Body(new ZodPipe(z.object({ collections: Collections }).strict()))
    body: { collections: string[] },
  ): Promise<DocumentView> {
    return this.documents.place(await this.user(headers), id, body.collections);
  }

  /** A copy of a document, of its own, on the same file, in these collections. */
  @Post(":id/copies")
  async copy(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
    @Body(new ZodPipe(z.object({ collections: Collections }).strict()))
    body: { collections: string[] },
  ): Promise<DocumentView> {
    return this.documents.copy(await this.user(headers), id, body.collections);
  }

  /**
   * Takes a document out of a collection (`?from=` its ID, or `default`), deleting it once no
   * collection holds it; `&keep=true` never deletes (`last-collection`, 409, instead).
   */
  @Delete(":id")
  async takeOut(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
    @Query(new ZodPipe(TakeOut)) query: z.infer<typeof TakeOut>,
  ): Promise<{ deleted: boolean; collections: string[] }> {
    return this.documents.takeOut(await this.user(headers), id, query.from, query.keep === "true");
  }

  /**
   * The document's file, as a download that the browser can't open as a page of the site
   * (`nosniff`, and a sandbox should it try), never kept by a shared cache.
   */
  @Get(":id/file")
  async file(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
    @Res({ passthrough: true }) reply: FastifyReplyLike,
  ): Promise<StreamableFile> {
    const file = await this.documents.file(await this.user(headers), id);
    reply
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "sandbox; default-src 'none'")
      .header("cache-control", "private, no-store");
    return new StreamableFile(file.body, {
      type: file.type,
      length: file.size,
      disposition: attachment(file.name),
    });
  }

  /**
   * The document's thumbnail (PNG): kept by the browser for a day (a document's file never
   * changes), by no shared cache. A 404 while it has none.
   */
  @Get(":id/thumbnail")
  async thumbnail(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
    @Res({ passthrough: true }) reply: FastifyReplyLike,
  ): Promise<StreamableFile> {
    const thumb = await this.documents.thumbnail(await this.user(headers), id);
    reply
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, max-age=86400");
    return new StreamableFile(thumb.body, { type: "image/png", length: thumb.size });
  }

  /** Asks for the image of one page of a PDF document; says whether it's made. */
  @Post(":id/pages/:page")
  @HttpCode(200)
  async pageImage(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
    @Param("page", new ZodPipe(z.coerce.number().int().min(1).max(10000))) page: number,
  ): Promise<{ state: "done" | "waiting" | "failed"; error: string | null }> {
    return this.documents.pageImage(await this.user(headers), id, page);
  }

  /** The image of one page of a PDF document (PNG), once made. */
  @Get(":id/pages/:page")
  async pagePicture(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(z.uuid())) id: string,
    @Param("page", new ZodPipe(z.coerce.number().int().min(1).max(10000))) page: number,
    @Res({ passthrough: true }) reply: FastifyReplyLike,
  ): Promise<StreamableFile> {
    const image = await this.documents.pagePicture(await this.user(headers), id, page);
    reply
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, max-age=86400");
    return new StreamableFile(image.body, { type: "image/png", length: image.size });
  }

  private user(headers: Record<string, string>): Promise<User> {
    return signedInUser(this.auth, this.db, headers);
  }
}
