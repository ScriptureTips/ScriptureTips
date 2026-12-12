import { createHash } from "node:crypto";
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
  anchorAt,
  arrangeJobId,
  BUILD_FILES,
  bookletOf,
  boostCharacters,
  buildPrefix,
  checkArrangement,
  checkLayout,
  checkPageDesign,
  DEFAULT_LAYOUT,
  describeCompilation,
  type FirstPage,
  FLIP_BLOCK,
  type Format,
  flipImage,
  flipJobId,
  flipPrefix,
  fullJobId,
  INNER_STEP,
  keepDesigns,
  type LayoutSettings,
  type LeafInsert,
  layoutSettings,
  MAX_INSERT_PAGES,
  MIRROR_FILES,
  type Moved,
  marginsWiden,
  merge3,
  mirrorJobId,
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
  reanchor,
  type SourceVerse,
  same,
  scaleText,
  settingsKey,
  thumbnailImage,
  thumbnailJobId,
  withinRelease,
  withPrint,
} from "@scripturetips/book";
import { PAGE_LIMITS, spreadFaces, takenPages } from "@scripturetips/book/page";
import {
  and,
  document as documentTable,
  edition,
  editionRelease,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  pdfBuildRun,
  releasePreview,
  sql,
  storedFile,
} from "@scripturetips/db";
import { checkDesign, EMPTY_DESIGN, isDesign } from "@scripturetips/designer";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database, isUuidShaped } from "../database.ts";
import { readableBy } from "../documents/access.ts";
import type { EditionContent } from "./edition-content.service.ts";
import {
  chosenBooks,
  contentIndex,
  credited,
  type HeldContent,
  noteSources,
} from "./release-content.ts";
import { printOfRow, settingsOf } from "./release-settings.ts";
import { type ReleaseRow, ReleasesService } from "./releases.service.ts";
import type { BuildSettings } from "./settings.ts";
import { BUILD_SETTINGS } from "./tokens.ts";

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

type PreviewRow = typeof releasePreview.$inferSelect;
type Status = ReleaseRow["buildStatus"];
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** A release's build (book-designer.md §8): its settings, how it's printed, and its one PDF build. */
export interface BuildView {
  /** The settings now: what's previewed, and what a build is made with. */
  readonly settings: LayoutSettings;
  /** How it's printed now (packages/book `PrintSettings`): its own, or the settings'. */
  readonly print: PrintSettings;
  /** The full PDF build: `none` until it's asked for. */
  readonly status: Status;
  /** The settings the build was asked for with, its print settings in them; null before one. */
  readonly builtSettings: LayoutSettings | null;
  readonly pages: number | null;
  /** The cover's spine width, in mm. */
  readonly spine: number | null;
  readonly renderer: string | null;
  /** The inner margin as printed, in mm. */
  readonly innerMargin: number | null;
  readonly error: string | null;
  /**
   * A bound book's text set mirrored, behind the build (book-designer.md §6.6): `none` for a
   * saddle stitch, and until it's queued. Only an arrangement with `mirrored` pages waits for it.
   */
  readonly mirror: ReleaseRow["mirrorStatus"];
  /** Its print or reading PDF has been downloaded since it was last made: it may be published. */
  readonly downloaded: boolean;
  /**
   * Its arrangement (book-designer.md §6.6): the saves so far (0: none), the save its PDFs were
   * made with, and making them again. Its PDFs may be downloaded only when the two agree.
   */
  readonly arrangement: {
    readonly revision: number;
    readonly made: number;
    readonly status: ReleaseRow["arrangeStatus"];
    readonly error: string | null;
  };
  /** Its PDFs are made, with its arrangement and its settings now: they may be downloaded. */
  readonly ready: boolean;
  /**
   * It needs a (new) build: it was never built, or its last build failed, or its settings
   * changed what's set, or its binding moved into or out of the bindings that widen the inside
   * margin. False while a build is waiting or being made.
   */
  readonly needsBuild: boolean;
  /** The picture leaves the last build moved, carrying the arrangement over (`reanchor`). */
  readonly moved: readonly Moved[];
}

/** A built release's arrangement, the plan it makes, and the text's page map. */
export interface ArrangementView {
  /** When the text its page numbers are of was built: a save says which it was aimed at. */
  readonly built: string | null;
  readonly build: BuildView;
  readonly arrangement: Arrangement;
  readonly plan: Plan;
  readonly map: readonly PageVerses[];
  /** Each designed picture page's thumbnail fingerprint, by `{insert}/{page}` (or `/back`). */
  readonly thumbnails: Readonly<Record<string, string>>;
}

export interface PreviewView {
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
  /** The settings these were changed from, when a tab sends them. */
  readonly base?: LayoutSettings;
  readonly settings: LayoutSettings;
  readonly book: string;
  readonly boost: boolean;
  readonly first: FirstPage;
}

/** A preview of the release's settings now: which book, mode and first page. */
export type PreviewKey = Omit<PreviewJob, "releaseId">;

const EMPTY: Arrangement = { fixed: {}, inserts: [] };

/** JSON with its keys in order: jsonb doesn't keep the order a value was written in. */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );

const pending = (status: string) => status === "queued" || status === "building";

/** The settings its build was asked for with, or null. */
const builtOf = (r: ReleaseRow): LayoutSettings | null =>
  r.builtSettings ? layoutSettings(r.builtSettings as LayoutSettings) : null;

/** The built book's format as it's printed now: the build's page, the print settings now. */
const formatOfRow = (r: ReleaseRow): Format =>
  withPrint((builtOf(r) ?? settingsOf(r)).format, printOfRow(r));

/** It was never built, its last build failed, or what's set changed since (book-designer.md §8). */
export function needsBuild(r: ReleaseRow): boolean {
  const built = builtOf(r);
  if (!built || r.buildStatus === "failed") return true;
  if (settingsKey(built) !== settingsKey(settingsOf(r))) return true;
  return (
    r.textBinding !== null &&
    marginsWiden(r.textBinding as PrintSettings["binding"]) !== marginsWiden(printOfRow(r).binding)
  );
}

/** Its PDFs are made, with the arrangement saved last, and nothing is making them again. */
const ready = (r: ReleaseRow) =>
  r.buildStatus === "done" &&
  !needsBuild(r) &&
  !pending(r.arrangeStatus) &&
  r.arrangedRevision === r.arrangementRevision;

export const buildView = (r: ReleaseRow): BuildView => ({
  settings: settingsOf(r),
  print: printOfRow(r),
  status: r.buildStatus,
  builtSettings: builtOf(r),
  pages: r.pages,
  spine: r.spine,
  renderer: r.renderer,
  innerMargin: r.innerMargin,
  error: r.buildError,
  mirror: formatOfRow(r).binding === "saddle" ? "none" : r.mirrorStatus,
  downloaded: r.downloadedAt !== null,
  arrangement: {
    revision: r.arrangementRevision,
    made: r.arrangedRevision,
    status: r.arrangeStatus,
    error: r.arrangeError,
  },
  ready: ready(r),
  needsBuild: needsBuild(r),
  moved: (r.moved as Moved[] | null) ?? [],
});

