import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  type ArrangeDocument,
  type Arrangement,
  arrangeJobId,
  BUILD_FILES,
  bookletOf,
  boostCharacters,
  checkArrangement,
  checkLayout,
  checkPageDesign,
  checkpointPrefix,
  describeCompilation,
  type FirstPage,
  FLIP_BLOCK,
  flipImage,
  flipJobId,
  flipPrefix,
  fullJobId,
  INNER_STEP,
  type LayoutSettings,
  layoutSettings,
  MAX_INSERT_PAGES,
  marginsWiden,
  type PageDesign,
  type PageVerses,
  PDF_FILES,
  type PdfFile,
  type Plan,
  PREVIEW_CHAPTERS,
  type PreviewChapters,
  type PreviewJob,
  type PrintSettings,
  planBook,
  previewImage,
  previewJobId,
  previewPrefix,
  printOf,
  printsBook,
  type SourceVerse,
  settingsKey,
  withinRelease,
  withPrint,
} from "@scripturetips/book";
import { PAGE_LIMITS, spreadClash, spreadFaces, takenPages } from "@scripturetips/book/page";
import {
  and,
  asc,
  checkpointPreview,
  desc,
  document as documentTable,
  edition,
  editionRelease,
  eq,
  gt,
  inArray,
  lt,
  ne,
  pageDesign,
  pageDesignVersion,
  pdfBuildRun,
  releaseCheckpoint,
  sql,
  storedFile,
} from "@scripturetips/db";
import { checkDesign, EMPTY_DESIGN, isDesign } from "@scripturetips/designer";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database, isUuidShaped } from "../database.ts";
import { readableBy } from "../documents/access.ts";
import { type EditionContent, EditionContentService } from "./edition-content.service.ts";
import {
  cleanUp,
  type Db,
  newDesign,
  type PageDesignView,
  placementsOf,
  releaseDesigns,
  releasePlacements,
  spreadsOf,
  type VersionView,
  versionsOf,
  withoutVersions,
  withVersionFor,
} from "./page-designs.ts";
import {
  chosenBooks,
  contentIndex,
  credited,
  type HeldContent,
  noteSources,
} from "./release-content.ts";
import { type ReleaseRow, ReleasesService } from "./releases.service.ts";
import type { BuildSettings } from "./settings.ts";
import { BUILD_SETTINGS } from "./tokens.ts";

/** A release keeps at most this many checkpoints, the oldest dropped (book-designer.md §8). */
export const MAX_CHECKPOINTS = 50;

/**
 * The characters a verse prints: the text in its markup, its strings and each element's
 * `content`, not the element's type, marker or attributes (a word's Strong's number).
 */
function wordingLength(content: unknown): number {
  if (typeof content === "string") return content.length;
  if (Array.isArray(content)) return content.reduce((n: number, c) => n + wordingLength(c), 0);
  if (content && typeof content === "object" && "content" in content)
    return wordingLength(content.content);
  return 0;
}

/**
 * A quick preview's chapters of a book: its first ones, whole, until they hold `characters`
 * (more than its two pages can), so both pages are full. At least one.
 */
export function boostChapters(
  chapters: readonly { readonly verses: readonly { readonly content: unknown }[] }[],
  characters: number,
): number {
  let held = 0;
  for (const [i, ch] of chapters.entries()) {
    held += ch.verses.reduce((n, v) => n + wordingLength(v.content), 0);
    if (held >= characters) return i + 1;
  }
  return chapters.length;
}

/**
 * The publishing declaration's wording, by version (book-designer.md §8): the web app shows the
 * current one, and a release keeps which it accepted. A new wording takes the next version.
 */
export const DECLARATION_VERSION = 1;

type CheckpointRow = typeof releaseCheckpoint.$inferSelect;
type PreviewRow = typeof checkpointPreview.$inferSelect;

export interface CheckpointView {
  readonly id: string;
  readonly settings: LayoutSettings;
  readonly createdAt: string;
  /** The full PDF build: `none` until it's asked for. */
  readonly status: CheckpointRow["status"];
  readonly pages: number | null;
  /** The cover's spine width, in mm. */
  readonly spine: number | null;
  readonly renderer: string | null;
  /** The inner margin as printed, in mm. */
  readonly innerMargin: number | null;
  readonly error: string | null;
  /** Its print or reading PDF has been downloaded: it may be published. */
  readonly downloaded: boolean;
  /**
   * Its arrangement (book-designer.md §6.6): the saves so far (0: none), the save its PDFs were
   * made with, and making them again. Its PDFs may be downloaded only when the two agree.
   */
  readonly arrangement: {
    readonly revision: number;
    readonly made: number;
    readonly status: CheckpointRow["arrangeStatus"];
    readonly error: string | null;
  };
  /** Its PDFs are made, with its arrangement: they may be downloaded. */
  readonly ready: boolean;
  /**
   * How it's printed now (packages/book `PrintSettings`): its own, or the settings' (the
   * checkpoint's settings keep the ones it was made with, which aren't part of its identity).
   */
  readonly print: PrintSettings;
  /**
   * Its binding changed what the text is set with (the inside margin widens for some): it needs
   * a new build, not only arranging again.
   */
  readonly needsBuild: boolean;
}

/** A built checkpoint's arrangement, the plan it makes, and the text's page map. */
export interface ArrangementView {
  readonly checkpoint: CheckpointView;
  readonly arrangement: Arrangement;
  readonly plan: Plan;
  readonly map: readonly PageVerses[];
  /** The page design versions its picture pages place, by ID, sized for its page (designer.md §9). */
  readonly versions: Readonly<Record<string, VersionView>>;
}

export interface PreviewView {
  readonly checkpointId: string;
  readonly book: string;
  readonly boost: boolean;
  readonly first: FirstPage;
  readonly status: PreviewRow["status"];
  /** The book's page count; null in quick mode. */
  readonly pages: number | null;
  /** The page images there are, `1` to this. */
  readonly images: number;
  readonly error: string | null;
}

export interface PreviewRequest {
  readonly settings: LayoutSettings;
  readonly book: string;
  readonly boost: boolean;
  readonly first: FirstPage;
}

/** Holds a release's row until the transaction ends: its page designs change one at a time. */
const lockRelease = (tx: Db, releaseId: string) =>
  tx
    .select({ id: editionRelease.id })
    .from(editionRelease)
    .where(eq(editionRelease.id, releaseId))
    .for("update");

/** JSON with its keys in order: jsonb doesn't keep the order a value was written in. */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );

const pending = (status: string) => status === "queued" || status === "building";

/** How a checkpoint is printed: its own print settings, or its settings'. */
const printOfRow = (r: CheckpointRow): PrintSettings =>
  (r.print as PrintSettings | null) ?? printOf(layoutSettings(r.settings as LayoutSettings).format);

/** The checkpoint's format as it's printed. */
const formatOfRow = (r: CheckpointRow) =>
  withPrint(layoutSettings(r.settings as LayoutSettings).format, printOfRow(r));

/** A binding that widens the inside margin was moved to or from since its text was set. */
const needsBuild = (r: CheckpointRow): boolean =>
  r.status === "done" &&
  r.textBinding !== null &&
  marginsWiden(r.textBinding as PrintSettings["binding"]) !== marginsWiden(printOfRow(r).binding);

/** Its PDFs are made, with the arrangement saved last, and nothing is making them again. */
const ready = (r: CheckpointRow) =>
  r.status === "done" &&
  !needsBuild(r) &&
  !pending(r.arrangeStatus) &&
  r.arrangedRevision === r.arrangementRevision;

const EMPTY: Arrangement = { fixed: {}, inserts: [] };

const checkpointView = (r: CheckpointRow): CheckpointView => ({
  id: r.id,
  settings: layoutSettings(r.settings as LayoutSettings),
  createdAt: r.createdAt.toISOString(),
  status: r.status,
  pages: r.pages,
  spine: r.spine,
  renderer: r.renderer,
  innerMargin: r.innerMargin,
  error: r.error,
  downloaded: r.downloadedAt !== null,
  arrangement: {
    revision: r.arrangementRevision,
    made: r.arrangedRevision,
    status: r.arrangeStatus,
    error: r.arrangeError,
  },
  ready: ready(r),
  print: printOfRow(r),
  needsBuild: needsBuild(r),
});

