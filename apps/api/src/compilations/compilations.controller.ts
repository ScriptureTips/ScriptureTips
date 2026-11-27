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
  Res,
} from "@nestjs/common";
import { z } from "zod";
import type { Auth } from "../auth/auth.ts";
import { signedInUser, type User } from "../auth/session.ts";
import { AUTH, type FastifyReplyLike } from "../auth/tokens.ts";
import { DATABASE, type Database } from "../database.ts";
import { CheckpointsService } from "../pdf-builds/checkpoints.service.ts";
import { ZodPipe } from "../zod-pipe.ts";
import { MAX_TEXT } from "./authorship.service.ts";
import {
  type CompareView,
  type CompilationSummary,
  CompilationsService,
  type CompilationView,
  type CompositionView,
  MAX_COMPARE,
  SECTIONS,
  type VerseChoiceView,
  type VerseEditorView,
} from "./compilations.service.ts";
import { MAX_NOTE, type NoteEditView } from "./notes.ts";

const Slug = z.string().regex(/^[a-z0-9]{2,12}$/i);
const TranslationId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);

const Title = z.string().trim().min(1).max(100);
/** 2–12 letters and digits; its lowercase form is the compilation's path segment. */
const Abbreviation = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{2,12}$/);

const NewCompilation = z
  .object({ title: Title, abbreviation: Abbreviation, base: TranslationId })
  .strict();

const Rename = z
  .object({ title: Title.optional(), abbreviation: Abbreviation.optional() })
  .strict()
  .refine((r) => r.title !== undefined || r.abbreviation !== undefined);

const NewRule = z
  .object({
    scope: z.union([
      z.object({ section: z.enum(SECTIONS) }).strict(),
      z.object({ reference: z.string().trim().min(1).max(200) }).strict(),
    ]),
    source: TranslationId,
  })
  .strict();

/** An OSIS book ID ("Gen", "1Kgs"). */
const BookId = z.string().regex(/^[1-4]?[A-Z][A-Za-z]{1,8}$/);
/** One chapter of a book, in OSIS: `Gen.1`. */
const ChapterId = z.string().regex(/^[1-4]?[A-Z][A-Za-z]{1,8}\.\d{1,3}$/);
const BookSource = z.object({ source: TranslationId }).strict();

const CompareQuery = z.object({
  ref: z.string().trim().min(1).max(200),
  with: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",").filter(Boolean) : []))
    .pipe(z.array(TranslationId).max(MAX_COMPARE)),
});

const CompareWith = z.object({ translations: z.array(TranslationId).max(MAX_COMPARE) }).strict();

/** A verse of the compare view and the translation it's shown in (null: the compilation's). */
const CompareShown = z
  .object({
    verse: z.string().regex(/^[1-4]?[A-Z][A-Za-z]{1,8}\.\d{1,3}\.\d{1,3}$/),
    source: TranslationId.nullable(),
  })
  .strict();

