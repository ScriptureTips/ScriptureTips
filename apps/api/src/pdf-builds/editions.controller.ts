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
} from "@nestjs/common";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { Osis, TranslationId } from "../links/words.ts";
import { ZodPipe } from "../zod-pipe.ts";
import { CheckpointsService } from "./checkpoints.service.ts";
import { type CompilationChoice, CompilationSizesService } from "./compilation-sizes.service.ts";
import {
  type CollectionChoices,
  type EditionNote,
  EditionNotesService,
} from "./edition-notes.service.ts";
import {
  EditionTranslatorNotesService,
  type NoteSources,
} from "./edition-translator-notes.service.ts";
import { EditionsService, type EditionView } from "./editions.service.ts";
import { ReleasesService, type ReleaseView } from "./releases.service.ts";

const Id = z.uuid();
const Slug = z.string().regex(/^[a-z0-9]{2,12}$/i);
const Title = z.string().trim().min(1).max(80);
const NewEdition = z.object({ compilation: Slug, title: Title }).strict();
/** The user's note on an edition: line breaks count once, and empty is none. */
const Description = z
  .string()
  .transform((s) => s.replace(/\r\n?/g, "\n").trim())
  .pipe(z.string().max(500))
  .transform((s) => s || null);
/** Without a description, the one it has is kept. */
const Change = z.object({ title: Title, description: Description.optional() }).strict();
const NewRelease = z
  .object({ name: Title, page: z.object({ width: z.number(), height: z.number() }).strict() })
  .strict();
const Included = z.object({ included: z.boolean() }).strict();
/** A reference as typed, in the compilation's numbering. */
const Reference = z.string().trim().min(1).max(200);

/**
 * The signed-in user's editions (book-designer.md §8): making one from a compilation, renaming,
 * describing and deleting it, the annotations and translator's notes it prints, reading it, and its
 * releases. Every route needs a handle. Errors come back as codes.
 */
@Controller("editions")
export class EditionsController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(EditionsService) private readonly editions: EditionsService,
    @Inject(CompilationSizesService) private readonly sizes: CompilationSizesService,
    @Inject(EditionNotesService) private readonly notesOf: EditionNotesService,
    @Inject(EditionTranslatorNotesService)
    private readonly translatorNotes: EditionTranslatorNotesService,
    @Inject(ReleasesService) private readonly releases: ReleasesService,
    @Inject(CheckpointsService) private readonly checkpoints: CheckpointsService,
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

  @Post()
  async create(
    @Headers() headers: Record<string, string>,
    @Body(new ZodPipe(NewEdition)) body: z.infer<typeof NewEdition>,
  ): Promise<{ edition: EditionView }> {
    const user = await this.user(headers);
    return { edition: await this.editions.create(user, body.compilation, body.title) };
  }

  @Get(":id")
  async get(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<{ edition: EditionView }> {
    return { edition: await this.editions.get(await this.user(headers), id) };
  }

  @Patch(":id")
  async change(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(Change)) body: z.infer<typeof Change>,
  ): Promise<{ edition: EditionView }> {
    return { edition: await this.editions.change(await this.user(headers), id, body) };
  }

  /** Deletes it with all its releases, published ones included, and their PDFs. */
  @Delete(":id")
  @HttpCode(204)
  async remove(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<void> {
    await this.checkpoints.removeEdition(await this.user(headers), id);
  }

  /** The user's collections, and whether the edition prints each. */
  @Get(":id/collections")
  async collections(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<CollectionChoices> {
    return this.notesOf.choices(await this.user(headers), id);
  }

  @Put(":id/collections/:collection")
  async include(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("collection", new ZodPipe(Id)) collection: string,
    @Body(new ZodPipe(Included)) body: z.infer<typeof Included>,
  ): Promise<CollectionChoices> {
    const user = await this.user(headers);
    return this.notesOf.include(user, id, collection, body.included);
  }

  /** The translations with notes, and whether the edition prints theirs; counted on `?ref=`. */
  @Get(":id/translator-notes")
  async translations(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Query("ref", new ZodPipe(Osis.optional())) ref: string | undefined,
  ): Promise<NoteSources> {
    return this.translatorNotes.list(await this.user(headers), id, ref);
  }

  @Put(":id/translator-notes/:translation")
  async setTranslation(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Param("translation", new ZodPipe(TranslationId)) translation: string,
    @Body(new ZodPipe(Included)) body: z.infer<typeof Included>,
  ): Promise<NoteSources> {
    const user = await this.user(headers);
    return this.translatorNotes.set(user, id, translation, body.included);
  }

  /** The links and annotations the edition prints on a passage: `?ref=Gen.1.1-Gen.1.31`. */
  @Get(":id/notes")
  async notes(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Query("ref", new ZodPipe(Osis)) ref: string,
  ): Promise<{ notes: EditionNote[] }> {
    return { notes: await this.notesOf.notes(await this.user(headers), id, ref) };
  }

  /** A passage of the compilation, with the edition's translator's notes: `?ref=Genesis 1`. */
  @Get(":id/passages")
  async passage(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Query("ref", new ZodPipe(Reference)) ref: string,
  ): Promise<unknown> {
    return this.translatorNotes.passage(await this.user(headers), id, ref);
  }

  /** Its releases: published ones by version, newest first, then drafts. */
  @Get(":id/releases")
  async releaseList(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
  ): Promise<{ releases: ReleaseView[] }> {
    return { releases: await this.releases.list(await this.user(headers), id) };
  }

  /**
   * A new draft release, named and with its paper size: a copy of the edition's content now,
   * checked against its licenses.
   */
  @Post(":id/releases")
  async release(
    @Headers() headers: Record<string, string>,
    @Param("id", new ZodPipe(Id)) id: string,
    @Body(new ZodPipe(NewRelease)) body: z.infer<typeof NewRelease>,
  ): Promise<{ release: ReleaseView }> {
    return { release: await this.releases.create(await this.user(headers), id, body) };
  }

  private user(headers: Record<string, string>): Promise<User> {
    return signedInUser(this.auth, this.db, headers);
  }
}