const previewView = (r: PreviewRow): PreviewView => ({
  book: r.book,
  boost: r.boost,
  first: r.first,
  status: r.status,
  pages: r.pages,
  images: r.status === "done" ? (r.images ?? 0) : 0,
  error: r.error,
});

const jobOf = (r: Pick<PreviewRow, "releaseId" | "book" | "boost" | "first">): PreviewJob => ({
  releaseId: r.releaseId,
  book: r.book,
  boost: r.boost,
  first: r.first,
});

/** Refuses a change to or from saddle stitch: its picture leaves have places of their own. */
/** Another device changed the same thing since this save was started (book-designer.md §8). */
const changedElsewhere = () => new ConflictException({ code: "changed-elsewhere" });

/** The merge of a save with what's there now, or the conflict. */
function merged<T>(base: T, mine: T, theirs: T): T {
  const out = merge3(
    base,
    mine,
    theirs,
    (path) => path.includes("designs") || path.includes("back"),
  );
  if (!out.ok) throw changedElsewhere();
  return out.value;
}

/** A page's design as compared: nothing on it is no design. */
function designText(design: unknown): unknown {
  const content = design == null ? null : checkPageDesign(design);
  return content && !(isDesign(content) && content.layers.length === 0) ? content : null;
}

/**
 * A page is saved over only as the editor had it (`base`), or when it's already what's being
 * saved. Without a base (the server's own callers) it isn't checked.
 */
function unchanged(there: unknown, base: unknown, next: unknown): void {
  if (base === undefined) return;
  const now = designText(there);
  if (!same(now, designText(base)) && !same(now, designText(next))) throw changedElsewhere();
}

/** What a saved arrangement was worked out from: it, and the build its pages are of. */
export interface ArrangementBase {
  readonly arrangement: Arrangement;
  readonly built: string | null;
}

function bindingKept(row: ReleaseRow, binding: Format["binding"]): void {
  if ((printOfRow(row).binding === "saddle") !== (binding === "saddle"))
    throw new ConflictException({ code: "binding-fixed" });
}

/** The mm the inner margin was widened by when the text was set, in steps of `INNER_STEP`. */
/**
 * Raised when a change to how a picture page is drawn (stamp.typ, the worker) would make a
 * different thumbnail.
 */
const THUMBNAIL_VERSION = 1;

/** The design a picture page shows (the page after a spread, the spread's), or the `back` page's. */
function shownDesign(insert: LeafInsert, page: number | "back") {
  if (page === "back") return insert.back;
  const first = insert.spreads?.includes(page - 1) ? page - 1 : page;
  return insert.designs?.[String(first)];
}

/**
 * All a thumbnail shows, as one fingerprint: its file's name, and in its address, so it can be
 * cached for good. A document's file never changes, so its ID in the design stands for it.
 */
function thumbnailHash(row: ReleaseRow, insert: LeafInsert, page: number | "back") {
  const half =
    page === "back"
      ? null
      : insert.spreads?.includes(page)
        ? "left"
        : insert.spreads?.includes(page - 1)
          ? "right"
          : null;
  return createHash("sha256")
    .update(
      JSON.stringify([
        THUMBNAIL_VERSION,
        shownDesign(insert, page),
        half,
        printOfRow(row),
        row.settings,
      ]),
    )
    .digest("hex")
    .slice(0, 32);
}

/** Each designed page's thumbnail fingerprint, by `{insert}/{page}`. */
function thumbnailsOf(row: ReleaseRow, arrangement: Arrangement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const insert of arrangement.inserts) {
    const pages: (number | "back")[] = Object.keys(insert.designs ?? {}).map(Number);
    for (const spread of insert.spreads ?? []) pages.push(spread + 1);
    if (insert.back) pages.push("back");
    for (const page of pages)
      if (shownDesign(insert, page)) out[`${insert.id}/${page}`] = thumbnailHash(row, insert, page);
  }
  return out;
}

function innerExtraOf(row: ReleaseRow): number {
  const format = (builtOf(row) ?? settingsOf(row)).format;
  const widened = (row.innerMargin ?? format.margins.inner) - format.margins.inner;
  return Math.max(0, Math.round(widened / INNER_STEP) * INNER_STEP);
}

/** The arrangement's designs with their text sized for a page `to` mm wide (from `from`). */
function sizedFor(arrangement: Arrangement, from: number | null, to: number): Arrangement {
  if (from === null || Math.abs(from - to) < 0.01) return arrangement;
  const sized = (d: PageDesign) => (isDesign(d) ? scaleText(d, from, to) : d);
  return {
    ...arrangement,
    inserts: arrangement.inserts.map((i) => ({
      ...i,
      ...(i.designs
        ? {
            designs: Object.fromEntries(Object.entries(i.designs).map(([p, d]) => [p, sized(d)])),
          }
        : {}),
      ...(i.back ? { back: sized(i.back) } : {}),
    })),
  };
}

/**
 * A draft release's settings, previews and its one full PDF build (book-designer.md §8):
 * previewing a book saves the settings on the release (its previews of other settings go); a full
 * build makes its PDFs with the settings then, replacing the build before, its arrangement carried
 * over; downloading the print or reading PDF lets the release be published, which locks it. A
 * build is private, for the user's own use, so only the license problems that forbid any use or
 * change stop it (domain-model §7).
 */
