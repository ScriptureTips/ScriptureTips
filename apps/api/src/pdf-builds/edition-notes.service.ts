import { Inject, Injectable } from "@nestjs/common";
import {
  annotation,
  annotationCollectionItem,
  asc,
  editionCollection,
  eq,
  type SQL,
  scriptureLink,
  sql,
} from "@scripturetips/db";
import { toOrdinalRange } from "@scripturetips/passage";
import { CollectionsService, type ItemView } from "../annotations/collections.service.ts";
import { type ItemKind, ownCollections } from "../annotations/membership.ts";
import type { User } from "../auth/session.ts";
import { DATABASE, type Database } from "../database.ts";
import { passageOf } from "../links/words.ts";
import { EditionsService } from "./editions.service.ts";

/** A link or an annotation an edition prints, seen from the passage that was asked about. */
export interface EditionNote extends ItemView {
  /** Which end is in the passage: its words (`source`), or where a link goes (`target`). */
  readonly end: "source" | "target";
}

/**
 * The link and annotation collections chosen for an edition (domain-model §8, `NoteStream`), and
 * what they hold on a passage.
 */
@Injectable()
export class EditionNotesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(EditionsService) private readonly editions: EditionsService,
    @Inject(CollectionsService) private readonly collections: CollectionsService,
  ) {}

  /** The IDs of the edition's collections, in the order they were chosen. */
  async chosen(owner: User, slug: string, id: string): Promise<string[]> {
    const e = await this.editions.own(owner, slug, id);
    return this.of(e.id);
  }

  /** Makes these (the user's own) the edition's collections, and no others. */
  async choose(owner: User, slug: string, id: string, ids: readonly string[]): Promise<string[]> {
    const e = await this.editions.own(owner, slug, id);
    const wanted = await ownCollections(this.db, owner, ids);
    const had = await this.of(e.id);
    await this.db.transaction(async (tx) => {
      // Those kept keep their place.
      for (const collectionId of had.filter((c) => !wanted.includes(c)))
        await tx
          .delete(editionCollection)
          .where(
            sql`${editionCollection.editionId} = ${e.id} and ${editionCollection.collectionId} = ${collectionId}`,
          );
      const joining = wanted.filter((c) => !had.includes(c));
      if (joining.length > 0)
        await tx
          .insert(editionCollection)
          .values(joining.map((collectionId) => ({ editionId: e.id, collectionId })))
          .onConflictDoNothing();
    });
    return this.of(e.id);
  }

  /**
   * The links (with either end in it) and annotations on a canonical passage that are in one of
   * the edition's collections, all of them, in verse order.
   */
  async notes(owner: User, slug: string, id: string, osis: string): Promise<EditionNote[]> {
    const range = toOrdinalRange(passageOf(osis));
    const e = await this.editions.own(owner, slug, id);
    const within = (column: SQL) => sql`${column} && int4range(${range.start}, ${range.end}, '[]')`;
    const chosen = (column: "link_id" | "annotation_id", item: SQL) =>
      sql`exists (select 1 from ${annotationCollectionItem} i
        join ${editionCollection} c on c.collection_id = i.collection_id
        where c.edition_id = ${e.id} and i.${sql.raw(column)} = ${item})`;
    const source = within(sql`l.source_range`);
    const found = await this.db.execute<{ kind: ItemKind; id: string; end: EditionNote["end"] }>(
      sql`
      select kind, id, "end" from (
        select 'link' as kind, l.id, case when ${source} then 'source' else 'target' end as "end",
            lower(case when ${source} then l.source_range else l.target_range end) as at,
            l.created_at
          from ${scriptureLink} l
          where l.owner_id = ${owner.id} and (${source} or ${within(sql`l.target_range`)})
            and ${chosen("link_id", sql`l.id`)}
        union all
        select 'annotation' as kind, a.id, 'source' as "end", lower(a.source_range) as at,
            a.created_at
          from ${annotation} a
          where a.owner_id = ${owner.id} and ${within(sql`a.source_range`)}
            and ${chosen("annotation_id", sql`a.id`)}
      ) notes
      order by at, created_at, id`,
    );
    const listed = [...found];
    const views = await this.collections.views(listed);
    return listed.flatMap((r) => {
      const view = views.get(`${r.kind}:${r.id}`);
      return view ? [{ ...view, end: r.end }] : [];
    });
  }

  private async of(editionId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: editionCollection.collectionId })
      .from(editionCollection)
      .where(eq(editionCollection.editionId, editionId))
      .orderBy(asc(editionCollection.createdAt), asc(editionCollection.collectionId));
    return rows.map((r) => r.id);
  }
}
