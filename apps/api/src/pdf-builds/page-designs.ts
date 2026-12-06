/**
 * A release's page designs (docs/designer.md §9), Nest-free: placed on its checkpoints' picture
 * pages by version (packages/book `LeafInsert.pages`), each version's text sized for the page
 * width it was made on. The checkpoints service guards and orchestrates; this reads and writes
 * the tables.
 */
import { type Arrangement, type PageDesign, scaleText } from "@scripturetips/book";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  inArray,
  notInArray,
  pageDesign,
  pageDesignVersion,
  releaseCheckpoint,
} from "@scripturetips/db";
import { isDesign } from "@scripturetips/designer";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** The database, or a transaction on it. */
export type Db = Database | Tx;

/** A picture page a version is placed on: a checkpoint's insert and its page (from 0). */
export interface Placement {
  readonly checkpoint: string;
  readonly insert: string;
  readonly page: number;
  readonly version: string;
  /** When its checkpoint was made, to tell checkpoints apart; absent where it isn't needed. */
  readonly created?: string;
}

/** The version a stored arrangement places on each picture page. */
export function placementsOf(
  checkpoint: string,
  arrangement: unknown,
  created?: string,
): Placement[] {
  const a = arrangement as Arrangement | null;
  return (a?.inserts ?? []).flatMap((i) =>
    Object.entries(i.pages ?? {}).map(([page, version]) => ({
      checkpoint,
      insert: i.id,
      page: Number(page),
      version,
      ...(created ? { created } : {}),
    })),
  );
}

/** Every picture page of a release's checkpoints with a version placed on it. */
export async function releasePlacements(db: Db, releaseId: string): Promise<Placement[]> {
  const rows = await db
    .select({
      id: releaseCheckpoint.id,
      arrangement: releaseCheckpoint.arrangement,
      created: releaseCheckpoint.createdAt,
    })
    .from(releaseCheckpoint)
    .where(eq(releaseCheckpoint.releaseId, releaseId))
    .orderBy(asc(releaseCheckpoint.createdAt));
  return rows.flatMap((r) => placementsOf(r.id, r.arrangement, r.created.toISOString()));
}

/** An arrangement with the pages placing these versions left blank, or null if none did. */
export function withoutVersions(arrangement: unknown, versions: ReadonlySet<string>) {
  const a = arrangement as Arrangement | null;
  if (!a) return null;
  let changed = false;
  const inserts = a.inserts.map((i) => {
    if (!i.pages) return i;
    const kept = Object.entries(i.pages).filter(([, v]) => !versions.has(v));
    if (kept.length === Object.keys(i.pages).length) return i;
    changed = true;
    const { pages: _, ...rest } = i;
    return kept.length > 0 ? { ...rest, pages: Object.fromEntries(kept) } : rest;
  });
  return changed ? { ...a, inserts } : null;
}

/** An arrangement with every page placing one of `from` placing `to` instead, or null if none did. */
export function withVersionFor(arrangement: unknown, from: ReadonlySet<string>, to: string) {
  const a = arrangement as Arrangement | null;
  if (!a) return null;
  let changed = false;
  const inserts = a.inserts.map((i) => {
    if (!i.pages) return i;
    const pages = Object.fromEntries(
      Object.entries(i.pages).map(([page, v]) => {
        if (!from.has(v) || v === to) return [page, v];
        changed = true;
        return [page, to];
      }),
    );
    return { ...i, pages };
  });
  return changed ? { ...a, inserts } : null;
}

/** A version as the API gives it: its design, content sized for a page `width` mm wide. */
export interface VersionView {
  readonly id: string;
  readonly design: string;
  readonly content: PageDesign;
  readonly updatedAt: string;
  /** It's its design's latest version (the one changed last). */
  readonly latest: boolean;
  /** Its design spans two facing pages (designer.md §5.1). */
  readonly spread: boolean;
}

/** A design's content for a page `to` mm wide, from one `from` mm wide: text sizes follow. */
export const sizedFor = (content: PageDesign, from: number, to: number): PageDesign =>
  isDesign(content) && Math.abs(from - to) > 0.01 ? scaleText(content, from, to) : content;

/** The latest version of each design, by design ID. */
async function latestOf(db: Db, designIds: readonly string[]) {
  if (designIds.length === 0) return new Map<string, string>();
  const rows = await db
    .selectDistinctOn([pageDesignVersion.designId], {
      design: pageDesignVersion.designId,
      id: pageDesignVersion.id,
    })
    .from(pageDesignVersion)
    .where(inArray(pageDesignVersion.designId, [...designIds]))
    .orderBy(
      pageDesignVersion.designId,
      desc(pageDesignVersion.updatedAt),
      desc(pageDesignVersion.id),
    );
  return new Map(rows.map((r) => [r.design, r.id]));
}

/**
 * The versions with these IDs that belong to the release's designs, sized for a page `width` mm
 * wide. One that isn't the release's is left out.
 */
