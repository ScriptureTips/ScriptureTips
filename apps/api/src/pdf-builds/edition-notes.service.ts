import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  and,
  annotation,
  annotationCollection,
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

/** One of the user's collections, as the edition's *Annotations* page shows it. */
export interface CollectionChoice {
  readonly id: string;
  readonly title: string;
  readonly links: number;
  readonly annotations: number;
  /** The words of its annotations and links' notes. */
  readonly words: number;
  /** How many chapters its items are in: an annotation's, and both ends of a link. */
  readonly chapters: number;
  /** The edition prints it. */
  readonly included: boolean;
}

/** The user's collections for an edition, and how many chapters the chosen ones are in together. */
export interface CollectionChoices {
  readonly collections: CollectionChoice[];
  readonly chapters: number;
}

/** A passage's chapter, from its first verse's OSIS ID (`Matt.1.1` → `Matt.1`). */
const CHAPTER = (osis: SQL) =>
  sql`split_part(${osis}, '.', 1) || '.' || split_part(${osis}, '.', 2)`;

/** How many words a text has: its runs of non-space characters. */
export const WORDS = (text: SQL) =>
  sql`coalesce(array_length(regexp_split_to_array(nullif(btrim(${text}), ''), '\\s+'), 1), 0)`;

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

  /**
   * The user's collections as the *Annotations* page shows them, by title: what each holds, and
   * whether the edition prints it.
   */
  async choices(owner: User, id: string): Promise<CollectionChoices> {
    const e = await this.editions.own(owner, id);
    const chosen = new Set(await this.of(e.id));
    const rows = await this.db.execute<{
      id: string;
      title: string;
      links: number;
      annotations: number;
      words: number;
    }>(sql`
      select c.id, c.title,
          count(i.link_id)::int as links,
          count(i.annotation_id)::int as annotations,
          coalesce(sum(${WORDS(sql`coalesce(a.body, l.note, '')`)}), 0)::int as words
        from ${annotationCollection} c
        left join ${annotationCollectionItem} i on i.collection_id = c.id
        left join ${annotation} a on a.id = i.annotation_id
        left join ${scriptureLink} l on l.id = i.link_id
        where c.owner_id = ${owner.id}
        group by c.id, c.title
        order by lower(c.title), c.id`);
    // Each collection's chapters: where its annotations are, and where both ends of its links are.
    const placed = await this.db.execute<{ id: string; chapter: string }>(sql`
      select distinct i.collection_id as id, x.chapter
        from ${annotationCollectionItem} i
        join ${annotationCollection} c on c.id = i.collection_id
        left join ${annotation} a on a.id = i.annotation_id
        left join ${scriptureLink} l on l.id = i.link_id
        cross join lateral (values
          (${CHAPTER(sql`coalesce(a.source_start, l.source_start)`)}),
          (case when l.id is null then null else ${CHAPTER(sql`l.target_start`)} end)
        ) as x(chapter)
        where c.owner_id = ${owner.id} and x.chapter is not null`);
    const chaptersOf = new Map<string, Set<string>>();
    for (const p of placed)
      chaptersOf.set(p.id, (chaptersOf.get(p.id) ?? new Set()).add(p.chapter));
    const together = new Set([...chosen].flatMap((c) => [...(chaptersOf.get(c) ?? [])]));
    return {
      collections: [...rows].map((r) => ({
        ...r,
        chapters: chaptersOf.get(r.id)?.size ?? 0,
        included: chosen.has(r.id),
      })),
      chapters: together.size,
    };
  }

  /** Puts one of the user's collections into the edition, or takes it out. */
  async include(
    owner: User,
    id: string,
    collectionId: string,
    included: boolean,
  ): Promise<CollectionChoices> {
    const e = await this.editions.own(owner, id);
    const [own] = await ownCollections(this.db, owner, [collectionId]);
    if (!own) throw new NotFoundException({ code: "unknown-collection" });
    if (included)
      await this.db
        .insert(editionCollection)
        .values({ editionId: e.id, collectionId: own })
        .onConflictDoNothing();
    else
      await this.db
        .delete(editionCollection)
        .where(and(eq(editionCollection.editionId, e.id), eq(editionCollection.collectionId, own)));
    return this.choices(owner, id);
  }

  /**
   * The links (with either end in it) and annotations on a canonical passage that are in one of
   * the edition's collections, all of them, in verse order.
   */
  async notes(owner: User, id: string, osis: string): Promise<EditionNote[]> {
    const range = toOrdinalRange(passageOf(osis));
    const e = await this.editions.own(owner, id);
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
