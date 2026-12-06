/**
 * The pages a user designed and saved to use again (book-designer.md §3.3): private to them. A
 * design is checked as packages/book takes it (`checkElementsDesign`), and the documents it newly
 * places must be the user's own. A document deleted since leaves its ID in the design, which a
 * later change of the design may keep.
 */

import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { checkElementsDesign, type ElementsDesign, elementDocuments } from "@scripturetips/book";
import { and, asc, desc, document, eq, inArray, savedPage, user } from "@scripturetips/db";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database, isUniqueViolation, isUuidShaped } from "../database.ts";
import { readableBy } from "../documents/access.ts";

/** The most pages a user may keep saved. */
export const MAX_SAVED_PAGES = 200;
export const SAVED_PAGE_NAME_MAX = 100;

export interface SavedPageView {
  readonly id: string;
  readonly name: string;
  /** The trim page it was made on, in mm. */
  readonly width: number;
  readonly height: number;
  readonly design: ElementsDesign;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** What's sent to save a page; `design` is checked here, for its own error code. */
export interface SavedPageInput {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly design?: unknown;
}

type Row = typeof savedPage.$inferSelect;

const view = (r: Row): SavedPageView => ({
  id: r.id,
  name: r.name,
  width: r.width,
  height: r.height,
  design: r.design as ElementsDesign,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

/** PostgreSQL keeps no NUL character, in text or in JSON. */
const NUL = "\u0000";

function checkedName(value: string): string {
  const name = value.trim();
  if (name.length < 1 || name.length > SAVED_PAGE_NAME_MAX || name.includes(NUL))
    throw new BadRequestException({ code: "name-invalid" });
  return name;
}

function checkedDesign(value: unknown): ElementsDesign {
  const design = checkElementsDesign(value);
  if (!design || design.elements.some((e) => e.kind === "text" && e.text.includes(NUL)))
    throw new BadRequestException({ code: "design-invalid" });
  return design;
}

const taken = (error: unknown): never => {
  throw isUniqueViolation(error) ? new ConflictException({ code: "saved-page-name-taken" }) : error;
};

@Injectable()
export class SavedPagesService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** The user's saved pages, the one changed last first. */
  async list(owner: User): Promise<{ pages: SavedPageView[] }> {
    const rows = await this.db
      .select()
      .from(savedPage)
      .where(eq(savedPage.ownerId, owner.id))
      .orderBy(desc(savedPage.updatedAt), asc(savedPage.id));
    return { pages: rows.map(view) };
  }

  async create(owner: User, input: SavedPageInput): Promise<SavedPageView> {
    const name = checkedName(input.name);
    const design = checkedDesign(input.design);
    await this.ownDocuments(owner.id, elementDocuments(design));
    const row = await this.db
      .transaction(async (tx) => {
        // The owner's row is held, so saves at once can't pass the limit together.
        await tx.select({ id: user.id }).from(user).where(eq(user.id, owner.id)).for("update");
        const held = await tx
          .select({ id: savedPage.id })
          .from(savedPage)
          .where(eq(savedPage.ownerId, owner.id));
        if (held.length >= MAX_SAVED_PAGES)
          throw new ConflictException({ code: "too-many-saved-pages" });
        const [made] = await tx
          .insert(savedPage)
          .values({ ownerId: owner.id, name, width: input.width, height: input.height, design })
          .returning();
        return made;
      })
      .catch(taken);
    if (!row) throw new Error("no saved page");
    return view(row);
  }

  /** Changes what's given of a saved page. */
  async change(owner: User, id: string, to: Partial<SavedPageInput>): Promise<SavedPageView> {
    const mine = and(eq(savedPage.id, id), eq(savedPage.ownerId, owner.id));
    const [current] = await this.db.select().from(savedPage).where(mine);
    if (!current) throw new NotFoundException({ code: "unknown-saved-page" });
    const name = to.name === undefined ? undefined : checkedName(to.name);
    const design = to.design === undefined ? undefined : checkedDesign(to.design);
    if (design) {
      // Those it already places aren't asked about again: one may have been deleted since.
      const placed = new Set(elementDocuments(current.design as ElementsDesign));
      await this.ownDocuments(
        owner.id,
        elementDocuments(design).filter((d) => !placed.has(d)),
      );
    }
    const [row] = await this.db
      .update(savedPage)
      .set({ name, width: to.width, height: to.height, design, updatedAt: new Date() })
      .where(mine)
      .returning()
      .catch(taken);
    if (!row) throw new NotFoundException({ code: "unknown-saved-page" });
    return view(row);
  }

  async remove(owner: User, id: string): Promise<void> {
    const gone = await this.db
      .delete(savedPage)
      .where(and(eq(savedPage.id, id), eq(savedPage.ownerId, owner.id)))
      .returning({ id: savedPage.id });
    if (gone.length === 0) throw new NotFoundException({ code: "unknown-saved-page" });
  }

  /** Refuses a document that isn't the user's or the library's: another's is the same as none. */
  private async ownDocuments(ownerId: string, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const found = ids.every(isUuidShaped)
      ? await this.db
          .select({ id: document.id })
          .from(document)
          .where(and(readableBy(ownerId), inArray(document.id, [...ids])))
      : [];
    if (found.length !== ids.length) throw new BadRequestException({ code: "document-not-found" });
  }
}
