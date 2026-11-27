import { isDeepStrictEqual } from "node:util";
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
  BUILD_FILES,
  type BuildFile,
  buildPrefix,
  checkLayout,
  DEFAULT_LAYOUT,
  describeCompilation,
  formatOf,
  type LayoutSettings,
  layoutSettings,
  type PdfJob,
  type SourceVerse,
} from "@scripturetips/book";
import {
  and,
  compilation,
  desc,
  edition,
  editionRelease,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  notInArray,
  pdfBuild,
  pdfBuildRun,
  sql,
} from "@scripturetips/db";
import { BOOKS } from "@scripturetips/passage";
import { formatPassage, parseReference } from "@scripturetips/reference";
import type { SchemeId } from "@scripturetips/versification";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database } from "../database.ts";
import { TranslationsService } from "../translations/translations.service.ts";
import { type EditionContent, EditionContentService } from "./edition-content.service.ts";
import { EditionsService } from "./editions.service.ts";
import { ReleasesService } from "./releases.service.ts";
import type { BuildSettings } from "./settings.ts";
import { BUILD_SETTINGS } from "./tokens.ts";

export interface BuildView {
  readonly id: string;
  /** The edition it is made in, and its title. */
  readonly editionId: string;
  readonly edition: string;
  /** The release it was built from; null for a build without one. */
  readonly releaseId: string | null;
  /** A release's build's layout, fixed once published; null for a build without a release. */
  readonly settings: LayoutSettings | null;
  /** Its PDF was made with other settings than it has now. */
  readonly outdated: boolean;
  /** When it was published, which locks it; null for a draft. */
  readonly publishedAt: string | null;
  /** Its number among its release's published builds (the E of R1E2); null for a draft. */
  readonly number: number | null;
  /** The build this one reproduces, when it is a rerun. */
  readonly rerunOf: string | null;
  /** What it covers, as entered ("Ruth"); null for the whole compilation. */
  readonly scope: string | null;
  /** `unbuilt` until a release's draft has had its PDF asked for. */
  readonly status: Row["status"];
  readonly pages: number | null;
  /** The cover's spine width, in mm. */
  readonly spine: number | null;
  /** The renderer and its version ("typst 0.15.1"). */
  readonly renderer: string | null;
  /** The inner margin it was set with, in mm: the format's, widened for the page count. */
  readonly innerMargin: number | null;
  readonly error: string | null;
  readonly requestedAt: string;
  readonly finishedAt: string | null;
  /** The files that can be downloaded now. */
  readonly files: BuildFile[];
}

type Row = typeof pdfBuild.$inferSelect;

/** The files that make a build's print: without them there's nothing to hand to a printer. */
const PRINT_FILES: readonly BuildFile[] = ["book.pdf", "cover.pdf"];

const printable = (files: readonly BuildFile[]) => PRINT_FILES.every((f) => files.includes(f));

const layoutOf = (stored: unknown) =>
  stored ? layoutSettings(stored as Parameters<typeof layoutSettings>[0]) : null;

/** Whether a build's PDF was asked for with other settings than it has now. */
const outdated = (r: Row) =>
  r.builtSettings !== null && !isDeepStrictEqual(layoutOf(r.builtSettings), layoutOf(r.settings));

const pending = (r: Row) => r.status === "queued" || r.status === "building";

/** Refuses settings a book can't be set with (packages/book `checkLayout`). */
function check(settings: LayoutSettings): void {
  const code = checkLayout(settings);
  if (code) throw new BadRequestException({ code });
}

