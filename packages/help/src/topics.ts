import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Help topics on disk: a folder with a table of contents (`topics.json`), one HTML fragment per
 * topic (`{id}.html`) and its screenshots (`images/`). The `scripture.tips` site's help and the
 * web app's guide share this format.
 */

/** A help topic. Its `id` is its address and what links to it name: never renamed. */
export interface Topic {
  readonly id: string;
  readonly title: string;
  /** One sentence, shown in the table of contents and search results. */
  readonly summary: string;
  /** Other words a reader might search for. */
  readonly keywords: readonly string[];
  /** What sort of topic it is, where the host sorts them (the guide's lesson, explainer…). */
  readonly kind?: string;
  /** The date the topic was last checked against what it describes (`2026-12-13`). */
  readonly checked?: string;
  /** The topic's HTML fragment, as written (`{id}.html`). */
  readonly body: string;
}

export interface Group {
  readonly title: string;
  readonly topics: readonly Topic[];
}

/** What a topics folder holds. */
export interface TopicFolder {
  readonly groups: readonly Group[];
  /** Every topic, in the order of the table of contents. */
  readonly topics: readonly Topic[];
  /** The screenshots, by file name. */
  readonly images: ReadonlyMap<string, Uint8Array>;
}

/** Ids, products and the like: lowercase words joined by dashes. */
export const ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A required, non-empty string, or an error naming where it's missing. */
export function text(value: unknown, where: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${where} is missing`);
  return value;
}

/** Reads and checks one topics folder. `where` names it in error messages. */
export async function loadTopicFolder(dir: string, where: string): Promise<TopicFolder> {
  const manifest: unknown = JSON.parse(await readFile(join(dir, "topics.json"), "utf8"));
  if (!isRecord(manifest) || !Array.isArray(manifest["groups"])) {
    throw new Error(`${where}/topics.json needs "groups"`);
  }
  const seen = new Set<string>();
  const groups: Group[] = [];
  for (const g of manifest["groups"] as unknown[]) {
    if (!isRecord(g) || !Array.isArray(g["topics"])) {
      throw new Error(`${where}/topics.json: a group needs "topics"`);
    }
    const topics: Topic[] = [];
    for (const t of g["topics"] as unknown[]) {
      if (!isRecord(t)) throw new Error(`${where}/topics.json: a topic must be an object`);
      const id = text(t["id"], `${where}/topics.json: a topic's id`);
      if (!ID.test(id))
        throw new Error(`${where}: "${id}" isn't a topic id (lowercase-and-dashes)`);
      if (seen.has(id)) throw new Error(`${where}: the topic "${id}" is listed twice`);
      seen.add(id);
      const keywords = t["keywords"] ?? [];
      if (!Array.isArray(keywords) || keywords.some((k) => typeof k !== "string")) {
        throw new Error(`${where}/${id}: keywords must be a list of words`);
      }
      let body: string;
      try {
        body = await readFile(join(dir, `${id}.html`), "utf8");
      } catch {
        throw new Error(`${where}/${id}.html is missing`);
      }
      topics.push({
        id,
        title: text(t["title"], `${where}/${id}: the title`),
        summary: text(t["summary"], `${where}/${id}: the summary`),
        keywords: keywords as string[],
        ...(typeof t["kind"] === "string" ? { kind: t["kind"] } : {}),
        ...(typeof t["checked"] === "string" ? { checked: t["checked"] } : {}),
        body,
      });
    }
    groups.push({ title: text(g["title"], `${where}: a group's title`), topics });
  }
  const written = (await readdir(dir)).filter((f) => f.endsWith(".html"));
  for (const file of written) {
    if (!seen.has(file.slice(0, -5))) throw new Error(`${where}/${file} isn't in topics.json`);
  }
  const images = new Map<string, Uint8Array>();
  for (const file of await readdir(join(dir, "images")).catch(() => [] as string[])) {
    if (file.endsWith(".png")) images.set(file, await readFile(join(dir, "images", file)));
  }
  return { groups, topics: groups.flatMap((g) => g.topics), images };
}
