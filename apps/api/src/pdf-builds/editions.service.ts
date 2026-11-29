import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, compilation, edition, editionRelease, eq, sql } from "@scripturetips/db";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database } from "../database.ts";

export interface EditionView {
  readonly id: string;
  readonly title: string;
  /** The user's own note of what it's for. */
  readonly description: string | null;
  /** The compilation it's drawn from. */
  readonly compilation: { readonly slug: string; readonly title: string };
  /** How many releases it has: the editor opens at *Releases* once there's one. */
  readonly releases: number;
  readonly createdAt: string;
}

/** An edition's row, with its compilation's slug. */
export type EditionRow = typeof edition.$inferSelect & { readonly slug: string };

/**
 * The user's editions (book-designer.md §8): the content of a printed book, drawn from one of
 * their compilations. Only a user with a handle has them.
 */
@Injectable()
export class EditionsService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** All of the user's editions, oldest first. */
  async list(owner: User): Promise<EditionView[]> {
    mayPrint(owner);
    return this.views(eq(edition.ownerId, owner.id));
  }

  async get(owner: User, id: string): Promise<EditionView> {
    const e = await this.own(owner, id);
    const [found] = await this.views(eq(edition.id, e.id));
    if (!found) throw new NotFoundException({ code: "unknown-edition" });
    return found;
  }

  /** A new edition of one of the user's compilations, named as they named it. */
  async create(owner: User, slug: string, title: string): Promise<EditionView> {
    mayPrint(owner);
    const [c] = await this.db
      .select()
      .from(compilation)
      .where(and(eq(compilation.ownerId, owner.id), eq(compilation.slug, slug.toLowerCase())));
    if (!c) throw new NotFoundException({ code: "unknown-compilation" });
    const [row] = await this.db
      .insert(edition)
      .values({ compilationId: c.id, ownerId: owner.id, title })
      .returning();
    if (!row) throw new Error("no edition");
    return this.get(owner, row.id);
  }

  /** Renames it, and sets its description when one is given. */
  async change(
    owner: User,
    id: string,
    to: { title: string; description?: string | null | undefined },
  ): Promise<EditionView> {
    const e = await this.own(owner, id);
    await this.db
      .update(edition)
      .set({
        title: to.title,
        ...(to.description === undefined ? {} : { description: to.description }),
        updatedAt: new Date(),
      })
      .where(eq(edition.id, e.id));
    return this.get(owner, e.id);
  }

  /** The user's edition `id`, with its compilation's slug, or a 404. */
  async own(owner: User, id: string): Promise<EditionRow> {
    mayPrint(owner);
    const [found] = await this.db
      .select({ row: edition, slug: compilation.slug })
      .from(edition)
      .innerJoin(compilation, eq(compilation.id, edition.compilationId))
      .where(and(eq(edition.id, id), eq(edition.ownerId, owner.id)));
    if (!found) throw new NotFoundException({ code: "unknown-edition" });
    return { ...found.row, slug: found.slug };
  }

  private async views(where: ReturnType<typeof eq>): Promise<EditionView[]> {
    const rows = await this.db
      .select({
        row: edition,
        slug: compilation.slug,
        compilationTitle: compilation.title,
        releases: sql<number>`(select count(*)::int from ${editionRelease}
          where ${editionRelease.editionId} = ${edition.id})`,
      })
      .from(edition)
      .innerJoin(compilation, eq(compilation.id, edition.compilationId))
      .where(where)
      .orderBy(asc(edition.createdAt), asc(edition.id));
    return rows.map((r) => ({
      id: r.row.id,
      title: r.row.title,
      description: r.row.description,
      compilation: { slug: r.slug, title: r.compilationTitle },
      releases: r.releases,
      createdAt: r.row.createdAt.toISOString(),
    }));
  }
}

/** Bible printing needs a handle (book-designer.md §8): a 403 without one. */
export function mayPrint(owner: User): void {
  if (!owner.handle) throw new ForbiddenException({ code: "handle-required" });
}