/** The book a release's or an edition's content describes, in a format and fonts. */
function describe(
  content: EditionContent,
  layout: Pick<Parameters<typeof describeCompilation>[0], "format" | "fonts">,
  label: string | undefined,
) {
  return describeCompilation({
    ...layout,
    title: content.title,
    subtitle: label ?? content.abbreviation,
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

const view = (r: Row, editionTitle: string): BuildView => ({
  id: r.id,
  editionId: r.editionId,
  edition: editionTitle,
  releaseId: r.releaseId,
  settings: layoutOf(r.settings),
  outdated: outdated(r),
  publishedAt: r.publishedAt?.toISOString() ?? null,
  number: r.number,
  rerunOf: r.rerunOf,
  scope: r.scope,
  status: r.status,
  pages: r.pages,
  spine: r.spine,
  renderer: r.renderer,
  innerMargin: r.innerMargin,
  error: r.error,
  requestedAt: r.requestedAt.toISOString(),
  finishedAt: r.finishedAt?.toISOString() ?? null,
  files:
    r.status === "done"
      ? (Object.keys(BUILD_FILES) as BuildFile[])
      : r.status === "failed"
        ? ["book.json"]
        : [],
});

/**
 * PDF builds of a compilation's editions (book-designer.md §8, §9): describes the book, stores its
 * `book.json`, and queues it for the PDF worker. A release's build prints the release's content in
 * its own layout: a draft, changed and built in its own place as often as wanted, until it's
 * published, which locks and numbers it. A build without a release prints the edition as it is, in
 * its format; a rerun makes it again, as a new one, from the files it kept. A build is private, for
 * the user's own use, so only the license problems that forbid any use or change stop it; what an
 * edition may carry when it's given away or sold is checked with editions (domain-model §7).
 */
@Injectable()
export class PdfBuildsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(TranslationsService) private readonly translations: TranslationsService,
    @Inject(EditionsService) private readonly editions: EditionsService,
    @Inject(BUILD_SETTINGS) private readonly settings: BuildSettings,
    @Inject(EditionContentService) private readonly editionContent: EditionContentService,
    @Inject(ReleasesService) private readonly releases: ReleasesService,
  ) {}

  /** The compilation's builds, newest first, with their state brought up to date. */
  async list(owner: User, slug: string): Promise<BuildView[]> {
    const c = await this.compilation(owner, slug);
    const rows = await this.db
      .select()
      .from(pdfBuild)
      // A draft with nothing built yet is only on its release's pages.
      .where(and(eq(pdfBuild.compilationId, c.id), ne(pdfBuild.status, "unbuilt")))
      .orderBy(desc(pdfBuild.requestedAt))
      .limit(20);
    return this.views(await this.refresh(rows));
  }

  /** All of a release's builds, newest first, each with the files it has in the store now. */
  async forRelease(
    owner: User,
    slug: string,
    editionId: string,
    releaseId: string,
  ): Promise<BuildView[]> {
    const release = await this.releases.get(owner, slug, editionId, releaseId);
    const rows = await this.refresh(
      await this.db
        .select()
        .from(pdfBuild)
        .where(eq(pdfBuild.releaseId, release.id))
        .orderBy(desc(pdfBuild.requestedAt)),
    );
    return this.stored(rows);
  }

  /** Builds as the file store has them: a file that has been removed isn't offered. */
  private async stored(rows: Row[]): Promise<BuildView[]> {
    const views = await this.views(rows);
    return Promise.all(views.map(async (v) => ({ ...v, files: await this.present(v) })));
  }

  /** The files of a build that can be downloaded and are in the store. */
  private async present(v: BuildView): Promise<BuildFile[]> {
    if (v.files.length === 0) return [];
    const prefix = buildPrefix(v.id);
    const kept = new Set(await this.settings.store.list(prefix));
    return v.files.filter((f) => kept.has(`${prefix}${f}`));
  }

  /** Builds with their editions' titles. */
  private async views(rows: Row[]): Promise<BuildView[]> {
    const ids = [...new Set(rows.map((r) => r.editionId))];
    const titles = new Map(
      ids.length === 0
        ? []
        : (
            await this.db
              .select({ id: edition.id, title: edition.title })
              .from(edition)
              .where(inArray(edition.id, ids))
          ).map((e) => [e.id, e.title]),
    );
    return rows.map((r) => view(r, titles.get(r.editionId) ?? ""));
  }

  /**
   * Queues a build of the compilation as it is, in an edition (the first, unless one is given):
   * whole, or the books and chapters `scope` names. One build at a time per user, and at most
   * the daily limit (vision §7.1).
   */
  async request(
    owner: User,
    slug: string,
    options: { scope?: string | undefined; edition?: string | undefined } = {},
  ): Promise<BuildView> {
    const { scope } = options;
    const c = await this.compilation(owner, slug);
    const chosen = scope ? await this.chapters(c, scope) : undefined;
    const ed = await this.editions.resolve(c, options.edition);
    await this.mayBuild(owner);
    const content = await this.editionContent.gather(owner, slug, ed, chosen);
    const book = describe(content, { format: formatOf(ed) }, chosen?.label);
    if (book.body.length === 2) throw new BadRequestException({ code: "nothing-to-build" });

    const [row] = await this.db
      .insert(pdfBuild)
      .values({
        compilationId: c.id,
        editionId: ed.id,
        requestedBy: owner.id,
        scope: scope ?? null,
        status: "queued",
      })
      .returning();
    if (!row) throw new Error("no build");
    await this.settings.store.put(
      `${buildPrefix(row.id)}book.json`,
      JSON.stringify(book),
      BUILD_FILES["book.json"],
    );
    await this.queue(owner, { buildId: row.id });
    return view(row, ed.title);
  }

  /**
   * Adds a draft build of a release, in the layout given or the default one, of the whole release
   * or the books and chapters `scope` names. Nothing is built yet.
   */
  async draft(
    owner: User,
    slug: string,
    editionId: string,
    releaseId: string,
    input: { settings?: LayoutSettings | undefined; scope?: string | undefined } = {},
  ): Promise<BuildView> {
    const c = await this.compilation(owner, slug);
    const release = await this.releases.get(owner, slug, editionId, releaseId);
    if (!release.hasContent) throw new ConflictException({ code: "release-without-content" });
    const settings = input.settings ?? DEFAULT_LAYOUT;
    check(settings);
    // A reference that can't be read is refused now rather than at the first build.
    if (input.scope) await this.chapters(c, input.scope);
    const [row] = await this.db
      .insert(pdfBuild)
      .values({
        compilationId: c.id,
        editionId,
        requestedBy: owner.id,
        releaseId: release.id,
        settings,
        scope: input.scope ?? null,
        status: "unbuilt",
      })
      .returning();
    if (!row) throw new Error("no build");
    return (await this.views([row]))[0] as BuildView;
  }

  /** Changes a draft's layout. Its PDF, if it has one, stays until it's built again. */
  async change(owner: User, slug: string, id: string, settings: LayoutSettings) {
    await this.draftRow(owner, slug, id);
    check(settings);
    const [saved] = await this.db
      .update(pdfBuild)
      .set({ settings })
      // Not if it has been published or queued since it was asked.
      .where(
        and(
          eq(pdfBuild.id, id),
          isNull(pdfBuild.publishedAt),
          notInArray(pdfBuild.status, ["queued", "building"]),
        ),
      )
      .returning();
    const row = saved ?? (await this.draftRow(owner, slug, id));
    return (await this.stored([row]))[0] as BuildView;
  }

  /** A release's build that can be changed: a draft that isn't being built. */
  private async draftRow(owner: User, slug: string, id: string): Promise<Row> {
    const row = await this.own(owner, slug, id);
    if (!row.releaseId) throw new ConflictException({ code: "not-a-release-build" });
    if (row.publishedAt) throw new ConflictException({ code: "build-published" });
    if (pending(row)) throw new ConflictException({ code: "build-in-progress" });
    return row;
  }

  /**
   * Builds a release's build in its own place: a draft's first PDF, or another after its settings
   * changed, or one that failed; and any build's again once its PDF is gone. Nothing is built
   * where the PDF of its settings is still there. The same limits as any build, and the licenses
   * are checked as they are now.
   */
  async build(owner: User, slug: string, id: string): Promise<BuildView> {
    const c = await this.compilation(owner, slug);
    const row = await this.own(owner, slug, id);
    const { releaseId, settings: stored } = row;
    const settings = layoutOf(stored);
    if (!releaseId || !settings) throw new ConflictException({ code: "not-a-release-build" });
    if (pending(row)) throw new ConflictException({ code: "build-in-progress" });
    const current = row.builtSettings !== null && !outdated(row);
    const [found] = await this.stored([row]);
    if (current && found && printable(found.files))
      throw new ConflictException({ code: "file-exists" });
    // A draft's settings, saved before a limit changed, are checked again. A published build's
    // are what its PDF was made with.
    if (!row.publishedAt) check(settings);
    await this.mayBuild(owner);
    const chosen = row.scope ? await this.chapters(c, row.scope) : undefined;
    const content = await this.editionContent.checked(
      await this.releases.content(releaseId),
      chosen,
    );
    const files = this.settings.store;
    const prefix = buildPrefix(row.id);
    // A published build, or a draft whose PDF only went missing, is made again from what it kept;
    // anything else is described anew, and what was made before goes.
    const reuse = row.publishedAt !== null || (current && row.status === "done");
    const kept = new Set(reuse ? await files.list(prefix) : []);
    if (!kept.has(`${prefix}book.json`)) {
      const book = describe(content, settings, chosen?.label);
      if (book.body.length === 2) throw new BadRequestException({ code: "nothing-to-build" });
      if (!reuse) await files.removeAll(prefix);
      await files.put(`${prefix}book.json`, JSON.stringify(book), BUILD_FILES["book.json"]);
    }
    const sources = kept.has(`${prefix}book.typ`) && kept.has(`${prefix}cover.typ`);
    // The job goes in before the build is marked as waiting for it: a build marked so without
    // one is taken as lost.
    await this.settings.queue.remove(row.id);
    await this.queue(owner, { buildId: row.id, ...(sources ? { stored: true } : {}) });
    const [queued] = await this.db
      .update(pdfBuild)
      .set({
        status: "queued",
        builtSettings: settings,
        pages: null,
        spine: null,
        renderer: null,
        innerMargin: null,
        error: null,
        finishedAt: null,
      })
      .where(eq(pdfBuild.id, row.id))
      .returning();
    if (!queued) throw new NotFoundException({ code: "unknown-build" });
    return (await this.stored([queued]))[0] as BuildView;
  }

  /**
   * Builds a past build again, as it was: from the `book.json` and the Typst sources it kept, so
   * a change to the templates since doesn't change the print (a build that failed before it
   * stored its sources is built with the templates as they are), as a new build. The same limits
   * as a new build. A release's build is built in its own place instead (`build`).
   */
  async rerun(owner: User, slug: string, id: string): Promise<BuildView> {
    const original = await this.own(owner, slug, id);
    if (original.releaseId) return this.build(owner, slug, id);
    if (pending(original)) throw new ConflictException({ code: "build-in-progress" });
    await this.mayBuild(owner);
    const store = this.settings.store;
    const from = buildPrefix(id);
    const description = await store.get(`${from}book.json`);
    if (!description) throw new NotFoundException({ code: "file-not-ready" });
    const [row] = await this.db
      .insert(pdfBuild)
      .values({
        compilationId: original.compilationId,
        editionId: original.editionId,
        requestedBy: owner.id,
        scope: original.scope,
        rerunOf: original.id,
        status: "queued",
      })
      .returning();
    if (!row) throw new Error("no build");
    const to = buildPrefix(row.id);
    let stored = true;
    for (const name of ["book.json", "book.typ", "cover.typ"] as const) {
      const file = name === "book.json" ? description : await store.get(`${from}${name}`);
      if (file) await store.put(`${to}${name}`, file.body, BUILD_FILES[name]);
      else if (name !== "book.json") stored = false;
    }
    await this.queue(owner, { buildId: row.id, ...(stored ? { stored } : {}) });
    return (await this.views([row]))[0] as BuildView;
  }

  /**
   * Publishes a release's draft that has the PDF of its settings: it's final, its settings can't
   * be changed, and it takes the release's next number. Nothing else is locked, and nothing is
   * made public. Publishing it again changes nothing.
   */
  async publish(owner: User, slug: string, id: string): Promise<BuildView> {
    const row = await this.own(owner, slug, id);
    const { releaseId } = row;
    if (!releaseId) throw new ConflictException({ code: "not-a-release-build" });
    if (pending(row)) throw new ConflictException({ code: "build-in-progress" });
    const [found] = await this.stored([row]);
    if (row.publishedAt && found) return found;
    if (!found || row.status !== "done" || !printable(found.files))
      throw new ConflictException({ code: "file-not-ready" });
    const published = await this.db.transaction(async (tx) => {
      // Held while it's checked, so its settings can't change before it's locked.
      const [now] = await tx.select().from(pdfBuild).where(eq(pdfBuild.id, id)).for("update");
      if (!now) throw new NotFoundException({ code: "unknown-build" });
      if (now.publishedAt) return now;
      if (now.status !== "done") throw new ConflictException({ code: "file-not-ready" });
      if (outdated(now)) throw new ConflictException({ code: "build-outdated" });
      const [counted] = await tx
        .update(editionRelease)
        .set({ publishedCount: sql`${editionRelease.publishedCount} + 1` })
        .where(eq(editionRelease.id, releaseId))
        .returning({ number: editionRelease.publishedCount });
      if (!counted) throw new NotFoundException({ code: "unknown-release" });
      const [saved] = await tx
        .update(pdfBuild)
        .set({ publishedAt: new Date(), number: counted.number })
        .where(eq(pdfBuild.id, id))
        .returning();
      return saved ?? now;
    });
    return {
      ...found,
      publishedAt: published.publishedAt?.toISOString() ?? null,
      number: published.number,
    };
  }

  /**
   * Deletes a build and its files, published or not; its release stays, and a number isn't used
   * again. Not while it's being built, as the worker would store files for it afterwards.
   */
  async remove(owner: User, slug: string, id: string): Promise<void> {
    const row = await this.own(owner, slug, id);
    if (pending(row)) throw new ConflictException({ code: "build-in-progress" });
    await this.settings.store.removeAll(buildPrefix(row.id));
    await this.settings.queue.remove(row.id);
    await this.db.delete(pdfBuild).where(eq(pdfBuild.id, row.id));
  }

  /** The compilation's build `id`, its state brought up to date, or a 404. */
  private async own(owner: User, slug: string, id: string): Promise<Row> {
    const c = await this.compilation(owner, slug);
    const [row] = await this.db
      .select()
      .from(pdfBuild)
      .where(and(eq(pdfBuild.id, id), eq(pdfBuild.compilationId, c.id)));
    if (!row) throw new NotFoundException({ code: "unknown-build" });
    const [current] = await this.refresh([row]);
    return current ?? row;
  }

  /** Queues a job and counts it toward the user's daily limit. */
  private async queue(owner: User, job: PdfJob): Promise<void> {
    await this.settings.queue.add(job);
    await this.db.insert(pdfBuildRun).values({ userId: owner.id });
  }

  /** One build at a time per user, and at most the daily limit. */
  private async mayBuild(owner: User): Promise<void> {
    const queued = await this.refresh(
      await this.db
        .select()
        .from(pdfBuild)
        .where(
          and(eq(pdfBuild.requestedBy, owner.id), inArray(pdfBuild.status, ["queued", "building"])),
        ),
    );
    if (queued.some(pending)) throw new ConflictException({ code: "build-in-progress" });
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

  /** One of a build's files, if it has been made. */
  async file(owner: User, slug: string, id: string, name: BuildFile) {
    const c = await this.compilation(owner, slug);
    const [row] = await this.db
      .select()
      .from(pdfBuild)
      .where(and(eq(pdfBuild.id, id), eq(pdfBuild.compilationId, c.id)));
    if (!row) throw new NotFoundException({ code: "unknown-build" });
    const [current] = await this.refresh([row]);
    if (!current || !view(current, "").files.includes(name))
      throw new NotFoundException({ code: "file-not-ready" });
    const file = await this.settings.store.get(`${buildPrefix(id)}${name}`);
    if (!file) throw new NotFoundException({ code: "file-not-ready" });
    return { ...file, name: `${c.slug}-${name}` };
  }

  /** Deletes the files of every build of the compilation, before the compilation goes. */
  async removeFiles(owner: User, slug: string): Promise<void> {
    const c = await this.compilation(owner, slug);
    const rows = await this.db
      .select({ id: pdfBuild.id })
      .from(pdfBuild)
      .where(eq(pdfBuild.compilationId, c.id));
    for (const r of rows) await this.settings.store.removeAll(buildPrefix(r.id));
  }

  /** Brings queued and running builds up to date with the queue. */
  private async refresh(rows: Row[]): Promise<Row[]> {
    return Promise.all(
      rows.map(async (r) => {
        if (r.status !== "queued" && r.status !== "building") return r;
        const job = await this.settings.queue.state(r.id);
        const change: Partial<Row> | null = !job
          ? { status: "failed", error: "lost", finishedAt: new Date() }
          : job.state === "completed"
            ? {
                status: "done",
                pages: job.result.pages,
                spine: job.result.spine,
                renderer: job.result.renderer,
                innerMargin: job.result.innerMargin,
                finishedAt: new Date(),
              }
            : job.state === "failed"
              ? { status: "failed", error: job.error, finishedAt: new Date() }
              : job.state === "active" && r.status === "queued"
                ? { status: "building" }
                : null;
        if (!change) return r;
        const [updated] = await this.db
          .update(pdfBuild)
          .set(change)
          .where(eq(pdfBuild.id, r.id))
          .returning();
        return updated ?? r;
      }),
    );
  }

  private async compilation(owner: User, slug: string) {
    const [c] = await this.db
      .select()
      .from(compilation)
      .where(and(eq(compilation.ownerId, owner.id), eq(compilation.slug, slug.toLowerCase())));
    if (!c) throw new NotFoundException({ code: "unknown-compilation" });
    return c;
  }

  /**
   * The books and chapters a reference names, whole chapters: "Ruth", "Genesis 1–11", "John 3:16"
   * (all of John 3).
   */
  private async chapters(c: typeof compilation.$inferSelect, scope: string) {
    const counts = await this.translations.verseCounts(c.baseTranslationId);
    const parsed = parseReference(scope, { scheme: c.scheme as SchemeId, verses: counts });
    if (!parsed.ok)
      throw new BadRequestException({ code: parsed.error.code, index: parsed.error.index });
    const order = new Map(BOOKS.map((b, i) => [b.osis, i]));
    const at = (book: string, chapter: number) => (order.get(book) ?? 0) * 1000 + chapter;
    const ranges = parsed.references.map((r) => [
      at(r.entered.start.book, r.entered.start.chapter),
      at(r.entered.end.book, r.entered.end.chapter),
    ]);
    const has = (book: string, chapter: number) =>
      ranges.some(([from = 0, to = 0]) => at(book, chapter) >= from && at(book, chapter) <= to);
    const books = new Set(
      BOOKS.filter((b) =>
        ranges.some(([from = 0, to = 0]) => {
          const i = order.get(b.osis) ?? 0;
          return i >= Math.floor(from / 1000) && i <= Math.floor(to / 1000);
        }),
      ).map((b) => b.osis),
    );
    const label = parsed.references
      .map((r) => formatPassage(r.entered, { verses: counts }))
      .join("; ");
    return { books, has, label };
  }
}
