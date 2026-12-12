import { describe, expect, it } from "vitest";
import { nextTabTitle, tabTitleOf } from "./tabTitle.ts";

describe("the tab's title while the pages are generated (the owner, 2026-12-10)", () => {
  const at = (generating: boolean, hidden: boolean, failed = false) => ({
    generating,
    hidden,
    failed,
  });

  it("says the pages are generating while a build or remake runs, seen or not", () => {
    expect(nextTabTitle("none", at(true, false))).toBe("generating");
    expect(nextTabTitle("ready", at(true, true))).toBe("generating");
  });

  it("says how it ended when it ends with the tab hidden, until the tab is seen", () => {
    expect(nextTabTitle("generating", at(false, true))).toBe("ready");
    expect(nextTabTitle("generating", at(false, true, true))).toBe("failed");
    expect(nextTabTitle("ready", at(false, true))).toBe("ready");
    expect(nextTabTitle("failed", at(false, true, true))).toBe("failed");
    expect(nextTabTitle("ready", at(false, false))).toBe("none");
  });

  it("is the page's own when it ends in view, or nothing was generated", () => {
    expect(nextTabTitle("generating", at(false, false))).toBe("none");
    expect(nextTabTitle("none", at(false, true))).toBe("none");
  });

  it("puts the words before the page's title", () => {
    const words = { generating: "Generating pages…", ready: "Pages ready", failed: "Failed" };
    expect(tabTitleOf("Psalms", "none", words)).toBe("Psalms");
    expect(tabTitleOf("Psalms", "generating", words)).toBe("Generating pages… · Psalms");
    expect(tabTitleOf("Psalms", "ready", words)).toBe("Pages ready · Psalms");
  });
});
