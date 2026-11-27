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
import { BINDINGS, LIMITS } from "@scripturetips/book";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { Osis, TranslationId } from "../links/words.ts";
import { ZodPipe } from "../zod-pipe.ts";
import { type EditionNote, EditionNotesService } from "./edition-notes.service.ts";
import {
  EditionTranslatorNotesService,
  type NoteSource,
} from "./edition-translator-notes.service.ts";
import { EditionsService, type EditionView, type OwnEditionView } from "./editions.service.ts";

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
const Chosen = z.object({ collections: z.array(z.uuid()).max(100) }).strict();
const Included = z.object({ included: z.boolean() }).strict();
/** A reference as typed, in the compilation's numbering. */
const Reference = z.string().trim().min(1).max(200);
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
    @Inject(EditionNotesService) private readonly content: EditionNotesService,
    @Inject(EditionTranslatorNotesService)
    private readonly translatorNotes: EditionTranslatorNotesService,
  ) {}

  /** A passage of the compilation, with the edition's translator's notes: `?ref=Genesis 1`. */
  @Get(":id/passages")
  async passage(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(EditionId)) id: string,
    @Query("ref", new ZodPipe(Reference)) ref: string,
  ): Promise<unknown> {
    return this.translatorNotes.passage(await this.user(headers), slug, id, ref);
  }

  /** Whose translator's notes the edition has, counted on a canonical passage if one's given. */
  @Get(":id/translator-notes")
  async noteSources(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(EditionId)) id: string,
    @Query("ref", new ZodPipe(Osis.optional())) ref: string | undefined,
  ): Promise<{ translations: NoteSource[] }> {
    const user = await this.user(headers);
    return { translations: await this.translatorNotes.list(user, slug, id, ref) };
  }

  /** Puts a translation's notes into the edition, if its license allows, or leaves them out. */
  @Put(":id/translator-notes/:translation")
  async includeNotes(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(EditionId)) id: string,
    @Param("translation", new ZodPipe(TranslationId)) translation: string,
    @Body(new ZodPipe(Included)) body: z.infer<typeof Included>,
  ): Promise<{ translations: NoteSource[] }> {
    const user = await this.user(headers);
    return {
      translations: await this.translatorNotes.set(user, slug, id, translation, body.included),
    };
  }

  /** The IDs of the link and annotation collections the edition prints. */
  @Get(":id/collections")
  async chosen(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(EditionId)) id: string,
  ): Promise<{ collections: string[] }> {
    return { collections: await this.content.chosen(await this.user(headers), slug, id) };
  }

  /** Makes these the edition's collections, and no others. */
  @Put(":id/collections")
  async choose(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(EditionId)) id: string,
    @Body(new ZodPipe(Chosen)) body: z.infer<typeof Chosen>,
  ): Promise<{ collections: string[] }> {
    const user = await this.user(headers);
    return { collections: await this.content.choose(user, slug, id, body.collections) };
  }

  /** What the edition's collections hold on a canonical passage: `?ref=Gen.1.1-Gen.1.31`. */
  @Get(":id/notes")
  async notes(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("id", new ZodPipe(EditionId)) id: string,
    @Query("ref", new ZodPipe(Osis)) ref: string,
  ): Promise<{ notes: EditionNote[] }> {
    return { notes: await this.content.notes(await this.user(headers), slug, id, ref) };
  }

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

/** All the signed-in user's editions, whichever compilation each is based on. */
@Controller("editions")
export class OwnEditionsController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(EditionsService) private readonly editions: EditionsService,
  ) {}

  @Get()
  async list(@Headers() headers: Record<string, string>): Promise<{ editions: OwnEditionView[] }> {
    const user = await signedInUser(this.auth, this.db, headers);
    return { editions: await this.editions.listOwn(user) };
  }
}