export async function versionsOf(
  db: Db,
  releaseId: string,
  ids: readonly string[],
  width: number,
): Promise<Record<string, VersionView>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return {};
  const rows = await db
    .select({ version: pageDesignVersion, spread: pageDesign.spread })
    .from(pageDesignVersion)
    .innerJoin(pageDesign, eq(pageDesign.id, pageDesignVersion.designId))
    .where(and(eq(pageDesign.releaseId, releaseId), inArray(pageDesignVersion.id, wanted)));
  const latest = await latestOf(
    db,
    rows.map((r) => r.version.designId),
  );
  return Object.fromEntries(
    rows.map(({ version: v, spread }) => [
      v.id,
      {
        id: v.id,
        design: v.designId,
        content: sizedFor(v.content as PageDesign, v.width, width),
        updatedAt: v.updatedAt.toISOString(),
        latest: latest.get(v.designId) === v.id,
        spread,
      },
    ]),
  );
}

/** A release's page design as the API lists it: its latest version and where it's placed. */
export interface PageDesignView {
  readonly id: string;
  readonly spread: boolean;
  readonly createdAt: string;
  readonly latest: {
    readonly id: string;
    readonly content: PageDesign;
    readonly width: number;
    readonly updatedAt: string;
  };
  /** The pages placing any of its versions. */
  readonly placements: readonly Placement[];
}

/** The release's page designs, oldest first. */
export async function releaseDesigns(db: Db, releaseId: string): Promise<PageDesignView[]> {
  const designs = await db
    .select()
    .from(pageDesign)
    .where(eq(pageDesign.releaseId, releaseId))
    .orderBy(asc(pageDesign.createdAt), asc(pageDesign.id));
  if (designs.length === 0) return [];
  const latest = await latestOf(
    db,
    designs.map((d) => d.id),
  );
  const versions = await db
    .select()
    .from(pageDesignVersion)
    .where(
      inArray(
        pageDesignVersion.designId,
        designs.map((d) => d.id),
      ),
    );
  const designOf = new Map(versions.map((v) => [v.id, v.designId]));
  const placements = await releasePlacements(db, releaseId);
  return designs.flatMap((d) => {
    const v = versions.find((x) => x.id === latest.get(d.id));
    if (!v) return [];
    return [
      {
        id: d.id,
        spread: d.spread,
        createdAt: d.createdAt.toISOString(),
        latest: {
          id: v.id,
          content: v.content as PageDesign,
          width: v.width,
          updatedAt: v.updatedAt.toISOString(),
        },
        placements: placements.filter((p) => designOf.get(p.version) === d.id),
      },
    ];
  });
}

/** The versions among these that are of spread designs. */
export const spreadsOf = (versions: Readonly<Record<string, VersionView>>): Set<string> =>
  new Set(
    Object.values(versions)
      .filter((v) => v.spread)
      .map((v) => v.id),
  );

/** A new design in the release with one version: its version's ID. */
export async function newDesign(
  db: Db,
  releaseId: string,
  content: PageDesign,
  width: number,
  spread = false,
): Promise<{ design: string; version: string }> {
  const [d] = await db.insert(pageDesign).values({ releaseId, spread }).returning();
  if (!d) throw new Error("no page design");
  const [v] = await db
    .insert(pageDesignVersion)
    .values({ designId: d.id, content, width })
    .returning({ id: pageDesignVersion.id });
  if (!v) throw new Error("no page design version");
  return { design: d.id, version: v.id };
}

/**
 * Deletes the release's versions no page places that aren't their design's latest (designer.md
 * §9): a design no page places keeps its latest, to be placed again.
 */
export async function cleanUp(db: Db, releaseId: string): Promise<void> {
  const designs = await db
    .select({ id: pageDesign.id })
    .from(pageDesign)
    .where(eq(pageDesign.releaseId, releaseId));
  if (designs.length === 0) return;
  const ids = designs.map((d) => d.id);
  const keep = new Set([
    ...(await latestOf(db, ids)).values(),
    ...(await releasePlacements(db, releaseId)).map((p) => p.version),
  ]);
  await db
    .delete(pageDesignVersion)
    .where(
      and(
        inArray(pageDesignVersion.designId, ids),
        keep.size > 0 ? notInArray(pageDesignVersion.id, [...keep]) : undefined,
      ),
    );
}

/**
 * Copies each of a release's designs, as its latest version, into another release (*Make a copy*,
 * copying in): independent from then on. Returns the new designs' IDs by the old ones'.
 */
export async function copyDesigns(
  db: Db,
  from: { readonly releaseId: string; readonly designs?: readonly string[] },
  toRelease: string,
): Promise<Map<string, string>> {
  const all = await releaseDesigns(db, from.releaseId);
  const chosen = from.designs ? all.filter((d) => from.designs?.includes(d.id)) : all;
  const made = new Map<string, string>();
  for (const d of chosen) {
    const { design } = await newDesign(db, toRelease, d.latest.content, d.latest.width, d.spread);
    made.set(d.id, design);
  }
  return made;
}
