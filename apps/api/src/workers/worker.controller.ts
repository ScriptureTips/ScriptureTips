import type { Readable } from "node:stream";
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Put,
  Req,
  Res,
  StreamableFile,
} from "@nestjs/common";
import type { MirrorJob } from "@scripturetips/book";
import { z } from "zod";
import { DATABASE, type Database } from "../database.ts";
import { ZodPipe } from "../zod-pipe.ts";
import {
  ALL_UPLOADS,
  type DeclaredFile,
  HEARTBEAT_SECONDS,
  JobRefused,
  type RemoteJobs,
} from "./jobs.ts";
import { authenticate, type TokenSettings, type WorkerRow } from "./registry.ts";
import { MAX_FILE_BYTES } from "./settings.ts";
import { REMOTE_JOBS, WORKER_TOKENS } from "./tokens-di.ts";

/** What's used of Fastify's request and reply (fastify isn't a direct dependency). */
interface UploadRequest {
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: unknown;
}
interface StatusReply {
  status(code: number): unknown;
}

/** Where the worker routes are, under the API's `/api` prefix. */
export const WORKER_BASE = "/api/worker/v1";

/** A job's ID: its release's, `.mirror` after it for its mirrored text's. */
const Id = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.mirror)?$/);
const Attempt = z.coerce.number().int().min(1).max(1000);
const ClaimBody = z
  .object({
    format: z.string().min(1).max(64),
    version: z.string().min(1).max(64),
    kinds: z.array(z.string().max(20)).min(1).max(10),
  })
  .strict();
const FailedBody = z.object({ error: z.string().max(2000) }).strict();
const CompleteBody = z
  .object({
    // A full build's, or a mirrored text's.
    result: z.union([
      z
        .object({
          pages: z.number().int().min(1),
          spine: z.number().min(0),
          renderer: z.string().max(100),
          innerMargin: z.number().min(0),
        })
        .strict(),
      z.object({ pages: z.number().int().min(1) }).strict(),
    ]),
    files: z
      .array(
        z
          .object({
            name: z.string().max(40),
            size: z.number().int().min(1).max(MAX_FILE_BYTES),
            sha256: z.string().regex(/^[0-9a-f]{64}$/),
          })
          .strict(),
      )
      .max(ALL_UPLOADS.length),
  })
  .strict();
const FileName = z.enum(ALL_UPLOADS);
const ChunkIndex = z.coerce.number().int().min(0).max(100_000);

/**
 * The routes a remote PDF worker uses (book-designer.md §9, jobs.ts): it claims a job, downloads
 * its assets, says it has started, beats while it builds, completes it with its files' sizes and
 * hashes, uploads each in chunks of the size it's given, and says when they're all uploaded. Every call carries the worker's token
 * (`Authorization: Bearer`), and the job's calls name the attempt they're for. Paths in answers
 * are relative to the app's origin, so a worker sends its token only there. Errors come back as
 * codes; `503 workers-disabled` when the instance has no `WORKER_TOKEN_SECRET`.
 */
