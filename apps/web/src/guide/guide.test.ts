import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appLinks, GUIDE_LOCALE, loadGuide, neighbors } from "./guide.ts";

const dir = join(process.cwd(), "guide", GUIDE_LOCALE);

describe("the user guide", () => {
  it("loads as it is in the repository, every topic rendered and in the search index", async () => {
    const g = await loadGuide(dir);
    expect(g.topics.length).toBeGreaterThan(0);
    for (const topic of g.topics) {
      expect(g.rendered.get(topic.id)?.html).not.toContain('href="topic:');
      expect(g.rendered.get(topic.id)?.html).not.toContain('href="app:');
    }
    expect(g.index.topics.map((t) => t.id)).toEqual(g.topics.map((t) => t.id));
  });

  it("links into the app at the app's own addresses", () => {
    expect(appLinks('<a href="app:/compilations">x</a>', "t")).toBe(
      '<a href="/compilations">x</a>',
    );
    expect(() => appLinks('<a href="app:compilations">x</a>', "t")).toThrow("starts with /");
    expect(() => appLinks('<a href="app://evil.example">x</a>', "t")).toThrow("starts with /");
  });

  it("walks the path with Previous and Next", async () => {
    const g = await loadGuide(dir);
    const [first, second] = g.topics;
    expect(neighbors(g, first?.id ?? "")).toEqual({ previous: null, next: second });
  });
});