const TakeVerses = z
  .object({
    choices: z
      .array(
        z.object({ reference: z.string().trim().min(1).max(200), source: TranslationId }).strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();

const PassageQuery = z.object({ ref: z.string().trim().min(1).max(200) });

/**
 * A single verse taken from `source`; with `text`, that source's wording edited. Or, with
 * `journal`, the wording that journal recorded, declared the user's own with `declaration`
 * (the statement version they were shown).
 */
const VerseChoice = z
  .object({
    reference: z.string().trim().min(1).max(200),
    source: TranslationId.optional(),
    text: z.string().trim().min(1).max(MAX_TEXT).optional(),
    kind: z.enum(["correction", "adaptation"]).optional(),
    changeNote: z.string().trim().max(1000).optional(),
    journal: z.uuid().optional(),
    declaration: z.number().int().positive().optional(),
  })
  .strict()
  .refine((v) => (v.source === undefined) !== (v.journal === undefined));

const NewJournal = z.object({ reference: z.string().trim().min(1).max(200) }).strict();

/** A burst of writing in the editor: at `position`, `removed` became `inserted`. */
const JournalEvents = z
  .object({
    events: z
      .array(
        z
          .object({
            kind: z.enum(["insert", "delete", "replace", "paste", "undo", "redo"]),
            position: z.number().int().min(0).max(MAX_TEXT),
            removed: z.string().max(MAX_TEXT),
            inserted: z.string().max(MAX_TEXT),
            elapsed: z.number().int().min(0).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();

const Declaration = z.object({ statement: z.number().int().positive() }).strict();

const NoteWording = z.string().trim().min(1).max(MAX_NOTE);
const After = z.number().int().min(0).max(MAX_TEXT);

/**
 * A change to one of a verse's translator's notes: `add` an own note after the verse's word
 * `after`; or, for the note at `position`, new `text` (and `after`, for an own note), `removed`,
 * or `restore` the source's note. One change at a time.
 */
const NoteChangeSchema = z.union([
  z.object({ add: z.object({ text: NoteWording, after: After }).strict() }).strict(),
  z
    .object({
      position: z.number().int().min(0),
      text: NoteWording.optional(),
      after: After.optional(),
      removed: z.literal(true).optional(),
      restore: z.literal(true).optional(),
    })
    .strict()
    .refine(
      (c) =>
        [c.text !== undefined || c.after !== undefined, c.removed, c.restore].filter(Boolean)
          .length === 1,
    ),
]);

const NoteRequest = z
  .object({ reference: z.string().trim().min(1).max(200), change: NoteChangeSchema })
  .strict();

/** The signed-in user's compilations (domain-model §2.3). Errors come back as codes. */
@Controller("compilations")
export class CompilationsController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CompilationsService) private readonly compilations: CompilationsService,
    @Inject(CheckpointsService) private readonly builds: CheckpointsService,
  ) {}

  @Get()
  async list(
    @Headers() headers: Record<string, string>,
  ): Promise<{ compilations: CompilationSummary[] }> {
    return { compilations: await this.compilations.list(await this.user(headers)) };
  }

  @Post()
  async create(
    @Headers() headers: Record<string, string>,
    @Body(new ZodPipe(NewCompilation)) body: z.infer<typeof NewCompilation>,
  ): Promise<CompilationView> {
    return this.compilations.create(await this.user(headers), body);
  }

  @Get(":slug")
  async view(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
  ): Promise<CompilationView> {
    return this.compilations.view(await this.user(headers), slug);
  }

  /** Where its verses come from (CompositionView); reads every verse. */
  @Get(":slug/composition")
  async composition(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
  ): Promise<CompositionView> {
    return this.compilations.composition(await this.user(headers), slug);
  }

  /**
   * A passage beside other translations, lined up verse by verse:
   * `?ref=Genesis 1&with=leb,eng-web` (CompareView).
   */
  @Get(":slug/compare")
  async compare(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Query(new ZodPipe(CompareQuery)) query: z.infer<typeof CompareQuery>,
  ): Promise<CompareView> {
    return this.compilations.compare(await this.user(headers), slug, query.ref, query.with);
  }

  /** The translations the editor compares it with: `{translations}`, in column order. */
  @Put(":slug/compare-with")
  async setCompareWith(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Body(new ZodPipe(CompareWith)) body: z.infer<typeof CompareWith>,
  ): Promise<CompilationView> {
    return this.compilations.setCompareWith(await this.user(headers), slug, body.translations);
  }

  /** Remembers the translation a verse is shown in, in the compare view: `{verse, source}`. */
  @Put(":slug/compare-shown")
  @HttpCode(204)
  async setShown(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Body(new ZodPipe(CompareShown)) body: z.infer<typeof CompareShown>,
  ): Promise<void> {
    await this.compilations.setShown(await this.user(headers), slug, body.verse, body.source);
  }

  /** Several verses taken unchanged at once: `{choices: [{reference, source}]}`. */
  @Post(":slug/verses/batch")
  async takeVerses(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Body(new ZodPipe(TakeVerses)) body: z.infer<typeof TakeVerses>,
  ): Promise<{ saved: number }> {
    return this.compilations.takeVerses(await this.user(headers), slug, body.choices);
  }

  /** Renames it: `{title?, abbreviation?}`. A new abbreviation moves it to a new slug. */
  @Patch(":slug")
  async rename(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Body(new ZodPipe(Rename)) body: z.infer<typeof Rename>,
  ): Promise<CompilationView> {
    return this.compilations.rename(await this.user(headers), slug, body);
  }

  @Delete(":slug")
  @HttpCode(204)
  async remove(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
  ): Promise<void> {
    const user = await this.user(headers);
    // Its editions' rows go with it; their PDFs are in the file store, so they're deleted first.
    await this.builds.removeCompilationFiles(user, slug);
    await this.compilations.remove(user, slug);
  }

  @Post(":slug/rules")
  async addRule(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Body(new ZodPipe(NewRule)) body: z.infer<typeof NewRule>,
  ): Promise<CompilationView> {
    return this.compilations.addRule(await this.user(headers), slug, body);
  }

  /**
   * A new base for one whole section (`ot`, `nt`, `additional`; `{source}`), throwing away
   * every choice within it.
   */
  @Put(":slug/sections/:section/source")
  async replaceSection(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("section", new ZodPipe(z.enum(SECTIONS))) section: (typeof SECTIONS)[number],
    @Body(new ZodPipe(BookSource)) body: z.infer<typeof BookSource>,
  ): Promise<CompilationView> {
    return this.compilations.replaceSection(await this.user(headers), slug, section, body.source);
  }

  /**
   * A new base for one whole book (`{source}`), throwing away every narrower choice within it.
   */
  @Put(":slug/books/:book/source")
  async replaceBook(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("book", new ZodPipe(BookId)) book: string,
    @Body(new ZodPipe(BookSource)) body: z.infer<typeof BookSource>,
  ): Promise<CompilationView> {
    return this.compilations.replaceBook(await this.user(headers), slug, book, body.source);
  }

  /**
   * A new source for one whole chapter (`Gen.1`, `{source}`), throwing away every narrower
   * choice within it.
   */
  @Put(":slug/chapters/:chapter/source")
  async replaceChapter(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("chapter", new ZodPipe(ChapterId)) chapter: string,
    @Body(new ZodPipe(BookSource)) body: z.infer<typeof BookSource>,
  ): Promise<CompilationView> {
    return this.compilations.replaceChapter(await this.user(headers), slug, chapter, body.source);
  }

  @Delete(":slug/rules/:rule")
  async removeRule(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("rule", new ZodPipe(z.uuid())) rule: string,
  ): Promise<CompilationView> {
    return this.compilations.removeRule(await this.user(headers), slug, rule);
  }

  /** The verse editor's view of one verse: `?ref=Genesis 1:3`. */
  @Get(":slug/verses")
  async verse(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Query(new ZodPipe(PassageQuery)) query: z.infer<typeof PassageQuery>,
  ): Promise<VerseEditorView> {
    return this.compilations.verse(await this.user(headers), slug, query.ref);
  }

  @Post(":slug/verses")
  async saveVerse(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Body(new ZodPipe(VerseChoice)) body: z.infer<typeof VerseChoice>,
  ): Promise<{ choice: VerseChoiceView; changes: number }> {
    return this.compilations.saveVerse(await this.user(headers), slug, body);
  }

  /** Starts a session of writing the user's own rendering (domain-model §2.3.1). */
  @Post(":slug/journals")
  async startJournal(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Body(new ZodPipe(NewJournal)) body: z.infer<typeof NewJournal>,
  ): Promise<{ id: string; text: string }> {
    return this.compilations.startJournal(await this.user(headers), slug, body.reference);
  }

  @Post(":slug/journals/:journal/events")
  @HttpCode(200)
  async recordEvents(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("journal", new ZodPipe(z.uuid())) journal: string,
    @Body(new ZodPipe(JournalEvents)) body: z.infer<typeof JournalEvents>,
  ): Promise<{ events: number; length: number }> {
    return this.compilations.recordEvents(await this.user(headers), slug, journal, body.events);
  }

  /** Declares a pasted rendering the user's own. */
  @Post(":slug/verses/:verse/declaration")
  @HttpCode(200)
  async declareVerse(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("verse", new ZodPipe(z.uuid())) verse: string,
    @Body(new ZodPipe(Declaration)) body: z.infer<typeof Declaration>,
  ): Promise<{ choice: VerseChoiceView }> {
    return {
      choice: await this.compilations.declareVerse(
        await this.user(headers),
        slug,
        verse,
        body.statement,
      ),
    };
  }

  /**
   * Changes one of a verse's translator's notes (editing the verse if it was taken unchanged);
   * returns the verse's notes as they are now.
   */
  @Post(":slug/notes")
  @HttpCode(200)
  async changeNote(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Body(new ZodPipe(NoteRequest)) body: z.infer<typeof NoteRequest>,
  ): Promise<{ notes: NoteEditView[] }> {
    return {
      notes: await this.compilations.changeNote(
        await this.user(headers),
        slug,
        body.reference,
        body.change,
      ),
    };
  }

  /** An own rendering's evidence bundle, as a file to keep. */
  @Get(":slug/verses/:verse/evidence")
  async evidence(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("verse", new ZodPipe(z.uuid())) verse: string,
    @Res({ passthrough: true }) reply: FastifyReplyLike,
  ): Promise<unknown> {
    const bundle = await this.compilations.evidence(await this.user(headers), slug, verse);
    const name = `evidence-${slug.toLowerCase()}-${bundle.verse.entered}.json`;
    reply.header("content-disposition", `attachment; filename="${name}"`);
    return bundle;
  }

  @Delete(":slug/verses/:verse")
  async removeVerse(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Param("verse", new ZodPipe(z.uuid())) verse: string,
  ): Promise<CompilationView> {
    return this.compilations.removeVerse(await this.user(headers), slug, verse);
  }

  @Get(":slug/books")
  async books(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
  ): Promise<{ books: unknown[] }> {
    return { books: await this.compilations.books(await this.user(headers), slug) };
  }

  /** A passage, read like a translation's: `?ref=Genesis 1`. Each verse names its source. */
  @Get(":slug/passages")
  async passage(
    @Headers() headers: Record<string, string>,
    @Param("slug", new ZodPipe(Slug)) slug: string,
    @Query(new ZodPipe(PassageQuery)) query: z.infer<typeof PassageQuery>,
  ): Promise<unknown> {
    return this.compilations.passage(await this.user(headers), slug, query.ref);
  }

  private user(headers: Record<string, string>): Promise<User> {
    return signedInUser(this.auth, this.db, headers);
  }
}
