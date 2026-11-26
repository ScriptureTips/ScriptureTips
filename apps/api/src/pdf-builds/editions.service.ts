import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  buildPrefix,
  DEFAULT_EDITION,
  type EditionFormat,
  LIMITS,
  TRIM_PRESETS,
} from "@scripturetips/book";
import { and, asc, compilation, edition, eq, pdfBuild } from "@scripturetips/db";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database } from "../database.ts";
import type { BuildSettings } from "./settings.ts";
import { BUILD_SETTINGS } from "./tokens.ts";

export interface EditionView extends EditionFormat {
  readonly id: string;
  readonly title: string;
  /** The preset the trim size is (`152x229`, `a5` …), or null for a custom size. */
  readonly preset: string | null;
  readonly createdAt: string;
}

type Row = typeof edition.$inferSelect;

/** What a new edition is called when the compilation has none yet. */
export const FIRST_EDITION_TITLE = "Standard";

const view = (r: Row): EditionView => ({
  id: r.id,
  title: r.title,
  width: r.width,
  height: r.height,
  binding: r.binding,
  caliper: r.caliper,
  color: r.color,
  bleed: r.bleed,
  preset: TRIM_PRESETS.find((p) => p.width === r.width && p.height === r.height)?.id ?? null,
  createdAt: r.createdAt.toISOString(),
});

/** Settings to set; one left out (or undefined) stays as it was. */
export type FormatChanges = { readonly [K in keyof EditionFormat]?: EditionFormat[K] | undefined };

const given = <T extends object>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/** Checks what the schema can't: a size a book can have (book-designer.md §4). */
export function checkFormat(f: FormatChanges): void {
  const out = (key: keyof typeof LIMITS) => {
    const v = f[key];
    return v !== undefined && (v < LIMITS[key].min || v > LIMITS[key].max);
  };
  for (const key of ["width", "height", "caliper", "bleed"] as const)
    if (out(key)) throw new BadRequestException({ code: `${key}-out-of-range` });
}

/**
 * Editions of a compilation (book-designer.md §4, §8): the format its PDFs are built in. A
 * compilation always has at least one: the first is made on demand, so compilations that were
 * built before editions existed keep working.
 *
 * Planned (domain-model §8): the format moves to each build, and an edition's content is released
 * as versions.
 */
@Injectable()
export class EditionsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(BUILD_SETTINGS) private readonly settings: BuildSettings,
  ) {}

  /** The compilation's editions, oldest first (the first is the default). */
  async list(owner: User, slug: string): Promise<EditionView[]> {
    const c = await this.compilation(owner, slug);
    return (await this.rows(c.id, owner.id)).map(view);
  }

  async create(
    owner: User,
    slug: string,
    input: { title: string } & FormatChanges,
  ): Promise<EditionView> {
    const c = await this.compilation(owner, slug);
    checkFormat(input);
    await this.rows(c.id, owner.id);
    const [row] = await this.db
      .insert(edition)
      .values({
        ...({ ...DEFAULT_EDITION, ...given(input) } as EditionFormat),
        title: input.title,
        compilationId: c.id,
        ownerId: owner.id,
      })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new ConflictException({ code: "edition-title-taken" });
    return view(row);
  }

  async update(
    owner: User,
    slug: string,
    id: string,
    input: FormatChanges & { title?: string | undefined },
  ): Promise<EditionView> {
    const c = await this.compilation(owner, slug);
    checkFormat(input);
    const [existing] = await this.db
      .select()
      .from(edition)
      .where(and(eq(edition.id, id), eq(edition.compilationId, c.id)));
    if (!existing) throw new NotFoundException({ code: "unknown-edition" });
    if (input.title !== undefined && input.title !== existing.title) {
      const [taken] = await this.db
        .select({ id: edition.id })
        .from(edition)
        .where(and(eq(edition.compilationId, c.id), eq(edition.title, input.title)));
      if (taken) throw new ConflictException({ code: "edition-title-taken" });
    }
    const [row] = await this.db
      .update(edition)
      .set({ ...given(input), updatedAt: new Date() })
      .where(eq(edition.id, id))
      .returning();
    return view(row ?? existing);
  }

  /** Deletes an edition and its builds, files and all. A compilation keeps at least one. */
  async remove(owner: User, slug: string, id: string): Promise<void> {
    const c = await this.compilation(owner, slug);
    const all = await this.rows(c.id, owner.id);
    if (!all.some((e) => e.id === id)) throw new NotFoundException({ code: "unknown-edition" });
    if (all.length === 1) throw new ConflictException({ code: "last-edition" });
    const builds = await this.db
      .select({ id: pdfBuild.id })
      .from(pdfBuild)
      .where(eq(pdfBuild.editionId, id));
    for (const b of builds) await this.settings.store.removeAll(buildPrefix(b.id));
    await this.db.delete(edition).where(eq(edition.id, id));
  }

  /** The edition a build is made in: the one asked for, or the compilation's first. */
  async resolve(c: typeof compilation.$inferSelect, owner: User, id?: string): Promise<Row> {
    const all = await this.rows(c.id, owner.id);
    const found = id ? all.find((e) => e.id === id) : all[0];
    if (!found) throw new NotFoundException({ code: "unknown-edition" });
    return found;
  }

  private async rows(compilationId: string, ownerId: string): Promise<Row[]> {
    const all = await this.db
      .select()
      .from(edition)
      .where(eq(edition.compilationId, compilationId))
      .orderBy(asc(edition.createdAt), asc(edition.id));
    if (all.length > 0) return all;
    // Made on demand; if two requests race, the unique title keeps one of them.
    await this.db
      .insert(edition)
      .values({ ...DEFAULT_EDITION, title: FIRST_EDITION_TITLE, compilationId, ownerId })
      .onConflictDoNothing();
    return this.db
      .select()
      .from(edition)
      .where(eq(edition.compilationId, compilationId))
      .orderBy(asc(edition.createdAt), asc(edition.id));
  }

  private async compilation(owner: User, slug: string) {
    const [c] = await this.db
      .select()
      .from(compilation)
      .where(and(eq(compilation.ownerId, owner.id), eq(compilation.slug, slug.toLowerCase())));
    if (!c) throw new NotFoundException({ code: "unknown-compilation" });
    return c;
  }
}
