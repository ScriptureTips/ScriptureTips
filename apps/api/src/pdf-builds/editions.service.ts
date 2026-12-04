import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, compilation, edition, editionRelease, eq, sql } from "@scripturetips/db";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database } from "../database.ts";

export interface EditionView {
  readonly id: string;
  readonly title: string;
  /** The compilation it was made from; null once that's deleted (its releases keep their copy). */
  readonly compilation: { readonly slug: string; readonly title: string } | null;
  /** How many releases it has: always one at least, since it goes with its last. */
  readonly releases: number;
  readonly createdAt: string;
}

/** An edition's row, with its compilation's slug (null once the compilation is deleted). */
export type EditionRow = typeof edition.$inferSelect & { readonly slug: string | null };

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

  /** The user's edition `id`, with its compilation's slug, or a 404. */
  async own(owner: User, id: string): Promise<EditionRow> {
    mayPrint(owner);
    const [found] = await this.db
      .select({ row: edition, slug: compilation.slug })
      .from(edition)
      .leftJoin(compilation, eq(compilation.id, edition.compilationId))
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
      .leftJoin(compilation, eq(compilation.id, edition.compilationId))
      .where(where)
      .orderBy(asc(edition.createdAt), asc(edition.id));
    return rows.map((r) => ({
      id: r.row.id,
      title: r.row.title,
      compilation:
        r.slug !== null && r.compilationTitle !== null
          ? { slug: r.slug, title: r.compilationTitle }
          : null,
      releases: r.releases,
      createdAt: r.row.createdAt.toISOString(),
    }));
  }
}

/** Bible printing needs a handle (book-designer.md §8): a 403 without one. */
export function mayPrint(owner: User): void {
  if (!owner.handle) throw new ForbiddenException({ code: "handle-required" });
}