@Injectable()
export class ReleaseBuildService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(BUILD_SETTINGS) private readonly settings: BuildSettings,
    @Inject(ReleasesService) private readonly releases: ReleasesService,
  ) {}

  /** The release's build, brought up to date with its queues. */
  async view(owner: User, releaseId: string): Promise<BuildView> {
    const { release } = await this.releases.own(owner, releaseId);
    return buildView(await this.refresh(release));
  }

  /**
   * Previews a book of a draft release with settings, saved as the release's (book-designer.md
   * §8): where they change what's previewed (their key), its previews of the settings before go
   * (never while one of them is being made). Queues the preview unless it's made already. One
   * preview at a time per user.
   */
  async preview(
    owner: User,
    releaseId: string,
    input: PreviewRequest,
  ): Promise<{ build: BuildView; preview: PreviewView }> {
    const { release } = await this.draft(owner, releaseId);
    const held = release.content as HeldContent;
    const notes = await noteSources(this.db, release);
    // Kept to what the release holds.
    const index = contentIndex(held, notes);
    const within = (s: LayoutSettings) =>
      layoutSettings({ ...s, content: withinRelease(s.content, index) });
    const mine = within(input.settings);
    // The release's settings with its print settings, which are saved apart from them.
    const asPrinted = (r: ReleaseRow): LayoutSettings => {
      const layout = settingsOf(r);
      return { ...layout, format: withPrint(layout.format, printOfRow(r)) };
    };
    // Only what this tab changed is put over the release's settings, as they are now.
    const over = (there: ReleaseRow) =>
      input.base ? within(merged(within(input.base), mine, within(asPrinted(there)))) : mine;
    let settings = over(release);
    const problem = checkLayout(settings);
    if (problem) throw new BadRequestException({ code: problem });
    if (!held.contents.some((b) => b.osis === input.book))
      throw new NotFoundException({ code: "unknown-book" });
    if (!printsBook(settings.content, input.book))
      throw new BadRequestException({ code: "book-left-out" });
    const saved = await this.saveSettings(release, over);
    settings = settingsOf(saved);
    const key = { releaseId: release.id, book: input.book, boost: input.boost, first: input.first };
    const [found] = await this.db.select().from(releasePreview).where(this.previewWhere(key));
    const [current] = found ? await this.refreshPreviews([found]) : [];
    const build = buildView(await this.refresh(saved));
    if (
      current &&
      (pending(current.status) || (current.status === "done" && (await this.hasImages(current))))
    )
      return { build, preview: previewView(current) };
    await this.onePreviewAtATime(owner);
    // Only the book, and in quick mode only enough of its first chapters to fill two pages.
    const read = await this.releases.content(release, input.book);
    // What the settings print of it: the notes left out taken away (book-designer.md §8).
    const chosen = {
      ...read,
      books: chosenBooks(read.books, held, settings.content),
      attributions: credited(read.attributions, notes, settings.content),
    };
    if (input.boost)
      for (const b of chosen.books)
        b.chapters.splice(boostChapters(b.chapters, boostCharacters(settings.format)));
    const job: PreviewJob = jobOf(key);
    await this.settings.store.put(
      `${previewPrefix(job)}book.json`,
      JSON.stringify(describe(chosen, settings, "scripture")),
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
      .insert(releasePreview)
      .values({ ...key, ...values })
      .onConflictDoUpdate({
        target: [
          releasePreview.releaseId,
          releasePreview.book,
          releasePreview.boost,
          releasePreview.first,
        ],
        set: values,
      })
      .returning();
    if (!row) throw new Error("no preview");
    return { build, preview: previewView(row) };
  }

  /**
   * Saves the release's settings. Where they change what's previewed, the previews of the ones
   * before go, with their files: a 409 while one of them is being made.
   */
  private async saveSettings(
    release: ReleaseRow,
    over: (there: ReleaseRow) => LayoutSettings,
  ): Promise<ReleaseRow> {
    const settings = over(release);
    bindingKept(release, settings.format.binding);
    const was = settingsOf(release);
    if (release.settings && canonical(was) === canonical(settings)) return release;
    const rekeyed = !release.settings || settingsKey(was) !== settingsKey(settings);
    if (rekeyed) {
      const previews = await this.refreshPreviews(
        await this.db.select().from(releasePreview).where(eq(releasePreview.releaseId, release.id)),
      );
      if (previews.some((p) => pending(p.status)))
        throw new ConflictException({ code: "preview-in-progress" });
    }
    const saved = await this.db.transaction(async (tx: Tx) => {
      const [current] = await tx
        .select()
        .from(editionRelease)
        .where(eq(editionRelease.id, release.id))
        .for("update");
      if (!current) throw new NotFoundException({ code: "unknown-release" });
      // Merged again with the row as it is, so nothing saved meanwhile is lost.
      const next = over(current);
      bindingKept(current, next.format.binding);
      const [updated] = await tx
        .update(editionRelease)
        .set({ settings: next, updatedAt: new Date() })
        .where(eq(editionRelease.id, release.id))
        .returning();
      return updated ?? current;
    });
    if (rekeyed) {
      await this.db.delete(releasePreview).where(eq(releasePreview.releaseId, release.id));
      await this.settings.store.removeAll(`${buildPrefix(release.id)}previews/`);
    }
    return saved;
  }

  /** A preview of the release's settings now, brought up to date with its queue. */
  async previewState(owner: User, releaseId: string, key: PreviewKey): Promise<PreviewView> {
    const row = await this.previewRow(owner, releaseId, key);
    const [current] = await this.refreshPreviews([row]);
    return previewView(current ?? row);
  }

  /** The chapters on each of a preview's page images (`PreviewChapters`); null until it's done. */
  async previewChapters(
    owner: User,
    releaseId: string,
    key: PreviewKey,
  ): Promise<PreviewChapters | null> {
    const [row] = await this.refreshPreviews([await this.previewRow(owner, releaseId, key)]);
    if (row?.status !== "done") return null;
    const file = await this.settings.store.get(`${previewPrefix(jobOf(row))}${PREVIEW_CHAPTERS}`);
    if (!file) return null;
    return JSON.parse(new TextDecoder().decode(file.body)) as PreviewChapters;
  }

  /** A preview's page image `n` (from 1). */
  async previewPage(owner: User, releaseId: string, key: PreviewKey, n: number) {
    const row = await this.previewRow(owner, releaseId, key);
    if (row.status !== "done" || n < 1 || n > (row.images ?? 0))
      throw new NotFoundException({ code: "file-not-ready" });
    const file = await this.settings.store.get(`${previewPrefix(jobOf(row))}${previewImage(n)}`);
    if (!file) throw new NotFoundException({ code: "file-not-ready" });
    return file;
  }

  /**
   * Makes sure a block of page images of the build's kept text is there, for flipping through
   * its booklets (book-designer.md §6.6): `done` once the block's first page is kept, else queued
   * (once: the queue ignores a job it still holds) and `waiting`, or `failed`.
   */
  async flipBlock(
    owner: User,
    releaseId: string,
    block: number,
    mirrored = false,
  ): Promise<{ state: "done" | "waiting" | "failed"; error: string | null }> {
    const { release } = await this.draft(owner, releaseId);
    const row = await this.refresh(release);
    if (row.buildStatus !== "done" || !(await this.hasText(row.id)))
      throw new ConflictException({ code: "text-missing" });
    if (mirrored && row.mirrorStatus !== "done")
      throw new ConflictException({ code: "mirror-not-ready" });
    if (await this.settings.store.get(flipImage(row.id, block * FLIP_BLOCK + 1, mirrored)))
      return { state: "done", error: null };
    const queue = this.settings.queues.flip;
    const job = { releaseId: row.id, block, ...(mirrored ? { mirrored } : {}) };
    const state = await queue.state(flipJobId(job));
    if (state?.state === "failed") return { state: "failed", error: state.error };
    // A finished job with no image is a block past the book's end: nothing to wait for.
    if (state?.state === "completed") return { state: "done", error: null };
    await queue.add(flipJobId(job), job);
    return { state: "waiting", error: null };
  }

  /**
   * A picture page's thumbnail (or the `back` page's), for the workspace's cards: the image where
   * it's made, else queued for the PDF worker and `waiting`.
   */
  async thumbnail(owner: User, releaseId: string, insertId: string, page: number | "back") {
    const { release } = await this.draft(owner, releaseId);
    const insert = (release.arrangement as Arrangement | null)?.inserts.find(
      (i) => i.id === insertId,
    );
    const design = insert && shownDesign(insert, page);
    if (!insert || !design) throw new NotFoundException({ code: "unknown-page" });
    const hash = thumbnailHash(release, insert, page);
    // The image's name has all it shows: one made is the one asked for.
    const file = await this.settings.store.get(thumbnailImage(release.id, hash));
    if (file) return { state: "done" as const, hash, file };
    const found = await this.documentsOf(owner.id, [design]);
    if ("problem" in found) throw new NotFoundException({ code: found.problem });
    const print = printOfRow(release);
    const queue = this.settings.queues.thumbnail;
    const job = {
      releaseId: release.id,
      hash,
      arrangement: { fixed: {}, inserts: [insert] },
      insert: insert.id,
      page,
      print,
      documents: found.documents,
    };
    const state = await queue.state(thumbnailJobId(job));
    if (state?.state === "failed") {
      // Said once: the next time it's asked for (the page reloaded), it's tried again.
      await queue.remove(thumbnailJobId(job));
      return { state: "failed" as const };
    }
    // Finished, but its image gone (a rebuild cleared it): made again.
    if (state?.state === "completed") await queue.remove(thumbnailJobId(job));
    await queue.add(thumbnailJobId(job), job);
    return { state: "waiting" as const };
  }

  /** A page image of the build's kept text (page from 1), or of its mirrored one. */
  async flipPage(owner: User, releaseId: string, page: number, mirrored = false) {
    const { release } = await this.draft(owner, releaseId);
    if (mirrored && (await this.refresh(release)).mirrorStatus !== "done")
      throw new ConflictException({ code: "mirror-not-ready" });
    const file = await this.settings.store.get(flipImage(release.id, page, mirrored));
    if (!file) throw new NotFoundException({ code: "file-not-ready" });
    return file;
  }

  /**
   * Queues the full PDF build of a draft with its settings now, replacing the build before once
   * it's done (its arrangement is carried over then). Not where its PDFs are there already with
   * these settings. One full build at a time per user, and at most the daily limit (vision §7.1).
   */
  async build(owner: User, releaseId: string): Promise<BuildView> {
    const { release } = await this.draft(owner, releaseId);
    const row = await this.refresh(release);
    if (pending(row.buildStatus) || pending(row.arrangeStatus))
      throw new ConflictException({ code: "build-in-progress" });
    const settings = settingsOf(row);
    if ((row.content as HeldContent).contents.every((b) => !printsBook(settings.content, b.osis)))
      throw new BadRequestException({ code: "nothing-to-build" });
    if (
      row.buildStatus === "done" &&
      !needsBuild(row) &&
      (await this.hasFiles(row.id)) &&
      (await this.hasText(row.id))
    )
      throw new ConflictException({ code: "file-exists" });
    await this.mayBuild(owner);
    // The text is set again: the page images of the one kept before are out of date.
    await this.settings.store.removeAll(flipPrefix(row.id));
    await this.settings.queues.mirror.remove(mirrorJobId({ releaseId: row.id }));
    for (const name of MIRROR_FILES)
      await this.settings.store.removeAll(`${buildPrefix(row.id)}${name}`);
    // Answered at once: the book's description is written apart from the API, one Bible book at
    // a time (apps/api/src/prepare), and the job then waits for a remote worker. The job goes in
    // before the release is marked as waiting for it: one marked so without a job is taken as lost.
    const queue = this.settings.queues.full;
    const job = { releaseId: row.id };
    await queue.remove(fullJobId(job));
    await queue.add(fullJobId(job), job);
    await this.db.insert(pdfBuildRun).values({ userId: owner.id });
    const print = printOfRow(row);
    const [queued] = await this.db
      .update(editionRelease)
      .set({
        // What it's set with, its print settings in it: prepared from these, whatever changes.
        builtSettings: { ...settings, format: withPrint(settings.format, print) },
        textBinding: print.binding,
        buildStatus: "queued",
        pages: null,
        spine: null,
        renderer: null,
        innerMargin: null,
        buildError: null,
        buildRequestedAt: new Date(),
        builtAt: null,
        downloadedAt: null,
        arrangedRevision: 0,
        arrangeStatus: "none",
        arrangeError: null,
        mirrorStatus: "none",
      })
      .where(eq(editionRelease.id, row.id))
      .returning();
    if (!queued) throw new NotFoundException({ code: "unknown-release" });
    return buildView(queued);
  }

  /**
   * Saves how a draft is printed (book-designer.md §6.6): its binding, paper thickness and
   * booklets or sheets, checked as part of its layout. They make no new preview. Built, its PDFs
   * are out of date until they're made again (a binding into or out of the bindings that widen
   * the inside margin needs a new build: `needsBuild`). Not while it's being built or arranged.
   */
  async savePrint(
    owner: User,
    releaseId: string,
    mine: PrintSettings,
    base?: PrintSettings,
  ): Promise<BuildView> {
    const { release } = await this.draft(owner, releaseId);
    const row = await this.refresh(release);
    if (pending(row.buildStatus)) throw new ConflictException({ code: "build-in-progress" });
    if (pending(row.arrangeStatus)) throw new ConflictException({ code: "arrange-in-progress" });
    const print = base ? merged(base, mine, printOfRow(row)) : mine;
    bindingKept(row, print.binding);
    const layout = settingsOf(row);
    const problem = checkLayout({ ...layout, format: withPrint(layout.format, print) });
    if (problem) throw new BadRequestException({ code: problem });
    // Nothing changed (a field was only passed through): its PDFs stay as they are.
    if (canonical(printOfRow(row)) === canonical(print)) return buildView(row);
    const [saved] = await this.db
      .update(editionRelease)
      .set({
        print,
        // Built: its PDFs are made again, and downloaded again before it's published.
        ...(row.buildStatus === "done"
          ? {
              arrangementRevision: sql`${editionRelease.arrangementRevision} + 1`,
              downloadedAt: null,
            }
          : {}),
      })
      // Only over the print settings it was merged with.
      .where(
        and(
          eq(editionRelease.id, row.id),
          row.print
            ? sql`${editionRelease.print} = ${JSON.stringify(row.print)}::jsonb`
            : isNull(editionRelease.print),
        ),
      )
      .returning();
    if (!saved) throw changedElsewhere();
    return buildView(saved);
  }

  /**
   * The build's arrangement (book-designer.md §6.6): the one saved last (none at first), the plan
   * it makes of the text, and the text's page map.
   */
  /**
   * A short mark of the release as saved, different after any change to it: what an open editor
   * asks for to learn that another device changed it. One read, nothing brought up to date.
   */
  async stamp(owner: User, releaseId: string): Promise<string> {
    const { release, edition } = await this.releases.own(owner, releaseId);
    return createHash("sha256")
      .update(
        canonical([
          edition.title,
          release.label,
          release.name,
          release.publishedAt,
          release.settings,
          release.print,
          release.arrangement,
          release.content,
          release.arrangementRevision,
          release.arrangedRevision,
          release.arrangeStatus,
          release.buildStatus,
          release.builtAt,
          release.mirrorStatus,
          release.moved,
        ]),
      )
      .digest("base64url")
      .slice(0, 22);
  }

  /**
   * The leaves the last build moved have been seen (the owner, 2026-12-12: the note has a way to
   * dismiss it): the arrangement and its PDFs are left as they are, even while a build is pending.
   */
  async seenMoved(owner: User, releaseId: string): Promise<void> {
    const { release } = await this.draft(owner, releaseId);
    await this.db
      .update(editionRelease)
      .set({ moved: null })
      .where(eq(editionRelease.id, release.id));
  }

  async arrangement(owner: User, releaseId: string): Promise<ArrangementView> {
    const { release } = await this.draft(owner, releaseId);
    const row = await this.refresh(release);
    return this.arrangementView(row, await this.pageMap(row));
  }

  private arrangementView(row: ReleaseRow, map: readonly PageVerses[]): ArrangementView {
    const arrangement = (row.arrangement as Arrangement | null) ?? EMPTY;
    return {
      built: row.builtAt?.toISOString() ?? null,
      build: buildView(row),
      arrangement,
      plan: this.plan(row, map, arrangement),
      map,
      thumbnails: thumbnailsOf(row, arrangement),
    };
  }

  /**
   * Saves the build's arrangement, checked against its text (anchors are worked out here, from
   * the page map). Its pages' designs are kept by insert, set a page at a time (`savePage`).
   * Its PDFs are then out of date until they're made again (`arrange`), and must be downloaded
   * again before it's published. Not while they're being made, nor while it needs a new build.
   */
  async saveArrangement(
    owner: User,
    releaseId: string,
    body: unknown,
    base?: ArrangementBase,
  ): Promise<ArrangementView> {
    const { row, map } = await this.arrangeable(owner, releaseId);
    const format = formatOfRow(row);
    const rules = {
      binding: format.binding,
      textPages: map.length,
      sheets: format.binding === "saddle" ? (bookletOf(format)?.sheets ?? 0) : 0,
      map,
    };
    const checked = checkArrangement(body, rules);
    if ("problem" in checked) throw new BadRequestException({ code: checked.problem });
    const saved = await this.changeArrangement(row.id, (current, arrangement) => {
      let next = checked.arrangement;
      if (base) {
        // Its page numbers are another build's: nothing is guessed at.
        if (base.built !== (current.builtAt?.toISOString() ?? null)) throw changedElsewhere();
        const both = checkArrangement(
          merged(base.arrangement, body as Arrangement, arrangement),
          rules,
        );
        if ("problem" in both) throw changedElsewhere();
        next = both.arrangement;
      }
      const plan = this.plan(current, map, next);
      return {
        arrangement: keepDesigns(next, current.arrangement as Arrangement | null, plan.insertPages),
        // The leaves the last build moved have been seen.
        moved: null,
      };
    });
    return this.arrangementView(saved, map);
  }

  /**
   * Saves a picture page's design (docs/designer.md §9), in the arrangement. Null, or a design
   * with nothing on it, leaves the page blank; a spread emptied stays a spread, with nothing on
   * it. The page after a spread is the spread's. Its PDFs are then out of date, as after any
   * change to its arrangement.
   */
  async savePage(
    owner: User,
    releaseId: string,
    target: { readonly insert: string; readonly page: number },
    body: unknown,
    base?: unknown,
  ): Promise<ArrangementView> {
    if (target.page >= MAX_INSERT_PAGES) throw new NotFoundException({ code: "unknown-page" });
    const content = body === null ? null : checkPageDesign(body);
    if (body !== null && !content) throw new BadRequestException({ code: "design-invalid" });
    const given = content && !(isDesign(content) && content.layers.length === 0) ? content : null;
    const { row, map } = await this.arrangeable(owner, releaseId);
    if (given) {
      const found = await this.documentsOf(owner.id, [given]);
      if ("problem" in found) throw new BadRequestException({ code: found.problem });
    }
    const saved = await this.changeArrangement(row.id, (current, arrangement) => {
      const insert = this.insertOf(current, map, arrangement, target);
      if (takenPages([insert]).get(insert.id)?.has(target.page))
        throw new ConflictException({ code: "page-taken" });
      const key = String(target.page);
      unchanged(insert.designs?.[key], base, given);
      const spread = (insert.spreads ?? []).includes(target.page);
      const design = given === null && spread ? EMPTY_DESIGN : given;
      const designs: Record<string, PageDesign> = { ...insert.designs };
      if (design) designs[key] = design;
      else delete designs[key];
      const { designs: _, ...rest } = insert;
      return {
        arrangement: withInsert(arrangement, {
          ...rest,
          ...(Object.keys(designs).length > 0 ? { designs } : {}),
        }),
      };
    });
    return this.arrangementView(saved, map);
  }

  /**
   * Saves the design of the empty page before an insert's pictures (`LeafInsert.back`), where
   * the plan has one: as a picture page's, null or nothing on it leaving the page empty.
   */
  async saveBack(
    owner: User,
    releaseId: string,
    insertId: string,
    body: unknown,
    base?: unknown,
  ): Promise<ArrangementView> {
    const content = body === null ? null : checkPageDesign(body);
    if (body !== null && !content) throw new BadRequestException({ code: "design-invalid" });
    const given = content && !(isDesign(content) && content.layers.length === 0) ? content : null;
    const { row, map } = await this.arrangeable(owner, releaseId);
    if (given) {
      const found = await this.documentsOf(owner.id, [given]);
      if ("problem" in found) throw new BadRequestException({ code: found.problem });
    }
    const saved = await this.changeArrangement(row.id, (current, arrangement) => {
      const insert = arrangement.inserts.find((i) => i.id === insertId);
      if (!insert) throw new NotFoundException({ code: "unknown-insert" });
      const { pages } = this.plan(current, map, arrangement);
      if (!pages.some((p) => p.kind === "back" && p.insert === insertId))
        throw new ConflictException({ code: "no-back-page" });
      unchanged(insert.back, base, given);
      const { back: _, ...rest } = insert;
      return {
        arrangement: withInsert(arrangement, { ...rest, ...(given ? { back: given } : {}) }),
      };
    });
    return this.arrangementView(saved, map);
  }

  /**
   * Makes a picture page a spread across it and the page after, or one page again (designer.md
   * §5.1), with the design converted for its new canvas (`design`, by the editor: packages/book
   * `toSpread`, `toPage`). A spread takes the page after, whose own design is taken off it. A
   * spread needs the two pages to face.
   */
  async setSpread(
    owner: User,
    releaseId: string,
    target: { readonly insert: string; readonly page: number },
    body: unknown,
  ): Promise<ArrangementView> {
    if (target.page >= MAX_INSERT_PAGES) throw new NotFoundException({ code: "unknown-page" });
    const x = body as { spread?: unknown; design?: unknown; base?: unknown } | null;
    const design = checkDesign(x?.design, PAGE_LIMITS);
    if (typeof x?.spread !== "boolean" || !design)
      throw new BadRequestException({ code: "design-invalid" });
    const spread = x.spread;
    const found = await this.documentsOf(owner.id, [design]);
    if ("problem" in found) throw new BadRequestException({ code: found.problem });
    const { row, map } = await this.arrangeable(owner, releaseId);
    const saved = await this.changeArrangement(row.id, (current, arrangement) => {
      const insert = this.insertOf(current, map, arrangement, target);
      if (takenPages([insert]).get(insert.id)?.has(target.page))
        throw new ConflictException({ code: "page-taken" });
      const plan = this.plan(current, map, arrangement);
      if (spread && !spreadFaces(plan.pages, insert.id, target.page))
        throw new ConflictException({ code: "spread-not-facing" });
      unchanged(insert.designs?.[String(target.page)], x.base, design);
      const designs: Record<string, PageDesign> = {
        ...insert.designs,
        [String(target.page)]: design,
      };
      if (spread) delete designs[String(target.page + 1)];
      const others = (insert.spreads ?? []).filter((p) => p !== target.page);
      const spreads = spread ? [...others, target.page].sort((a, b) => a - b) : others;
      const { spreads: _, ...rest } = insert;
      return {
        arrangement: withInsert(arrangement, {
          ...rest,
          designs,
          ...(spreads.length > 0 ? { spreads } : {}),
        }),
      };
    });
    return this.arrangementView(saved, map);
  }

  /** The insert a page is in, and the page within its pages: a 404 otherwise. */
  private insertOf(
    row: ReleaseRow,
    map: readonly PageVerses[],
    arrangement: Arrangement,
    target: { readonly insert: string; readonly page: number },
  ) {
    const insert = arrangement.inserts.find((i) => i.id === target.insert);
    if (!insert) throw new NotFoundException({ code: "unknown-insert" });
    const pages = this.plan(row, map, arrangement).insertPages[insert.id] ?? 0;
    if (target.page >= pages) throw new NotFoundException({ code: "unknown-page" });
    return insert;
  }

  /**
   * Changes the release's arrangement, its row held meanwhile: `change` is given the release and
   * its arrangement as saved, and returns the new one. Saved as the next revision, its designs
   * sized for the build's page, its PDFs out of date.
   */
  private async changeArrangement(
    releaseId: string,
    change: (
      row: ReleaseRow,
      arrangement: Arrangement,
    ) => { arrangement: Arrangement; moved?: null },
  ): Promise<ReleaseRow> {
    return this.db.transaction(async (tx: Tx) => {
      const [current] = await tx
        .select()
        .from(editionRelease)
        .where(eq(editionRelease.id, releaseId))
        .for("update");
      if (!current) throw new NotFoundException({ code: "unknown-release" });
      if (pending(current.arrangeStatus))
        throw new ConflictException({ code: "arrange-in-progress" });
      const next = change(current, (current.arrangement as Arrangement | null) ?? EMPTY);
      const [updated] = await tx
        .update(editionRelease)
        .set({
          ...next,
          designWidth: formatOfRow(current).width,
          arrangementRevision: sql`${editionRelease.arrangementRevision} + 1`,
          downloadedAt: null,
        })
        .where(eq(editionRelease.id, releaseId))
        .returning();
      if (!updated) throw new NotFoundException({ code: "unknown-release" });
      return updated;
    });
  }

  /**
   * Queues making the build's PDFs again with the arrangement saved last. One that needs the
   * mirrored text before it's made waits for it (and asks for it again if it failed): the PDFs
   * are made as soon as it's there.
   */
  async arrange(owner: User, releaseId: string): Promise<BuildView> {
    const { row, map } = await this.arrangeable(owner, releaseId);
    if (row.arrangedRevision === row.arrangementRevision)
      throw new ConflictException({ code: "file-exists" });
    const waits = row.mirrorStatus === "failed" && this.needsMirror(row, map);
    return buildView(await this.queueArrange(waits ? await this.queueMirror(row) : row));
  }

  /**
   * A draft built with its settings now, and its page map: what arranging needs. A 409 while
   * it's arranged again, and `needs-build` while it needs a new build (book-designer.md §8).
   */
  private async arrangeable(owner: User, releaseId: string) {
    const { release } = await this.draft(owner, releaseId);
    const row = await this.refresh(release);
    if (pending(row.arrangeStatus)) throw new ConflictException({ code: "arrange-in-progress" });
    const map = await this.pageMap(row);
    if (needsBuild(row)) throw new ConflictException({ code: "needs-build" });
    return { row, map };
  }

  /**
   * One of the release's PDFs: a published release's, or a draft's once they're ready.
   * Downloading a draft's print or reading PDF lets it be published (the cover alone doesn't).
   */
  async file(owner: User, releaseId: string, name: PdfFile) {
    const { release, edition: e } = await this.releases.own(owner, releaseId);
    if (release.publishedAt) {
      const file = await this.settings.store.get(`${buildPrefix(release.id)}${name}`);
      if (!file) throw new NotFoundException({ code: "file-not-ready" });
      return { ...file, name: `${e.slug ?? "edition"}-v${release.version}-${name}` };
    }
    const row = await this.refresh(release);
    if (!ready(row)) throw new NotFoundException({ code: "file-not-ready" });
    const file = await this.settings.store.get(`${buildPrefix(row.id)}${name}`);
    if (!file) throw new NotFoundException({ code: "file-not-ready" });
    if (name !== "cover.pdf" && !row.downloadedAt)
      await this.db
        .update(editionRelease)
        .set({ downloadedAt: new Date() })
        .where(eq(editionRelease.id, row.id));
    return { ...file, name: `${e.slug ?? "edition"}-draft-${name}` };
  }

  /** The sizes of the release's PDFs in bytes, for *Export PDF* (null: not there). */
  async fileSizes(owner: User, releaseId: string): Promise<Record<PdfFile, number | null>> {
    const { release } = await this.releases.own(owner, releaseId);
    if (!release.publishedAt && !ready(await this.refresh(release)))
      throw new NotFoundException({ code: "file-not-ready" });
    const sizes = await Promise.all(
      PDF_FILES.map(
        async (name) =>
          [name, await this.settings.store.size(`${buildPrefix(release.id)}${name}`)] as const,
      ),
    );
    return Object.fromEntries(sizes) as Record<PdfFile, number | null>;
  }

  /**
   * Publishes a draft's build, once its print or reading PDF has been downloaded, with the name
   * and the declaration the user gave: it's locked, takes the edition's next release version, and
   * keeps its PDFs; its previews go. Makes nothing public.
   */
  async publish(owner: User, releaseId: string, input: { name: string; declaration: number }) {
    const { release } = await this.draft(owner, releaseId);
    if (input.declaration !== DECLARATION_VERSION)
      throw new ConflictException({ code: "declaration-outdated" });
    const row = await this.refresh(release);
    if (!ready(row) || !(await this.hasFiles(row.id)))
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
          updatedAt: at,
          // Its PDFs are made: a mirrored text still on its way is of no use.
          ...(pending(now.mirrorStatus) ? { mirrorStatus: "none" as const } : {}),
        })
        .where(eq(editionRelease.id, now.id))
        .returning();
      return saved ?? now;
    });
    // Only once it's published: its previews, and its text's page images.
    await this.settings.store.removeAll(`${buildPrefix(release.id)}previews/`);
    await this.settings.store.removeAll(flipPrefix(release.id));
    await this.settings.queues.mirror.remove(mirrorJobId({ releaseId: release.id }));
    await this.db.delete(releasePreview).where(eq(releasePreview.releaseId, release.id));
    return this.releases.get(owner, published.id);
  }

  /**
   * Deletes a release, published or not, with its build, previews and files; the edition goes
   * with its last release (book-designer.md §8: an edition has no life of its own). Not while one
   * of its PDFs or previews is being made. Says whether the edition went too.
   */
  async removeRelease(owner: User, releaseId: string): Promise<{ edition: boolean }> {
    const { release } = await this.releases.own(owner, releaseId);
    await this.notBusy(release);
    await this.settings.store.removeAll(buildPrefix(release.id));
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

  /** A 409 while the release's build, its arranging or any of its previews is being made. */
  private async notBusy(release: ReleaseRow): Promise<void> {
    const row = await this.refresh(release);
    const previews = await this.refreshPreviews(
      await this.db.select().from(releasePreview).where(eq(releasePreview.releaseId, release.id)),
    );
    if (
      pending(row.buildStatus) ||
      pending(row.arrangeStatus) ||
      previews.some((p) => pending(p.status))
    )
      throw new ConflictException({ code: "build-in-progress" });
  }

  /**
   * The user's draft release, while none of its builds or previews is being made: its content
   * may be changed then (book-designer.md §8, the Content tool's imports).
   */
  async idleDraft(owner: User, releaseId: string) {
    const found = await this.draft(owner, releaseId);
    await this.notBusy(found.release);
    return found;
  }

  /** The user's draft release, or a 409 for a published one. */
  private async draft(owner: User, releaseId: string) {
    const found = await this.releases.own(owner, releaseId);
    if (found.release.publishedAt) throw new ConflictException({ code: "release-published" });
    return found;
  }

  private previewWhere(key: Pick<PreviewRow, "releaseId" | "book" | "boost" | "first">) {
    return and(
      eq(releasePreview.releaseId, key.releaseId),
      eq(releasePreview.book, key.book),
      eq(releasePreview.boost, key.boost),
      eq(releasePreview.first, key.first),
    );
  }

  private async previewRow(owner: User, releaseId: string, key: PreviewKey): Promise<PreviewRow> {
    const { release } = await this.releases.own(owner, releaseId);
    const [found] = await this.db
      .select()
      .from(releasePreview)
      .where(this.previewWhere({ ...key, releaseId: release.id }));
    if (!found) throw new NotFoundException({ code: "unknown-preview" });
    return found;
  }

  private async hasImages(r: PreviewRow): Promise<boolean> {
    const kept = await this.settings.store.list(`${previewPrefix(jobOf(r))}page-`);
    return kept.length > 0 && kept.length === (r.images ?? 0);
  }

  /** A full build's three PDFs are all in the store. */
  private async hasFiles(id: string): Promise<boolean> {
    const prefix = buildPrefix(id);
    const kept = new Set(await this.settings.store.list(prefix));
    return ["print.pdf", "cover.pdf", "read.pdf"].every((f) => kept.has(`${prefix}${f}`));
  }

  /** The text a full build keeps for arranging (book-designer.md §6.6) is in the store. */
  private async hasText(id: string): Promise<boolean> {
    const prefix = buildPrefix(id);
    const kept = new Set(await this.settings.store.list(prefix));
    return ["text.pdf", "text-read.pdf", "pages.json"].every((f) => kept.has(`${prefix}${f}`));
  }

  /** The build's page map (`pages.json`): a 409 until it's built. */
  private async pageMap(row: ReleaseRow): Promise<PageVerses[]> {
    if (row.buildStatus !== "done") throw new ConflictException({ code: "file-not-ready" });
    const map = await this.readMap(row.id);
    if (!map) throw new ConflictException({ code: "text-missing" });
    return map;
  }

  private async readMap(releaseId: string): Promise<PageVerses[] | null> {
    const file = await this.settings.store.get(`${buildPrefix(releaseId)}pages.json`);
    return file ? (JSON.parse(new TextDecoder().decode(file.body)) as PageVerses[]) : null;
  }

  /** The plan an arrangement makes of the build's text, printed as it is now. */
  private plan(row: ReleaseRow, map: readonly PageVerses[], arrangement: Arrangement): Plan {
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
   * The documents page designs place, with where each is kept: the owner's own or the library's,
   * and read (`ready`), and for a PDF the page chosen exists. A library picture whose license
   * asks for credit carries its credit line, which its pages print. Or the problem.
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
   * Queues making the build's PDFs again with its arrangement: one job per save, so a save's job
   * never stands in for a later one's. Its text was set with the inner margin widened in steps of
   * `INNER_STEP`, which the stamped page must match.
   */
  private async queueArrange(row: ReleaseRow): Promise<ReleaseRow> {
    const arrangement = (row.arrangement as Arrangement | null) ?? EMPTY;
    const [owner] = await this.db
      .select({ id: edition.ownerId })
      .from(edition)
      .where(eq(edition.id, row.editionId));
    const map = await this.readMap(row.id);
    const planned = map ? this.plan(row, map, arrangement).pages : [];
    // Pages that fall on the other side are taken from the mirrored text: not made until it is.
    if (planned.some((p) => p.kind === "text" && p.mirrored) && row.mirrorStatus !== "done") {
      const [waiting] = await this.db
        .update(editionRelease)
        .set({ arrangeStatus: "waiting", arrangeError: null })
        .where(eq(editionRelease.id, row.id))
        .returning();
      return waiting ?? row;
    }
    // A `back` design prints only where the plan has its page.
    const backs = new Set(planned.flatMap((p) => (p.kind === "back" ? [p.insert] : [])));
    const designs = arrangement.inserts.flatMap((i) => [
      ...Object.values(i.designs ?? {}),
      ...(i.back && backs.has(i.id) ? [i.back] : []),
    ]);
    // A document deleted since it was placed fails the job: its page must not print blank while
    // the book reads as made.
    const found = owner ? await this.documentsOf(owner.id, designs) : { documents: {} };
    if ("problem" in found) {
      await this.db
        .update(editionRelease)
        .set({ arrangeStatus: "failed", arrangeError: found.problem })
        .where(eq(editionRelease.id, row.id));
      throw new BadRequestException({ code: found.problem });
    }
    const job = {
      releaseId: row.id,
      revision: row.arrangementRevision,
      print: printOfRow(row),
      documents: found.documents,
      arrangement,
      innerExtra: innerExtraOf(row),
    };
    await this.settings.queues.arrange.remove(arrangeJobId(job));
    await this.settings.queues.arrange.add(arrangeJobId(job), job);
    const [queued] = await this.db
      .update(editionRelease)
      .set({ arrangeStatus: "queued", arrangeError: null })
      .where(eq(editionRelease.id, row.id))
      .returning();
    return queued ?? row;
  }

  /** One preview at a time per user: a 409 while another is waiting or being made. */
  private async onePreviewAtATime(owner: User): Promise<void> {
    const waiting = await this.db
      .select()
      .from(releasePreview)
      .where(
        and(
          eq(releasePreview.requestedBy, owner.id),
          inArray(releasePreview.status, ["queued", "building"]),
        ),
      );
    if ((await this.refreshPreviews(waiting)).some((p) => pending(p.status)))
      throw new ConflictException({ code: "preview-in-progress" });
  }

  /** One full build at a time per user, and at most the daily limit. */
  private async mayBuild(owner: User): Promise<void> {
    const building = await this.db
      .select({ row: editionRelease })
      .from(editionRelease)
      .innerJoin(edition, eq(edition.id, editionRelease.editionId))
      .where(
        and(
          eq(edition.ownerId, owner.id),
          inArray(editionRelease.buildStatus, ["queued", "building"]),
        ),
      );
    for (const b of building)
      if (pending((await this.refresh(b.row)).buildStatus))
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

  /** Whether the arrangement saved puts pages on the other side from the one they were set on. */
  private needsMirror(row: ReleaseRow, map: readonly PageVerses[]): boolean {
    const arrangement = (row.arrangement as Arrangement | null) ?? EMPTY;
    return this.plan(row, map, arrangement).pages.some((p) => p.kind === "text" && p.mirrored);
  }

  /** Queues setting the build's text mirrored, again if it was asked for before. */
  private async queueMirror(row: ReleaseRow): Promise<ReleaseRow> {
    const job = { releaseId: row.id, innerExtra: innerExtraOf(row) };
    await this.settings.queues.mirror.remove(mirrorJobId(job));
    await this.settings.queues.mirror.add(mirrorJobId(job), job);
    const [queued] = await this.db
      .update(editionRelease)
      .set({ mirrorStatus: "queued" })
      .where(eq(editionRelease.id, row.id))
      .returning();
    return queued ?? row;
  }

  /**
   * A bound draft's mirrored text: queued once its build is done, then followed in its queue.
   * Once it's there, an arrangement that was waiting for it has its PDFs made.
   */
  private async refreshMirror(r: ReleaseRow): Promise<ReleaseRow> {
    if (r.publishedAt || r.buildStatus !== "done" || formatOfRow(r).binding === "saddle") return r;
    if (r.mirrorStatus === "none")
      return !needsBuild(r) && (await this.hasText(r.id)) ? this.queueMirror(r) : r;
    if (!pending(r.mirrorStatus)) return r;
    const job = await this.settings.queues.mirror.state(mirrorJobId({ releaseId: r.id }));
    const status: ReleaseRow["mirrorStatus"] | null =
      !job || job.state === "failed"
        ? "failed"
        : job.state === "completed"
          ? "done"
          : job.state === "active" && r.mirrorStatus === "queued"
            ? "building"
            : null;
    if (!status) return r;
    const [updated] = await this.db
      .update(editionRelease)
      .set({ mirrorStatus: status })
      .where(
        and(
          eq(editionRelease.id, r.id),
          inArray(editionRelease.mirrorStatus, ["queued", "building"]),
        ),
      )
      .returning();
    if (!updated) {
      const [now] = await this.db.select().from(editionRelease).where(eq(editionRelease.id, r.id));
      return now ?? r;
    }
    // Made as soon as the mirrored text is there, when the user asked for the PDFs before.
    if (
      status !== "done" ||
      updated.arrangeStatus !== "waiting" ||
      needsBuild(updated) ||
      updated.arrangedRevision === updated.arrangementRevision
    )
      return updated;
    const map = await this.readMap(updated.id);
    return map && this.needsMirror(updated, map) ? this.arrangeNow(updated) : updated;
  }

  /** `queueArrange` from a refresh: a refusal shows as a failed arrange, not as the request's. */
  private arrangeNow(row: ReleaseRow): Promise<ReleaseRow> {
    return this.queueArrange(row).catch(async (error) => {
      if (!(error instanceof BadRequestException)) throw error;
      // The reason is on the row now (a document gone).
      const [failed] = await this.db
        .select()
        .from(editionRelease)
        .where(eq(editionRelease.id, row.id));
      return failed ?? row;
    });
  }

  /**
   * Brings the release's waiting and running full build, its mirrored text, and its PDFs being
   * arranged again, up to date with their queues.
   */
  async refresh(release: ReleaseRow): Promise<ReleaseRow> {
    const r = await this.refreshMirror(await this.refreshBuild(release));
    if (!pending(r.arrangeStatus)) return r;
    const job = await this.settings.queues.arrange.state(
      arrangeJobId({ releaseId: r.id, revision: r.arrangementRevision }),
    );
    const change: Partial<ReleaseRow> | null = !job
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
      .update(editionRelease)
      .set(change)
      .where(eq(editionRelease.id, r.id))
      .returning();
    return updated ?? r;
  }

  /**
   * Brings a waiting or running full build up to date with its queue. Once it's done, the
   * arrangement is carried over to its text (`reanchor`, book-designer.md §6.6): each picture leaf
   * follows its verse, the leaves that moved kept to tell the user, the designs' text sized for its
   * page. Its PDFs are made when they are asked for, at the download.
   */
  private async refreshBuild(r: ReleaseRow): Promise<ReleaseRow> {
    if (!pending(r.buildStatus)) return r;
    const job = await this.settings.queues.full.state(fullJobId({ releaseId: r.id }));
    const change: Partial<ReleaseRow> | null = !job
      ? { buildStatus: "failed", buildError: "lost", builtAt: new Date() }
      : job.state === "completed"
        ? {
            buildStatus: "done",
            pages: job.result.pages,
            spine: job.result.spine,
            renderer: job.result.renderer,
            innerMargin: job.result.innerMargin,
            builtAt: new Date(),
            ...(await this.carriedOver(r)),
          }
        : job.state === "failed"
          ? { buildStatus: "failed", buildError: job.error, builtAt: new Date() }
          : job.state === "active" && r.buildStatus === "queued"
            ? { buildStatus: "building" }
            : null;
    if (!change) return r;
    const [updated] = await this.db
      .update(editionRelease)
      .set(change)
      .where(
        and(
          eq(editionRelease.id, r.id),
          inArray(editionRelease.buildStatus, ["queued", "building"]),
        ),
      )
      .returning();
    if (!updated) {
      // Brought up to date meanwhile, by another request.
      const [now] = await this.db.select().from(editionRelease).where(eq(editionRelease.id, r.id));
      return now ?? r;
    }
    // Its PDFs are made when they're asked for, at the download (the owner, 2026-12-12).
    return updated;
  }

  /** The release's arrangement carried over to the text its new build set (`reanchor`). */
  private async carriedOver(r: ReleaseRow): Promise<Partial<ReleaseRow>> {
    const built = builtOf(r);
    const width = built?.format.width ?? null;
    const saved = r.arrangement as Arrangement | null;
    if (!saved || !built || width === null) return { designWidth: width, moved: null };
    const map = await this.readMap(r.id);
    if (!map) return { moved: null };
    const format = withPrint(built.format, printOfRow(r));
    const sheets = format.binding === "saddle" ? (bookletOf(format)?.sheets ?? 1) : 1;
    const anchored = reanchor(saved, map, format.binding);
    const { moved } = anchored;
    // A leaf placed before there was a text to anchor it (a copy's, the seeder's) takes its verse.
    const arrangement = {
      ...anchored.arrangement,
      inserts: anchored.arrangement.inserts.map((i) =>
        i.anchor === null ? { ...i, anchor: anchorAt(i.after, map) } : i,
      ),
    };
    // Booklets the user made shorter keep their sizes, as far as the new booklets hold them.
    const fixed = Object.fromEntries(
      Object.entries(arrangement.fixed).filter(([, n]) => n <= sheets),
    );
    const plan = planBook({
      binding: format.binding,
      textPages: map.length,
      sheets,
      arrangement: { ...arrangement, fixed },
    });
    const carried = sizedFor(
      keepDesigns({ ...arrangement, fixed }, arrangement, plan.insertPages),
      r.designWidth,
      width,
    );
    return {
      arrangement: carried,
      designWidth: width,
      moved: moved.length > 0 ? moved : null,
      arrangementRevision: r.arrangementRevision + 1,
    };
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
          .update(releasePreview)
          .set(change)
          .where(this.previewWhere(r))
          .returning();
        return updated ?? r;
      }),
    );
  }
}

/** The arrangement with one insert, by its ID, replaced. */
const withInsert = (
  arrangement: Arrangement,
  insert: Arrangement["inserts"][number],
): Arrangement => ({
  ...arrangement,
  inserts: arrangement.inserts.map((i) => (i.id === insert.id ? insert : i)),
});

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