@Controller("worker/v1")
export class WorkerController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(WORKER_TOKENS) private readonly tokens: TokenSettings | null,
    @Inject(REMOTE_JOBS) private readonly jobs: RemoteJobs,
  ) {}

  /** The next job, locked to this worker; 204 when there's none for it. */
  @Post("jobs/claim")
  @HttpCode(200)
  async claim(
    @Headers("authorization") authorization: string | undefined,
    @Body() raw: unknown,
    @Res({ passthrough: true }) reply: StatusReply,
  ) {
    const worker = await this.worker(authorization);
    const body = parse(ClaimBody, raw);
    const row = await refusals(() => this.jobs.claim(worker, body));
    if (!row) {
      reply.status(204);
      return undefined;
    }
    const job = `${WORKER_BASE}/jobs/${row.id}/attempts/${row.attempt}`;
    const assets = await refusals(() => this.jobs.assets(row));
    return {
      job: {
        id: row.id,
        kind: row.kind,
        attempt: row.attempt,
        releaseId: row.releaseId,
        ...(row.kind === "mirror" ? { innerExtra: (row.payload as MirrorJob).innerExtra } : {}),
      },
      heartbeatSeconds: HEARTBEAT_SECONDS,
      assets: assets.map((a) => ({ ...a, url: `${job}/assets/${a.name}` })),
      urls: {
        started: `${job}/started`,
        heartbeat: `${job}/heartbeat`,
        failed: `${job}/failed`,
        complete: `${job}/complete`,
        uploaded: `${job}/uploaded`,
      },
    };
  }

  @Get("jobs/:id/attempts/:attempt/assets/:name")
  async asset(
    @Headers("authorization") authorization: string | undefined,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("attempt", new ZodPipe(Attempt)) attempt: number,
    @Param("name") name: string,
  ): Promise<StreamableFile> {
    const worker = await this.worker(authorization);
    const file = await refusals(() => this.jobs.asset(worker, id, attempt, name));
    return new StreamableFile(file.body, { type: file.contentType, length: file.size });
  }

  @Post("jobs/:id/attempts/:attempt/started")
  @HttpCode(204)
  async started(
    @Headers("authorization") authorization: string | undefined,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("attempt", new ZodPipe(Attempt)) attempt: number,
  ): Promise<void> {
    const worker = await this.worker(authorization);
    await refusals(() => this.jobs.started(worker, id, attempt));
  }

  @Post("jobs/:id/attempts/:attempt/heartbeat")
  @HttpCode(204)
  async heartbeat(
    @Headers("authorization") authorization: string | undefined,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("attempt", new ZodPipe(Attempt)) attempt: number,
  ): Promise<void> {
    const worker = await this.worker(authorization);
    await refusals(() => this.jobs.heartbeat(worker, id, attempt));
  }

  @Post("jobs/:id/attempts/:attempt/failed")
  @HttpCode(204)
  async failed(
    @Headers("authorization") authorization: string | undefined,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("attempt", new ZodPipe(Attempt)) attempt: number,
    @Body() raw: unknown,
  ): Promise<void> {
    const worker = await this.worker(authorization);
    const body = parse(FailedBody, raw);
    await refusals(() => this.jobs.failed(worker, id, attempt, body.error));
  }

  /**
   * The build's result and files; answers with the chunk size and where to upload each: chunk
   * `i` of a file goes to `{url}/chunks/{i}`.
   */
  @Post("jobs/:id/attempts/:attempt/complete")
  @HttpCode(200)
  async complete(
    @Headers("authorization") authorization: string | undefined,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("attempt", new ZodPipe(Attempt)) attempt: number,
    @Body() raw: unknown,
  ) {
    const worker = await this.worker(authorization);
    const body = parse(CompleteBody, raw);
    const files: DeclaredFile[] = body.files;
    const chunkBytes = await refusals(() =>
      this.jobs.complete(worker, id, attempt, body.result, files),
    );
    const job = `${WORKER_BASE}/jobs/${id}/attempts/${attempt}`;
    return {
      chunkBytes,
      uploads: files.map((f) => ({ name: f.name, url: `${job}/files/${f.name}` })),
    };
  }

  /**
   * One chunk of a file, as `application/octet-stream` with its `Content-Length`: streamed into
   * the file store, never read before the token is checked (app.ts passes the body through
   * unread). Answers with how many of the file's chunks are kept, and whether it's done.
   */
  @Put("jobs/:id/attempts/:attempt/files/:name/chunks/:index")
  @HttpCode(200)
  async chunk(
    @Headers("authorization") authorization: string | undefined,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("attempt", new ZodPipe(Attempt)) attempt: number,
    @Param("name", new ZodPipe(FileName)) name: string,
    @Param("index", new ZodPipe(ChunkIndex)) index: number,
    @Req() request: UploadRequest,
  ) {
    const worker = await this.worker(authorization);
    const length = Number(request.headers["content-length"]);
    if (!Number.isInteger(length) || length < 1)
      throw new HttpException({ code: "length-required" }, 411);
    if (length > MAX_FILE_BYTES) throw new HttpException({ code: "chunk-too-large" }, 413);
    const body = request.body as Readable | undefined;
    if (!body || typeof body.pipe !== "function")
      throw new HttpException({ code: "octet-stream-required" }, 415);
    return await refusals(() => this.jobs.putChunk(worker, id, attempt, name, index, body, length));
  }

  /** Every file arrived as declared: the job is done (`{ack: true}`); or the files to send again. */
  @Post("jobs/:id/attempts/:attempt/uploaded")
  @HttpCode(200)
  async uploaded(
    @Headers("authorization") authorization: string | undefined,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("attempt", new ZodPipe(Attempt)) attempt: number,
  ) {
    const worker = await this.worker(authorization);
    await refusals(() => this.jobs.uploaded(worker, id, attempt));
    return { ack: true };
  }

  private async worker(authorization: string | undefined): Promise<WorkerRow> {
    if (!this.tokens) throw new HttpException({ code: "workers-disabled" }, 503);
    const token = /^Bearer (\S+)$/.exec(authorization ?? "")?.[1];
    const worker = token ? await authenticate(this.db, this.tokens, token) : null;
    if (!worker) throw new HttpException({ code: "unauthorized" }, 401);
    return worker;
  }
}

/** A body checked only after the token, so a caller without one learns nothing from it. */
function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  return new ZodPipe(schema).transform(value);
}

/** A job's refusal as its HTTP status and code. */
async function refusals<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof JobRefused)
      throw new HttpException({ code: error.code, ...error.details }, error.status);
    throw error;
  }
}
