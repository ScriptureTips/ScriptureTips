import { join } from "node:path";
import {
  escapeHtml,
  type Group,
  loadTopicFolder,
  pngSize,
  type Rendered,
  renderFragment,
  type SearchIndex,
  SHOT_SCALE,
  type Topic,
} from "@scripturetips/help";

/**
 * The user guide's content: topics kept in `apps/web/guide/en-NZ/` in the help pipeline's format
 * (`packages/help`: `topics.json`, one HTML fragment per topic, `images/`), in the order of the
 * guided path. Read from disk, once in production.
 */

export const GUIDE_LOCALE = "en-NZ";

/** What a topic is for (docs/user-guide-plan.md §3). */
export const KINDS = ["lesson", "explainer", "reference", "how-to", "glossary"] as const;
export type Kind = (typeof KINDS)[number];

export interface GuideTopic extends Topic {
  readonly kind: Kind;
  readonly checked: string;
}

export interface Guide {
  readonly groups: readonly { readonly title: string; readonly topics: readonly GuideTopic[] }[];
  /** Every topic, in the guided path's order. */
  readonly topics: readonly GuideTopic[];
  readonly images: ReadonlyMap<string, Uint8Array>;
  /** Each topic as the reader sees it, by id. */
  readonly rendered: ReadonlyMap<string, Rendered>;
  readonly index: SearchIndex;
}

const isKind = (k: string | undefined): k is Kind => (KINDS as readonly string[]).includes(k ?? "");

/** `app:/compilations` is a link into the app, at its own address. */
export function appLinks(html: string, where: string): string {
  return html.replace(/href="app:([^"]*)"/g, (_, path: string) => {
    if (!/^\/[^/]/.test(path) && path !== "/") {
      throw new Error(`${where}: an app: link needs an address that starts with /, not "${path}"`);
    }
    return `href="${escapeHtml(path)}"`;
  });
}

/** Reads and checks the guide in `dir`. Anything missing or misnamed is an error. */
export async function loadGuide(dir: string): Promise<Guide> {
  const folder = await loadTopicFolder(dir, "guide");
  const groups: readonly Group[] = folder.groups;
  const ids = new Set(folder.topics.map((t) => t.id));
  const checked = (t: Topic): GuideTopic => {
    if (!isKind(t.kind))
      throw new Error(`guide/${t.id}: its kind must be one of ${KINDS.join(", ")}`);
    if (!t.checked || !/^\d{4}-\d{2}-\d{2}$/.test(t.checked)) {
      throw new Error(`guide/${t.id}: "checked" must be the date it was last checked (2026-12-13)`);
    }
    return { ...t, kind: t.kind, checked: t.checked };
  };
  const typed = groups.map((g) => ({ title: g.title, topics: g.topics.map(checked) }));
  const topics = typed.flatMap((g) => g.topics);

  const rendered = new Map<string, Rendered>();
  for (const topic of topics) {
    const where = `guide/${topic.id}.html`;
    const r = renderFragment(topic.body, {
      where,
      values: {},
      topicUrl: (id) => (ids.has(id) ? `/guide/${id}` : null),
      image: (name) => {
        const bytes = folder.images.get(name);
        if (!bytes) return null;
        const { width, height } = pngSize(bytes);
        return {
          url: `/guide/images/${name}`,
          width: width / SHOT_SCALE,
          height: height / SHOT_SCALE,
        };
      },
    });
    rendered.set(topic.id, { ...r, html: appLinks(r.html, where) });
  }

  const index: SearchIndex = {
    product: "guide",
    name: "Guide",
    version: "",
    topics: topics.map((t) => {
      const r = rendered.get(t.id) as Rendered;
      return {
        id: t.id,
        title: t.title,
        summary: t.summary,
        keywords: t.keywords,
        headings: r.headings,
        text: r.text,
      };
    }),
  };
  return { groups: typed, topics, images: folder.images, rendered, index };
}

let cached: Promise<Guide> | null = null;

/** The guide on disk, read once in production and on every request in development. */
export function guide(): Promise<Guide> {
  const load = () => loadGuide(join(process.cwd(), "guide", GUIDE_LOCALE));
  if (process.env["NODE_ENV"] !== "production") return load();
  cached ??= load();
  return cached;
}

/** The topics before and after one in the guided path. */
export function neighbors(
  g: Guide,
  id: string,
): { previous: GuideTopic | null; next: GuideTopic | null } {
  const at = g.topics.findIndex((t) => t.id === id);
  return { previous: g.topics[at - 1] ?? null, next: g.topics[at + 1] ?? null };
}
