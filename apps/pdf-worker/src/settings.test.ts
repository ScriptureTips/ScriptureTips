import { describe, expect, it } from "vitest";
import { typstArgs } from "./render.ts";
import { renderSettings } from "./settings.ts";

describe("the worker's settings (book-designer.md §9)", () => {
  it("uses the fonts in /fonts only, and Typst's own thread count, by default", () => {
    expect(renderSettings({})).toEqual({ fontPath: "/fonts" });
    expect(typstArgs(renderSettings({}))).toEqual([
      "compile",
      "--font-path",
      "/fonts",
      "--ignore-system-fonts",
    ]);
  });

  it("caps Typst's threads at TYPST_JOBS, as production does to its CPU limit", () => {
    const settings = renderSettings({ FONT_PATH: "/f", TYPST_JOBS: "2" });
    expect(typstArgs(settings)).toEqual([
      "compile",
      "--font-path",
      "/f",
      "--ignore-system-fonts",
      "--jobs",
      "2",
    ]);
  });

  it("stops a Typst run after TYPST_TIMEOUT_SECONDS", () => {
    expect(renderSettings({ TYPST_TIMEOUT_SECONDS: "1800" }).timeout).toBe(1_800_000);
  });

  it("refuses a setting that isn't a whole number above 0", () => {
    expect(() => renderSettings({ TYPST_JOBS: "0" })).toThrow("TYPST_JOBS");
    expect(() => renderSettings({ TYPST_TIMEOUT_SECONDS: "1.5" })).toThrow("TYPST_TIMEOUT");
    expect(renderSettings({ TYPST_JOBS: "" })).toEqual({ fontPath: "/fonts" });
  });
});