const previewView = (r: PreviewRow): PreviewView => ({
  checkpointId: r.checkpointId,
  book: r.book,
  boost: r.boost,
  first: r.first,
  status: r.status,
  pages: r.pages,
  images: r.status === "done" ? (r.images ?? 0) : 0,
  error: r.error,
});

const jobOf = (r: Pick<PreviewRow, "checkpointId" | "book" | "boost" | "first">): PreviewJob => ({
  checkpointId: r.checkpointId,
  book: r.book,
  boost: r.boost,
  first: r.first,
});

/**
 * A draft release's checkpoints (book-designer.md §8): previewing a book with settings saves
 * them as a checkpoint, if none has them; a checkpoint's full PDF build makes its three PDFs;
 * downloading the print or reading PDF lets the release be published, which locks it and keeps
 * only that checkpoint's PDFs. A build is private, for the user's own use, so only the license
 * problems that forbid any use or change stop it (domain-model §7).
 */
@Injectable()
export class CheckpointsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(BUILD_SETTINGS) private readonly settings: BuildSettings,
    @Inject(ReleasesService) private readonly releases: ReleasesService,
  ) {}

  /** The release's checkpoints, newest first, their builds brought up to date. */
  async list(owner: User, releaseId: string): Promise<CheckpointView[]> {
    const { release } = await this.releases.own(owner, releaseId);
    const rows = await this.db
      .select()
      .from(releaseCheckpoint)
      .where(eq(releaseCheckpoint.releaseId, release.id))
      .orderBy(desc(releaseCheckpoint.createdAt), desc(releaseCheckpoint.id));
    return (await this.refresh(rows)).map(checkpointView);
  }

  /**
   * Previews a book of a draft release with settings: saves them as a checkpoint if none has
   * them (dropping the oldest past the limit), and queues the preview unless it's made already.
   * One preview at a time per user.
   */
  async preview(
    owner: User,
    releaseId: string,
    input: PreviewRequest,
  ): Promise<{ checkpoint: CheckpointView; preview: PreviewView }> {
    const { release } = await this.draft(owner, releaseId);
    const held = release.content as HeldContent;
    const notes = await noteSources(this.db, release);
    // Kept to what the release holds: ids it doesn't have would make another checkpoint.
    const settings = layoutSettings({
      ...input.settings,
      content: withinRelease(input.settings.content, contentIndex(held, notes)),
    });
    const problem = checkLayout(settings);
    if (problem) throw new BadRequestException({ code: problem });
    if (!held.contents.some((b) => b.osis === input.book))
      throw new NotFoundException({ code: "unknown-book" });
    if (!printsBook(settings.content, input.book))
      throw new BadRequestException({ code: "book-left-out" });
    const checkpoint = await this.checkpoint(release, settings);
    const key = {
      checkpointId: checkpoint.id,
      book: input.book,
      boost: input.boost,
      first: input.first,
    };
    const [found] = await this.db.select().from(checkpointPreview).where(this.previewWhere(key));
    const [current] = found ? await this.refreshPreviews([found]) : [];
    if (
      current &&
      (pending(current.status) || (current.status === "done" && (await this.hasImages(current))))
    )
      return { checkpoint: checkpointView(checkpoint), preview: previewView(current) };
    await this.onePreviewAtATime(owner);
    // Only the book, and in quick mode only enough of its first chapters to fill two pages.
    const read = await this.releases.content(release, input.book);
    // What the checkpoint prints of it: the notes left out taken away (book-designer.md §8).
    const chosen = {
      ...read,
      books: chosenBooks(read.books, held, settings.content),
      attributions: credited(read.attributions, notes, settings.content),
    };
    if (input.boost)
      for (const b of chosen.books)
        b.chapters.splice(boostChapters(b.chapters, boostCharacters(settings.format)));
    const job: PreviewJob = jobOf(key);
    const book = describe(chosen, settings, "scripture");
    await this.settings.store.put(
      `${previewPrefix(job)}book.json`,
      JSON.stringify(book),
      BUILD_FILES["book.json"],
    );
    const queue = input.boost ? this.settings.queues.boost : this.settings.queues.preview;
    await queue.remove(previewJobId(job));
    await queue.add(previewJobId(job), job);
    const values = {
      status: "queued" as const,
      pages: null,
      images: null,
      error: null,
      requestedBy: owner.id,
      requestedAt: new Date(),
      finishedAt: null,
    };
    const [row] = await this.db
      .insert(checkpointPreview)
      .values({ ...key, ...values })
      .onConflictDoUpdate({
        target: [
          checkpointPreview.checkpointId,
          checkpointPreview.book,
          checkpointPreview.boost,
          checkpointPreview.first,
        ],
        set: values,
      })
      .returning();
    if (!row) throw new Error("no preview");
    return { checkpoint: checkpointView(checkpoint), preview: previewView(row) };
  }

  /** A preview, brought up to date with its queue. */
  async previewState(
    owner: User,
    releaseId: string,
    key: Omit<PreviewJob, never>,
  ): Promise<PreviewView> {
    const row = await this.previewRow(owner, releaseId, key);
    const [current] = await this.refreshPreviews([row]);
    return previewView(current ?? row);
  }

  /**
   * The chapters on each of a preview's page images (`PreviewChapters`); null for a preview made
   * before they were kept, or not done.
   */
  async previewChapters(
    owner: User,
    releaseId: string,
    key: PreviewJob,
  ): Promise<PreviewChapters | null> {
    const [row] = await this.refreshPreviews([await this.previewRow(owner, releaseId, key)]);
    if (row?.status !== "done") return null;
    const file = await this.settings.store.get(`${previewPrefix(jobOf(row))}${PREVIEW_CHAPTERS}`);
    if (!file) return null;
    return JSON.parse(new TextDecoder().decode(file.body)) as PreviewChapters;
  }

  /** A preview's page image `n` (from 1). */
  async previewPage(owner: User, releaseId: string, key: PreviewJob, n: number) {
    const row = await this.previewRow(owner, releaseId, key);
    if (row.status !== "done" || n < 1 || n > (row.images ?? 0))
      throw new NotFoundException({ code: "file-not-ready" });
    const file = await this.settings.store.get(`${previewPrefix(jobOf(row))}${previewImage(n)}`);
    if (!file) throw new NotFoundException({ code: "file-not-ready" });
    return file;
  }

  /**
   * Makes sure a block of page images of the checkpoint's kept text is there, for flipping
   * through its booklets (book-designer.md §6.6): `done` once the block's first page is kept,
   * else queued (once: the queue ignores a job it still holds) and `waiting`, or `failed`.
   */
  async flipBlock(
    owner: User,
    releaseId: string,
    id: string,
    block: number,
  ): Promise<{ state: "done" | "waiting" | "failed"; error: string | null }> {
    const { release } = await this.draft(owner, releaseId);
    const [row] = await this.refresh([await this.row(release.id, id)]);
    if (!row || row.status !== "done" || !(await this.hasText(row.id)))
      throw new ConflictException({ code: "text-missing" });
    const first = block * FLIP_BLOCK + 1;
    if (await this.settings.store.get(flipImage(row.id, first)))
      return { state: "done", error: null };
    const queue = this.settings.queues.flip;
    const job = { checkpointId: row.id, block };
    const state = await queue.state(flipJobId(job));
    if (state?.state === "failed") return { state: "failed", error: state.error };
    // A finished job with no image is a block past the book's end: nothing to wait for.
    if (state?.state === "completed") return { state: "done", error: null };
    await queue.add(flipJobId(job), job);
    return { state: "waiting", error: null };
  }

  /** A page image of the checkpoint's kept text (page from 1). */
  async flipPage(owner: User, releaseId: string, id: string, page: number) {
    const { release } = await this.draft(owner, releaseId);
    const row = await this.row(release.id, id);
    const file = await this.settings.store.get(flipImage(row.id, page));
    if (!file) throw new NotFoundException({ code: "file-not-ready" });
    return file;
  }

  /** Deletes a draft's checkpoint, its settings and its files. Not while it's being built. */
  async remove(owner: User, releaseId: string, id: string): Promise<void> {
    const { release } = await this.draft(owner, releaseId);
    const row = await this.row(release.id, id);
    await this.notBusy([row]);
    await this.settings.store.removeAll(checkpointPrefix(row.id));
    await this.db.delete(releaseCheckpoint).where(eq(releaseCheckpoint.id, row.id));
    await this.cleanUpLocked(release.id);
  }

  /**
   * Queues the full PDF build of a draft's checkpoint: the whole release in its settings. Not
   * where its PDFs are there already (the same settings would make the same files). One full
   * build at a time per user, and at most the daily limit (vision §7.1).
   */
  async build(owner: User, releaseId: string, id: string): Promise<CheckpointView> {
    const { release } = await this.draft(owner, releaseId);
    const [row] = await this.refresh([await this.row(release.id, id)]);
    if (!row) throw new NotFoundException({ code: "unknown-checkpoint" });
    if (pending(row.status)) throw new ConflictException({ code: "build-in-progress" });
    if (pending(row.arrangeStatus)) throw new ConflictException({ code: "build-in-progress" });
    const choice = layoutSettings(row.settings as LayoutSettings).content;
    if ((release.content as HeldContent).contents.every((b) => !printsBook(choice, b.osis)))
      throw new BadRequestException({ code: "nothing-to-build" });
    // A build from before the text was kept (book-designer.md §6.6) may be made again, to arrange.
    if (
      row.status === "done" &&
      !needsBuild(row) &&
      (await this.hasFiles(row.id)) &&
      (await this.hasText(row.id))
    )
      throw new ConflictException({ code: "file-exists" });
    await this.mayBuild(owner);
    // The text is set again: the page images of the one kept before are out of date.
    await this.settings.store.removeAll(flipPrefix(row.id));
    // Answered at once: the book's description is written apart from the API, one Bible book at
    // a time (apps/api/src/prepare), and the job then waits for a remote worker. The job goes in
    // before the checkpoint is marked as waiting for it: one marked so without
    // a job is taken as lost.
    const queue = this.settings.queues.full;
    await queue.remove(fullJobId({ checkpointId: row.id }));
    await queue.add(fullJobId({ checkpointId: row.id }), { checkpointId: row.id });
    await this.db.insert(pdfBuildRun).values({ userId: owner.id });
    const [queued] = await this.db
      .update(releaseCheckpoint)
      .set({
        status: "queued",
        pages: null,
        spine: null,
        renderer: null,
        innerMargin: null,
        error: null,
        buildRequestedAt: new Date(),
        builtAt: null,
        downloadedAt: null,
        arrangedRevision: 0,
        arrangeStatus: "none",
        arrangeError: null,
        // Set with this binding: its print settings are baked into book.json when it's prepared.
        textBinding: printOfRow(row).binding,
      })
      .where(eq(releaseCheckpoint.id, row.id))
      .returning();
    if (!queued) throw new NotFoundException({ code: "unknown-checkpoint" });
    return checkpointView(queued);
  }

  /**
   * Saves how a checkpoint is printed (book-designer.md §6.6): its binding, paper thickness and
   * booklets, checked as part of its layout. They make no new checkpoint or preview. Built, its
   * PDFs are out of date until made again (and its binding may need a new build:
   * `needsBuild`); not while it's being built or made again.
   */
  async savePrint(
    owner: User,
    releaseId: string,
    id: string,
    print: PrintSettings,
  ): Promise<CheckpointView> {
    const { release } = await this.draft(owner, releaseId);
    const [row] = await this.refresh([await this.row(release.id, id)]);
    if (!row) throw new NotFoundException({ code: "unknown-checkpoint" });
    if (pending(row.status)) throw new ConflictException({ code: "build-in-progress" });
    if (pending(row.arrangeStatus)) throw new ConflictException({ code: "arrange-in-progress" });
    const layout = layoutSettings(row.settings as LayoutSettings);
    const problem = checkLayout({ ...layout, format: withPrint(layout.format, print) });
    if (problem) throw new BadRequestException({ code: problem });
    // Nothing changed (a field was only passed through): its PDFs stay as they are.
    if (canonical(printOfRow(row)) === canonical(print)) return checkpointView(row);
    const [saved] = await this.db
      .update(releaseCheckpoint)
      .set({
        print,
        // Built: its PDFs are made again, and downloaded again before it's published.
        ...(row.status === "done"
          ? {
              arrangementRevision: sql`${releaseCheckpoint.arrangementRevision} + 1`,
              downloadedAt: null,
            }
          : {}),
      })
      .where(eq(releaseCheckpoint.id, row.id))
      .returning();
    if (!saved) throw new NotFoundException({ code: "unknown-checkpoint" });
    return checkpointView(saved);
  }

  /**
   * A built checkpoint's arrangement (book-designer.md §6.6): the one saved last (none at first),
   * the plan it makes of the text, and the text's page map.
   */
  async arrangement(owner: User, releaseId: string, id: string): Promise<ArrangementView> {
    const { release } = await this.draft(owner, releaseId);
    const [row] = await this.refresh([await this.row(release.id, id)]);
    if (!row) throw new NotFoundException({ code: "unknown-checkpoint" });
    return this.arrangementView(row, await this.pageMap(row));
  }

  /** A checkpoint's arrangement as the API gives it, with the page designs it places. */
  private async arrangementView(
    row: CheckpointRow,
    map: readonly PageVerses[],
    db: Db = this.db,
  ): Promise<ArrangementView> {
    const arrangement = (row.arrangement as Arrangement | null) ?? EMPTY;
    const placed = placementsOf(row.id, arrangement).map((p) => p.version);
    return {
      checkpoint: checkpointView(row),
      arrangement,
      plan: this.plan(row, map, arrangement),
      map,
      versions: await versionsOf(db, row.releaseId, placed, formatOfRow(row).width),
    };
  }

  /**
   * Saves a built checkpoint's arrangement, checked against its text (anchors are worked out here,
   * from the page map). Its PDFs are then out of date until they're made again (`arrange`), and
   * must be downloaded again before it's published. Not while they're being made.
   */
  async saveArrangement(
    owner: User,
    releaseId: string,
    id: string,
    body: unknown,
  ): Promise<ArrangementView> {
    const { release } = await this.draft(owner, releaseId);
    const [row] = await this.refresh([await this.row(release.id, id)]);
    if (!row) throw new NotFoundException({ code: "unknown-checkpoint" });
    if (pending(row.arrangeStatus)) throw new ConflictException({ code: "arrange-in-progress" });
    const map = await this.pageMap(row);
    const format = formatOfRow(row);
    const checked = checkArrangement(body, {
      textLeaves: Math.ceil(map.length / 2),
      sheets: format.binding === "saddle" ? (bookletOf(format)?.sheets ?? 0) : 0,
      map,
    });
    if ("problem" in checked) throw new BadRequestException({ code: checked.problem });
    const saved = await this.db.transaction(async (tx) => {
      await lockRelease(tx, release.id);
      // The page designs it places must be the release's own (designer.md §9), and still there.
      const placed = placementsOf(row.id, checked.arrangement).map((p) => p.version);
      const versions = await versionsOf(tx, release.id, placed, format.width);
      if (placed.some((v) => !versions[v]))
        throw new BadRequestException({ code: "design-invalid" });
      // A spread takes the page after its own, which can hold nothing else; one newly placed
      // must fall on facing pages (designer.md §5.1). One whose pages stopped facing stays, split.
      const spreads = spreadsOf(versions);
      if (spreadClash(checked.arrangement.inserts, spreads))
        throw new BadRequestException({ code: "design-invalid" });
      const [before] = await tx
        .select({ arrangement: releaseCheckpoint.arrangement })
        .from(releaseCheckpoint)
        .where(eq(releaseCheckpoint.id, row.id));
      const was = (before?.arrangement as Arrangement | null) ?? EMPTY;
      const plan = this.plan(row, map, checked.arrangement);
      for (const i of checked.arrangement.inserts)
        for (const [page, v] of Object.entries(i.pages ?? {})) {
          if (!spreads.has(v)) continue;
          if (was.inserts.find((x) => x.id === i.id)?.pages?.[page] === v) continue;
          if (!spreadFaces(plan.pages, i.id, Number(page)))
            throw new ConflictException({ code: "spread-not-facing" });
        }
      const [updated] = await tx
        .update(releaseCheckpoint)
        .set({
          arrangement: checked.arrangement,
          arrangementRevision: sql`${releaseCheckpoint.arrangementRevision} + 1`,
          downloadedAt: null,
        })
        .where(eq(releaseCheckpoint.id, row.id))
        .returning();
      if (!updated) throw new NotFoundException({ code: "unknown-checkpoint" });
      // A design taken off its last page keeps only its latest version.
      await cleanUp(tx, release.id);
      return updated;
    });
    return this.arrangementView(saved, map);
  }

  // Page designs (docs/designer.md §9): the release's own, placed by version.

  /**
   * Saves a picture page's design in one checkpoint, copying on write: the version the page places
   * is changed in place when no other page places it, else the page gets a new version of the same
   * design, so every other page, in this checkpoint or another, stays as it was left. A page with
   * none gets a new design. Null, or a design with nothing on it, leaves the page blank. Its PDFs
   * are then out of date, as after any change to its arrangement.
   */
  async savePage(
    owner: User,
    releaseId: string,
    id: string,
    target: { readonly insert: string; readonly page: number },
    body: unknown,
  ): Promise<ArrangementView> {
    const { release } = await this.draft(owner, releaseId);
    const [row] = await this.refresh([await this.row(release.id, id)]);
    if (!row) throw new NotFoundException({ code: "unknown-checkpoint" });
    if (pending(row.arrangeStatus)) throw new ConflictException({ code: "arrange-in-progress" });
    if (target.page >= MAX_INSERT_PAGES) throw new NotFoundException({ code: "unknown-page" });
    const content = body === null ? null : checkPageDesign(body);
    if (body !== null && !content) throw new BadRequestException({ code: "design-invalid" });
    const given = content && !(isDesign(content) && content.layers.length === 0) ? content : null;
    if (given) {
      const found = await this.documentsOf(owner.id, [given]);
      if ("problem" in found) throw new BadRequestException({ code: found.problem });
    }
    const map = await this.pageMap(row);
    const width = formatOfRow(row).width;
    const saved = await this.db.transaction(async (tx) => {
      await lockRelease(tx, release.id);
      const [current] = await tx
        .select()
        .from(releaseCheckpoint)
        .where(eq(releaseCheckpoint.id, row.id));
      if (!current) throw new NotFoundException({ code: "unknown-checkpoint" });
      const arrangement = (current.arrangement as Arrangement | null) ?? EMPTY;
      const insert = arrangement.inserts.find((i) => i.id === target.insert);
      if (!insert) throw new NotFoundException({ code: "unknown-insert" });
      const insertPages = this.plan(current, map, arrangement).insertPages[insert.id] ?? 0;
      if (target.page >= insertPages) throw new NotFoundException({ code: "unknown-page" });
      const key = String(target.page);
      const here = await versionsOf(tx, release.id, Object.values(insert.pages ?? {}), width);
      // The page after a spread is the spread's (designer.md §5.1).
      if (takenPages([insert], spreadsOf(here)).get(insert.id)?.has(target.page))
        throw new ConflictException({ code: "page-taken" });
      const placed = insert.pages?.[key];
      const owned = placed ? here[placed] : undefined;
      // A spread emptied stays a spread, with nothing on it.
      const design = given === null && owned?.spread ? EMPTY_DESIGN : given;
      let version: string | null = null;
      if (design) {
        if (!owned || !placed) version = (await newDesign(tx, release.id, design, width)).version;
        else {
          const elsewhere = (await releasePlacements(tx, release.id)).some(
            (p) =>
              p.version === placed &&
              !(p.checkpoint === row.id && p.insert === target.insert && p.page === target.page),
          );
          if (!elsewhere) {
            await tx
              .update(pageDesignVersion)
              .set({ content: design, width, updatedAt: new Date() })
              .where(eq(pageDesignVersion.id, placed));
            version = placed;
          } else {
            const [made] = await tx
              .insert(pageDesignVersion)
              .values({ designId: owned.design, content: design, width })
              .returning({ id: pageDesignVersion.id });
            version = made?.id ?? null;
          }
        }
      }
      const pages: Record<string, string> = { ...insert.pages };
      if (version) pages[key] = version;
      else delete pages[key];
      const { pages: _, ...rest } = insert;
      const changed = Object.keys(pages).length > 0 ? { ...rest, pages } : rest;
      const [updated] = await tx
        .update(releaseCheckpoint)
        .set({
          arrangement: {
            ...arrangement,
            inserts: arrangement.inserts.map((i) => (i.id === insert.id ? changed : i)),
          },
          arrangementRevision: sql`${releaseCheckpoint.arrangementRevision} + 1`,
          downloadedAt: null,
        })
        .where(eq(releaseCheckpoint.id, row.id))
        .returning();
      if (!updated) throw new NotFoundException({ code: "unknown-checkpoint" });
      await cleanUp(tx, release.id);
      return updated;
    });
    return this.arrangementView(saved, map);
  }

  /**
   * Makes a picture page a spread across it and the page after, or one page again (designer.md
   * §5.1), with the design converted for its new canvas (`design`, by the editor: packages/book
   * `toSpread`, `toPage`). It becomes a new design, placed on the page; a spread takes the page
   * after, whose own design is taken off it (and kept in the release's list). The design the page
   * had is deleted when this page was its only one, so going back and forth leaves nothing behind.
   * A spread needs the two pages to face.
   */
  async setSpread(
    owner: User,
    releaseId: string,
    id: string,
    target: { readonly insert: string; readonly page: number },
    body: unknown,
  ): Promise<ArrangementView> {
    const { release } = await this.draft(owner, releaseId);
    const [row] = await this.refresh([await this.row(release.id, id)]);
    if (!row) throw new NotFoundException({ code: "unknown-checkpoint" });
    if (pending(row.arrangeStatus)) throw new ConflictException({ code: "arrange-in-progress" });
    if (target.page >= MAX_INSERT_PAGES) throw new NotFoundException({ code: "unknown-page" });
    const x = body as { spread?: unknown; design?: unknown } | null;
    const design = checkDesign(x?.design, PAGE_LIMITS);
    if (typeof x?.spread !== "boolean" || !design)
      throw new BadRequestException({ code: "design-invalid" });
    const spread = x.spread;
    const found = await this.documentsOf(owner.id, [design]);
    if ("problem" in found) throw new BadRequestException({ code: found.problem });
    const map = await this.pageMap(row);
    const width = formatOfRow(row).width;
    const saved = await this.db.transaction(async (tx) => {
      await lockRelease(tx, release.id);
      const [current] = await tx
        .select()
        .from(releaseCheckpoint)
        .where(eq(releaseCheckpoint.id, row.id));
      if (!current) throw new NotFoundException({ code: "unknown-checkpoint" });
      const arrangement = (current.arrangement as Arrangement | null) ?? EMPTY;
      const insert = arrangement.inserts.find((i) => i.id === target.insert);
      if (!insert) throw new NotFoundException({ code: "unknown-insert" });
      const plan = this.plan(current, map, arrangement);
      if (target.page >= (plan.insertPages[insert.id] ?? 0))
        throw new NotFoundException({ code: "unknown-page" });
      const here = await versionsOf(tx, release.id, Object.values(insert.pages ?? {}), width);
      if (takenPages([insert], spreadsOf(here)).get(insert.id)?.has(target.page))
        throw new ConflictException({ code: "page-taken" });
      if (spread && !spreadFaces(plan.pages, insert.id, target.page))
        throw new ConflictException({ code: "spread-not-facing" });
      const key = String(target.page);
      const old = insert.pages?.[key];
      const made = await newDesign(tx, release.id, design, width, spread);
      const pages: Record<string, string> = { ...insert.pages, [key]: made.version };
      if (spread) delete pages[String(target.page + 1)];
      const [updated] = await tx
        .update(releaseCheckpoint)
        .set({
          arrangement: {
            ...arrangement,
            inserts: arrangement.inserts.map((i) => (i.id === insert.id ? { ...i, pages } : i)),
          },
          arrangementRevision: sql`${releaseCheckpoint.arrangementRevision} + 1`,
          downloadedAt: null,
        })
        .where(eq(releaseCheckpoint.id, row.id))
        .returning();
      if (!updated) throw new NotFoundException({ code: "unknown-checkpoint" });
      // The page's old design, when this page was all it was on.
      const oldDesign = old ? here[old]?.design : undefined;
      if (oldDesign) {
        const versions = await tx
          .select({ id: pageDesignVersion.id })
          .from(pageDesignVersion)
          .where(eq(pageDesignVersion.designId, oldDesign));
        const ids = new Set(versions.map((v) => v.id));
        if (!(await releasePlacements(tx, release.id)).some((p) => ids.has(p.version)))
          await tx.delete(pageDesign).where(eq(pageDesign.id, oldDesign));
      }
      await cleanUp(tx, release.id);
      return updated;
    });
    return this.arrangementView(saved, map);
  }

  /** A release's page designs, published or not: each one's latest version and its pages. */
  async pageDesigns(owner: User, releaseId: string): Promise<PageDesignView[]> {
    const { release } = await this.releases.own(owner, releaseId);
    return releaseDesigns(this.db, release.id);
  }

  /**
   * The page designs of all the user's releases, for copying one in (designer.md §9): each
   * release that has any, with its edition and names, its designs' latest versions.
   */
  async allPageDesigns(owner: User) {
    const out = [];
    for (const release of await this.releases.all(owner)) {
      const designs = await releaseDesigns(this.db, release.id);
      if (designs.length === 0) continue;
      out.push({
        release: {
          id: release.id,
          edition: release.edition,
          version: release.version,
          name: release.name,
          label: release.label,
          publishedAt: release.publishedAt,
        },
        designs,
      });
    }
    return out;
  }

  /**
   * Copies a page design of any of the user's releases into a draft, as its latest version: a new
   * design, placed nowhere yet, independent from then on.
   */
  async copyPageDesign(owner: User, releaseId: string, from: string): Promise<PageDesignView[]> {
    const { release } = await this.draft(owner, releaseId);
    const [source] = await this.db.select().from(pageDesign).where(eq(pageDesign.id, from));
    if (!source) throw new NotFoundException({ code: "unknown-page-design" });
    // Another's design reads as none.
    await this.releases.own(owner, source.releaseId).catch(() => {
      throw new NotFoundException({ code: "unknown-page-design" });
    });
    // A frame whose document is gone, or isn't the user's to print, is emptied: the page couldn't
    // be saved or printed with it.
    const [found] = await releaseDesigns(this.db, source.releaseId).then((all) =>
      all.filter((d) => d.id === source.id),
    );
    if (!found) throw new NotFoundException({ code: "unknown-page-design" });
    const content = await this.withReadableAssets(owner.id, found.latest.content);
    await this.db.transaction(async (tx) => {
      await lockRelease(tx, release.id);
      await newDesign(tx, release.id, content, found.latest.width, found.spread);
    });
    return releaseDesigns(this.db, release.id);
  }

  /**
   * Deletes a draft's page design and all its versions. The pages placing it become blank: they're
   * taken out of their checkpoints' arrangements, whose PDFs are then out of date. Not while one of
   * those is being made.
   */
  async deletePageDesign(
    owner: User,
    releaseId: string,
    designId: string,
  ): Promise<PageDesignView[]> {
    const { release } = await this.draft(owner, releaseId);
    const versions = await this.versionsOfDesign(release.id, designId);
    await this.rewriteArrangements(
      release.id,
      (a) => withoutVersions(a, versions),
      async (tx) => {
        await tx.delete(pageDesign).where(eq(pageDesign.id, designId));
      },
    );
    return releaseDesigns(this.db, release.id);
  }

  /**
   * Places one version of a draft's page design on every page that places any of its versions
   * (*Use the latest*, or the version just made, on the other pages). Their checkpoints' PDFs are
   * then out of date. Not while one of those is being made.
   */
  async usePageVersion(
    owner: User,
    releaseId: string,
    designId: string,
    version: string,
  ): Promise<PageDesignView[]> {
    const { release } = await this.draft(owner, releaseId);
    const versions = await this.versionsOfDesign(release.id, designId);
    if (!versions.has(version)) throw new NotFoundException({ code: "unknown-page-design" });
    await this.rewriteArrangements(
      release.id,
      (a) => withVersionFor(a, versions, version),
      (tx) => cleanUp(tx, release.id),
    );
    return releaseDesigns(this.db, release.id);
  }

  /** A design with the frames whose documents the owner can't print emptied. */
  private async withReadableAssets(ownerId: string, content: PageDesign): Promise<PageDesign> {
    const ids = isDesign(content)
      ? content.layers.flatMap((l) => (l.type === "image" && l.asset ? [l.asset] : []))
      : content.document
        ? [content.document]
        : [];
    const shaped = ids.filter(isUuidShaped);
    const readable = new Set(
      shaped.length === 0
        ? []
        : (
            await this.db
              .select({ id: documentTable.id })
              .from(documentTable)
              .innerJoin(storedFile, eq(storedFile.id, documentTable.fileId))
              .where(
                and(
                  readableBy(ownerId),
                  inArray(documentTable.id, shaped),
                  eq(storedFile.status, "ready"),
                ),
              )
          ).map((r) => r.id),
    );
    if (!isDesign(content))
      return content.document && !readable.has(content.document)
        ? { ...content, document: null }
        : content;
    return {
      ...content,
      layers: content.layers.map((l) =>
        l.type === "image" && l.asset && !readable.has(l.asset) ? { ...l, asset: null } : l,
      ),
    };
  }

  /** Deletes the release's unplaced versions, holding its row (`cleanUp`). */
  private cleanUpLocked(releaseId: string): Promise<void> {
    return this.db.transaction(async (tx) => {
      await lockRelease(tx, releaseId);
      await cleanUp(tx, releaseId);
    });
  }

  /** The IDs of a release's page design's versions; a 404 when it isn't the release's. */
  private async versionsOfDesign(releaseId: string, designId: string): Promise<Set<string>> {
    const rows = await this.db
      .select({ id: pageDesignVersion.id })
      .from(pageDesignVersion)
      .innerJoin(pageDesign, eq(pageDesign.id, pageDesignVersion.designId))
      .where(and(eq(pageDesign.id, designId), eq(pageDesign.releaseId, releaseId)));
    if (rows.length === 0) throw new NotFoundException({ code: "unknown-page-design" });
    return new Set(rows.map((r) => r.id));
  }

  /**
   * Changes the arrangements of a release's checkpoints that `change` changes (it returns null for
   * the others), each saved again so its PDFs are out of date, then `after`, all at once. A 409
   * when one of them is being made again.
   */
  private async rewriteArrangements(
    releaseId: string,
    change: (arrangement: unknown) => Arrangement | null,
    after: (tx: Db) => Promise<unknown>,
  ): Promise<void> {
    const rows = await this.refresh(
      await this.db
        .select()
        .from(releaseCheckpoint)
        .where(eq(releaseCheckpoint.releaseId, releaseId)),
    );
    if (rows.some((r) => change(r.arrangement) !== null && pending(r.arrangeStatus)))
      throw new ConflictException({ code: "arrange-in-progress" });
    await this.db.transaction(async (tx) => {
      await lockRelease(tx, releaseId);
      const current = await tx
        .select()
        .from(releaseCheckpoint)
        .where(eq(releaseCheckpoint.releaseId, releaseId));
      for (const r of current) {
        const next = change(r.arrangement);
        if (!next) continue;
        await tx
          .update(releaseCheckpoint)
          .set({
            arrangement: next,
            arrangementRevision: sql`${releaseCheckpoint.arrangementRevision} + 1`,
            downloadedAt: null,
          })
          .where(eq(releaseCheckpoint.id, r.id));
      }
      await after(tx);
    });
  }

  /** Queues making a built checkpoint's PDFs again with the arrangement saved last. */
  async arrange(owner: User, releaseId: string, id: string): Promise<CheckpointView> {
    const { release } = await this.draft(owner, releaseId);
    const [row] = await this.refresh([await this.row(release.id, id)]);
    if (!row) throw new NotFoundException({ code: "unknown-checkpoint" });
    if (pending(row.arrangeStatus)) throw new ConflictException({ code: "arrange-in-progress" });
    await this.pageMap(row);
    if (row.arrangedRevision === row.arrangementRevision)
      throw new ConflictException({ code: "file-exists" });
    return checkpointView(await this.queueArrange(row));
  }

  /**
   * One of a checkpoint's PDFs, for a draft. Downloading the print or the reading PDF lets the
   * release be published (the cover alone doesn't).
   */
  async file(owner: User, releaseId: string, id: string, name: PdfFile) {
    const { release, edition: e } = await this.draft(owner, releaseId);
    const [row] = await this.refresh([await this.row(release.id, id)]);
    if (!row || !ready(row)) throw new NotFoundException({ code: "file-not-ready" });
    const file = await this.settings.store.get(`${checkpointPrefix(row.id)}${name}`);
    if (!file) throw new NotFoundException({ code: "file-not-ready" });
    if (name !== "cover.pdf" && !row.downloadedAt)
      await this.db
        .update(releaseCheckpoint)
        .set({ downloadedAt: new Date() })
        .where(eq(releaseCheckpoint.id, row.id));
    return { ...file, name: `${e.slug ?? "edition"}-draft-${name}` };
  }

  /** The sizes of a draft checkpoint's PDFs in bytes, for *Export PDF* (null: not there). */
  async fileSizes(
    owner: User,
    releaseId: string,
    id: string,
  ): Promise<Record<PdfFile, number | null>> {
    const { release } = await this.draft(owner, releaseId);
    const [row] = await this.refresh([await this.row(release.id, id)]);
    if (!row || !ready(row)) throw new NotFoundException({ code: "file-not-ready" });
    const sizes = await Promise.all(
      PDF_FILES.map(
        async (name) =>
          [name, await this.settings.store.size(`${checkpointPrefix(row.id)}${name}`)] as const,
      ),
    );
    return Object.fromEntries(sizes) as Record<PdfFile, number | null>;
  }

  /** One of a published release's PDFs. */
  async publishedFile(owner: User, releaseId: string, name: PdfFile) {
    const { release, edition: e } = await this.releases.own(owner, releaseId);
    if (!release.publishedAt || !release.checkpointId)
      throw new NotFoundException({ code: "file-not-ready" });
    const file = await this.settings.store.get(`${checkpointPrefix(release.checkpointId)}${name}`);
    if (!file) throw new NotFoundException({ code: "file-not-ready" });
    return { ...file, name: `${e.slug ?? "edition"}-v${release.version}-${name}` };
  }

  /**
   * Publishes a draft from one of its checkpoints, once that checkpoint's print or reading PDF
   * has been downloaded, with the name and the declaration the user gave: it's locked, takes the
   * edition's next release version, and keeps only that checkpoint's PDFs (every checkpoint's
   * settings stay). Makes nothing public.
   */
  async publish(
    owner: User,
    releaseId: string,
    input: { checkpoint: string; name: string; declaration: number },
  ) {
    const { release } = await this.draft(owner, releaseId);
    if (input.declaration !== DECLARATION_VERSION)
      throw new ConflictException({ code: "declaration-outdated" });
    const [row] = await this.refresh([await this.row(release.id, input.checkpoint)]);
    if (!row || !ready(row) || !(await this.hasFiles(row.id)))
      throw new ConflictException({ code: "file-not-ready" });
    if (!row.downloadedAt) throw new ConflictException({ code: "not-downloaded" });
    const published = await this.db.transaction(async (tx) => {
      // Held while it's checked, so it can't be published twice.
      const [now] = await tx
        .select()
        .from(editionRelease)
        .where(eq(editionRelease.id, release.id))
        .for("update");
      if (!now) throw new NotFoundException({ code: "unknown-release" });
      if (now.publishedAt) throw new ConflictException({ code: "release-published" });
      const [counted] = await tx
        .update(edition)
        .set({ publishedCount: sql`${edition.publishedCount} + 1` })
        .where(eq(edition.id, now.editionId))
        .returning({ version: edition.publishedCount });
      if (!counted) throw new NotFoundException({ code: "unknown-edition" });
      const at = new Date();
      const [saved] = await tx
        .update(editionRelease)
        .set({
          version: counted.version,
          name: input.name,
          declaration: input.declaration,
          declaredAt: at,
          publishedAt: at,
          checkpointId: row.id,
          updatedAt: at,
        })
        .where(eq(editionRelease.id, now.id))
        .returning();
      return saved ?? now;
    });
    // Only once it's published: the previews, and the other checkpoints' PDFs.
    const all = await this.db
      .select({ id: releaseCheckpoint.id })
      .from(releaseCheckpoint)
      .where(eq(releaseCheckpoint.releaseId, release.id));
    for (const c of all) {
      await this.settings.store.removeAll(`${checkpointPrefix(c.id)}previews/`);
      if (c.id !== row.id) await this.settings.store.removeAll(checkpointPrefix(c.id));
    }
    await this.db.delete(checkpointPreview).where(
      inArray(
        checkpointPreview.checkpointId,
        all.map((c) => c.id),
      ),
    );
    await this.db
      .update(releaseCheckpoint)
      .set({ status: "none", pages: null, spine: null, renderer: null, innerMargin: null })
      .where(and(eq(releaseCheckpoint.releaseId, release.id), ne(releaseCheckpoint.id, row.id)));
    return this.releases.get(owner, published.id);
  }

  /**
   * Deletes a release, published or not, with its checkpoints and files; the edition goes with
   * its last release (book-designer.md §8: an edition has no life of its own). Not while one of
   * its PDFs is being made. Says whether the edition went too.
   */
  async removeRelease(owner: User, releaseId: string): Promise<{ edition: boolean }> {
    const { release } = await this.releases.own(owner, releaseId);
    await this.removeFiles([release.id]);
    return this.db.transaction(async (tx) => {
      await tx.delete(editionRelease).where(eq(editionRelease.id, release.id));
      const [left] = await tx
        .select({ id: editionRelease.id })
        .from(editionRelease)
        .where(eq(editionRelease.editionId, release.editionId))
        .limit(1);
      if (left) return { edition: false };
      await tx.delete(edition).where(eq(edition.id, release.editionId));
      return { edition: true };
    });
  }

  /** Removes the releases' checkpoints' files, once none of them is being made. */
  private async removeFiles(releaseIds: string[]): Promise<void> {
    if (releaseIds.length === 0) return;
    const rows = await this.db
      .select()
      .from(releaseCheckpoint)
      .where(inArray(releaseCheckpoint.releaseId, releaseIds));
    await this.notBusy(rows);
    for (const r of rows) await this.settings.store.removeAll(checkpointPrefix(r.id));
  }

  /** A 409 while any of the checkpoints' builds or previews is waiting or being made. */
  private async notBusy(rows: CheckpointRow[]): Promise<void> {
    const builds = await this.refresh(rows);
    const previews =
      rows.length === 0
        ? []
        : await this.refreshPreviews(
            await this.db
              .select()
              .from(checkpointPreview)
              .where(
                inArray(
                  checkpointPreview.checkpointId,
                  rows.map((r) => r.id),
                ),
              ),
          );
    if (
      builds.some((b) => pending(b.status) || pending(b.arrangeStatus)) ||
      previews.some((p) => pending(p.status))
    )
      throw new ConflictException({ code: "build-in-progress" });
  }

  /**
   * The user's draft release, while none of its checkpoints' builds or previews is being made:
   * its content may be changed then (book-designer.md §8, the Content tool's imports).
   */
  async idleDraft(owner: User, releaseId: string) {
    const found = await this.draft(owner, releaseId);
    await this.notBusy(
      await this.db
        .select()
        .from(releaseCheckpoint)
        .where(eq(releaseCheckpoint.releaseId, found.release.id)),
    );
    return found;
  }

  /** The user's draft release, or a 409 for a published one. */
  private async draft(owner: User, releaseId: string) {
    const found = await this.releases.own(owner, releaseId);
    if (found.release.publishedAt) throw new ConflictException({ code: "release-published" });
    return found;
  }

  /** The checkpoint with these settings, made if there's none, dropping the oldest past the limit. */
  private async checkpoint(release: ReleaseRow, settings: LayoutSettings): Promise<CheckpointRow> {
    const key = settingsKey(settings);
    const [made] = await this.db
      .insert(releaseCheckpoint)
      .values({ releaseId: release.id, settings, key })
      .onConflictDoNothing()
      .returning();
    if (!made) {
      const [found] = await this.db
        .select()
        .from(releaseCheckpoint)
        .where(and(eq(releaseCheckpoint.releaseId, release.id), eq(releaseCheckpoint.key, key)));
      if (!found) throw new NotFoundException({ code: "unknown-checkpoint" });
      return found;
    }
    // Past the limit, the oldest go, even with a built PDF; never one being made.
    const all = await this.refresh(
      await this.db
        .select()
        .from(releaseCheckpoint)
        .where(eq(releaseCheckpoint.releaseId, release.id))
        .orderBy(asc(releaseCheckpoint.createdAt), asc(releaseCheckpoint.id)),
    );
    let over = all.length - MAX_CHECKPOINTS;
    for (const old of all) {
      if (over <= 0) break;
      if (old.id === made.id || pending(old.status) || pending(old.arrangeStatus)) continue;
      const previews = await this.db
        .select()
        .from(checkpointPreview)
        .where(eq(checkpointPreview.checkpointId, old.id));
      if ((await this.refreshPreviews(previews)).some((p) => pending(p.status))) continue;
      await this.settings.store.removeAll(checkpointPrefix(old.id));
      await this.db.delete(releaseCheckpoint).where(eq(releaseCheckpoint.id, old.id));
      over--;
    }
    await this.cleanUpLocked(release.id);
    return made;
  }

  private async row(releaseId: string, id: string): Promise<CheckpointRow> {
    const [found] = await this.db
      .select()
      .from(releaseCheckpoint)
      .where(and(eq(releaseCheckpoint.id, id), eq(releaseCheckpoint.releaseId, releaseId)));
    if (!found) throw new NotFoundException({ code: "unknown-checkpoint" });
    return found;
  }

  private previewWhere(key: Pick<PreviewRow, "checkpointId" | "book" | "boost" | "first">) {
    return and(
      eq(checkpointPreview.checkpointId, key.checkpointId),
      eq(checkpointPreview.book, key.book),
      eq(checkpointPreview.boost, key.boost),
      eq(checkpointPreview.first, key.first),
    );
  }

  private async previewRow(owner: User, releaseId: string, key: PreviewJob): Promise<PreviewRow> {
    const { release } = await this.releases.own(owner, releaseId);
    await this.row(release.id, key.checkpointId);
    const [found] = await this.db.select().from(checkpointPreview).where(this.previewWhere(key));
    if (!found) throw new NotFoundException({ code: "unknown-preview" });
    return found;
  }

  private async hasImages(r: PreviewRow): Promise<boolean> {
    const kept = await this.settings.store.list(`${previewPrefix(jobOf(r))}page-`);
    return kept.length > 0 && kept.length === (r.images ?? 0);
  }

  /** A full build's three PDFs are all in the store. */
  private async hasFiles(id: string): Promise<boolean> {
    const prefix = checkpointPrefix(id);
    const kept = new Set(await this.settings.store.list(prefix));
    return ["print.pdf", "cover.pdf", "read.pdf"].every((f) => kept.has(`${prefix}${f}`));
  }

  /** The text a full build keeps for arranging (book-designer.md §6.6) is in the store. */
  private async hasText(id: string): Promise<boolean> {
    const prefix = checkpointPrefix(id);
    const kept = new Set(await this.settings.store.list(prefix));
    return ["text.pdf", "text-read.pdf", "pages.json"].every((f) => kept.has(`${prefix}${f}`));
  }

  /**
   * A built checkpoint's page map (`pages.json`): a 409 until it's built, and `text-missing` for
   * a build from before the text was kept, which needs building again.
   */
  private async pageMap(row: CheckpointRow): Promise<PageVerses[]> {
    if (row.status !== "done") throw new ConflictException({ code: "file-not-ready" });
    if (!(await this.hasText(row.id))) throw new ConflictException({ code: "text-missing" });
    const file = await this.settings.store.get(`${checkpointPrefix(row.id)}pages.json`);
    if (!file) throw new ConflictException({ code: "text-missing" });
    return JSON.parse(new TextDecoder().decode(file.body)) as PageVerses[];
  }

  /** The plan an arrangement makes of a checkpoint's text. */
  private plan(row: CheckpointRow, map: readonly PageVerses[], arrangement: Arrangement): Plan {
    const format = formatOfRow(row);
    const saddle = format.binding === "saddle";
    return planBook({
      binding: format.binding,
      textPages: map.length,
      sheets: saddle ? (bookletOf(format)?.sheets ?? 1) : 1,
      arrangement,
    });
  }

  /**
   * The documents page designs place, with where each is kept: the owner's own
   * or the library's, and read (`ready`), and for a PDF the page chosen exists. A library picture
   * whose license asks for credit carries its credit line, which its pages print. Or the problem.
   */
  private async documentsOf(
    ownerId: string,
    designs: readonly PageDesign[],
  ): Promise<{ documents: Record<string, ArrangeDocument> } | { problem: string }> {
    // Each document with the furthest of its pages any design places.
    const wanted = new Map<string, number>();
    const want = (id: string | null, page: number) => {
      if (id) wanted.set(id, Math.max(wanted.get(id) ?? 1, page));
    };
    for (const d of designs) {
      if (!isDesign(d)) want(d.document, d.documentPage);
      else for (const l of d.layers) if (l.type === "image") want(l.asset, l.assetPage);
    }
    if (wanted.size === 0) return { documents: {} };
    // One that isn't an ID at all is the same as none, and the database wouldn't take it.
    if (![...wanted.keys()].every(isUuidShaped)) return { problem: "design-document-missing" };
    const rows = await this.db
      .select({
        id: documentTable.id,
        key: storedFile.key,
        type: storedFile.type,
        pages: storedFile.pages,
        status: storedFile.status,
        ownerId: documentTable.ownerId,
        rights: documentTable.rights,
        credit: documentTable.credit,
      })
      .from(documentTable)
      .innerJoin(storedFile, eq(storedFile.id, documentTable.fileId))
      .where(and(readableBy(ownerId), inArray(documentTable.id, [...wanted.keys()])));
    const documents: Record<string, ArrangeDocument> = {};
    for (const [id, page] of wanted) {
      const row = rows.find((r) => r.id === id);
      if (!row || row.status !== "ready") return { problem: "design-document-missing" };
      const pages = row.type === "pdf" ? (row.pages ?? 1) : 1;
      if (page > pages) return { problem: "design-page-missing" };
      const credit = row.ownerId === null && row.rights === "licensed" ? row.credit : null;
      documents[id] = { key: row.key, type: row.type, pages, ...(credit ? { credit } : {}) };
    }
    return { documents };
  }

  /**
   * Queues making the checkpoint's PDFs again with its arrangement: one job per save, so a save's
   * job never stands in for a later one's. Its text was set with the inner margin widened in
   * steps of `INNER_STEP`, which the stamped page must match.
   */
  private async queueArrange(row: CheckpointRow): Promise<CheckpointRow> {
    const arrangement = (row.arrangement as Arrangement | null) ?? EMPTY;
    const [owner] = await this.db
      .select({ id: edition.ownerId })
      .from(editionRelease)
      .innerJoin(edition, eq(edition.id, editionRelease.editionId))
      .where(eq(editionRelease.id, row.releaseId));
    // The page designs it places, sized for its page.
    const versions = await versionsOf(
      this.db,
      row.releaseId,
      placementsOf(row.id, arrangement).map((p) => p.version),
      formatOfRow(row).width,
    );
    const designs = Object.fromEntries(Object.entries(versions).map(([id, v]) => [id, v.content]));
    const spreads = [...spreadsOf(versions)];
    // A document deleted since it was placed fails the job: its page must not print blank while
    // the book reads as made.
    const found = owner
      ? await this.documentsOf(owner.id, Object.values(designs))
      : { documents: {} };
    if ("problem" in found) {
      await this.db
        .update(releaseCheckpoint)
        .set({ arrangeStatus: "failed", arrangeError: found.problem })
        .where(eq(releaseCheckpoint.id, row.id));
      throw new BadRequestException({ code: found.problem });
    }
    const documents = found.documents;
    const format = layoutSettings(row.settings as LayoutSettings).format;
    const widened = (row.innerMargin ?? format.margins.inner) - format.margins.inner;
    const job = {
      checkpointId: row.id,
      revision: row.arrangementRevision,
      print: printOfRow(row),
      documents,
      designs,
      ...(spreads.length > 0 ? { spreads } : {}),
      arrangement,
      innerExtra: Math.max(0, Math.round(widened / INNER_STEP) * INNER_STEP),
    };
    await this.settings.queues.arrange.remove(arrangeJobId(job));
    await this.settings.queues.arrange.add(arrangeJobId(job), job);
    const [queued] = await this.db
      .update(releaseCheckpoint)
      .set({ arrangeStatus: "queued", arrangeError: null })
      .where(eq(releaseCheckpoint.id, row.id))
      .returning();
    return queued ?? row;
  }

  /** One preview at a time per user: a 409 while another is waiting or being made. */
  private async onePreviewAtATime(owner: User): Promise<void> {
    const waiting = await this.db
      .select()
      .from(checkpointPreview)
      .where(
        and(
          eq(checkpointPreview.requestedBy, owner.id),
          inArray(checkpointPreview.status, ["queued", "building"]),
        ),
      );
    if ((await this.refreshPreviews(waiting)).some((p) => pending(p.status)))
      throw new ConflictException({ code: "preview-in-progress" });
  }

  /** One full build at a time per user, and at most the daily limit. */
  private async mayBuild(owner: User): Promise<void> {
    const building = await this.db
      .select({ row: releaseCheckpoint })
      .from(releaseCheckpoint)
      .innerJoin(editionRelease, eq(editionRelease.id, releaseCheckpoint.releaseId))
      .innerJoin(edition, eq(edition.id, editionRelease.editionId))
      .where(
        and(
          eq(edition.ownerId, owner.id),
          inArray(releaseCheckpoint.status, ["queued", "building"]),
        ),
      );
    if ((await this.refresh(building.map((b) => b.row))).some((r) => pending(r.status)))
      throw new ConflictException({ code: "build-in-progress" });
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await this.db
      .delete(pdfBuildRun)
      .where(and(eq(pdfBuildRun.userId, owner.id), lt(pdfBuildRun.requestedAt, dayAgo)));
    const today = await this.db
      .select({ id: pdfBuildRun.id })
      .from(pdfBuildRun)
      .where(and(eq(pdfBuildRun.userId, owner.id), gt(pdfBuildRun.requestedAt, dayAgo)));
    if (today.length >= this.settings.dailyLimit)
      throw new HttpException(
        { code: "daily-build-limit", limit: this.settings.dailyLimit },
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }

  /**
   * Brings waiting and running full builds, and their PDFs being arranged again, up to date with
   * their queues. A build finished for a checkpoint with an arrangement saved is arranged next.
   */
  private async refresh(rows: CheckpointRow[]): Promise<CheckpointRow[]> {
    const built = await this.refreshBuilds(rows);
    return Promise.all(
      built.map(async (r) => {
        if (!pending(r.arrangeStatus)) return r;
        const job = await this.settings.queues.arrange.state(
          arrangeJobId({ checkpointId: r.id, revision: r.arrangementRevision }),
        );
        const change: Partial<CheckpointRow> | null = !job
          ? { arrangeStatus: "failed", arrangeError: "lost" }
          : job.state === "completed"
            ? {
                arrangeStatus: "done",
                arrangedRevision: job.result.revision,
                pages: job.result.pages,
                spine: job.result.spine,
              }
            : job.state === "failed"
              ? { arrangeStatus: "failed", arrangeError: job.error }
              : job.state === "active" && r.arrangeStatus === "queued"
                ? { arrangeStatus: "building" }
                : null;
        if (!change) return r;
        const [updated] = await this.db
          .update(releaseCheckpoint)
          .set(change)
          .where(eq(releaseCheckpoint.id, r.id))
          .returning();
        return updated ?? r;
      }),
    );
  }

  /** Brings waiting and running full builds up to date with their queue. */
  private async refreshBuilds(rows: CheckpointRow[]): Promise<CheckpointRow[]> {
    return Promise.all(
      rows.map(async (r) => {
        if (!pending(r.status)) return r;
        const job = await this.settings.queues.full.state(fullJobId({ checkpointId: r.id }));
        const change: Partial<CheckpointRow> | null = !job
          ? { status: "failed", error: "lost", builtAt: new Date() }
          : job.state === "completed"
            ? {
                status: "done",
                pages: job.result.pages,
                spine: job.result.spine,
                renderer: job.result.renderer,
                innerMargin: job.result.innerMargin,
                builtAt: new Date(),
              }
            : job.state === "failed"
              ? { status: "failed", error: job.error, builtAt: new Date() }
              : job.state === "active" && r.status === "queued"
                ? { status: "building" }
                : null;
        if (!change) return r;
        const [updated] = await this.db
          .update(releaseCheckpoint)
          .set(change)
          .where(eq(releaseCheckpoint.id, r.id))
          .returning();
        // Built with no arrangement: the one saved is made next.
        if (updated?.status === "done" && updated.arrangementRevision > 0)
          return this.queueArrange(updated).catch(async (error) => {
            if (!(error instanceof BadRequestException)) throw error;
            // The reason is on the row now (a document gone): it shows as a failed arrange.
            const [failed] = await this.db
              .select()
              .from(releaseCheckpoint)
              .where(eq(releaseCheckpoint.id, updated.id));
            return failed ?? updated;
          });
        return updated ?? r;
      }),
    );
  }

  /** Brings waiting and running previews up to date with their queues. */
  private async refreshPreviews(rows: PreviewRow[]): Promise<PreviewRow[]> {
    return Promise.all(
      rows.map(async (r) => {
        if (!pending(r.status)) return r;
        const queue = r.boost ? this.settings.queues.boost : this.settings.queues.preview;
        const job = await queue.state(previewJobId(jobOf(r)));
        const change: Partial<PreviewRow> | null = !job
          ? { status: "failed", error: "lost", finishedAt: new Date() }
          : job.state === "completed"
            ? {
                status: "done",
                pages: job.result.pages,
                images: job.result.images,
                finishedAt: new Date(),
              }
            : job.state === "failed"
              ? { status: "failed", error: job.error, finishedAt: new Date() }
              : job.state === "active" && r.status === "queued"
                ? { status: "building" }
                : null;
        if (!change) return r;
        const [updated] = await this.db
          .update(checkpointPreview)
          .set(change)
          .where(this.previewWhere(r))
          .returning();
        return updated ?? r;
      }),
    );
  }
}

/** The book a release's content describes, with print settings: whole, or only its pages. */
function describe(content: EditionContent, settings: LayoutSettings, parts: "whole" | "scripture") {
  return describeCompilation({
    ...settings,
    parts,
    title: content.title,
    subtitle: content.abbreviation,
    books: content.books.map((b) => ({
      osis: b.osis,
      chapters: b.chapters.map((ch) => ({
        chapter: ch.chapter,
        verses: ch.verses as unknown as SourceVerse[],
      })),
    })),
    attributions: content.attributions,
  });
}
