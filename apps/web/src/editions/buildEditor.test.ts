import { describe, expect, it } from "vitest";
import type { Checkpoint, LayoutSettings } from "./api.ts";
import {
  BLEED_MM,
  bookOrder,
  checkpointFor,
  contentChoice,
  controlsOf,
  DEFAULT_VIEW,
  formIs,
  formOf,
  inUnit,
  keepSpread,
  keyOf,
  lastSpread,
  leftOut,
  paperFits,
  phaseOf,
  presetOf,
  readCalibration,
  readView,
  settingsOf,
  sheetOf,
  sizeText,
  sortedInto,
  spreadOf,
  tickOf,
  withLeftOut,
} from "./buildEditor.ts";

const SETTINGS: LayoutSettings = {
  format: {
    width: 152,
    height: 229,
    bleed: 0,
    margins: { top: 16, bottom: 18, inner: 19, outer: 13 },
    gutter: 6,
    fontSize: 9.5,
    leading: 11.5,
    caliper: 0.0399,
    binding: "perfect",
    color: false,
  },
  fonts: { body: "Gentium", hebrew: "Ezra SIL" },
};

const checkpoint = (over: Partial<Checkpoint> = {}): Checkpoint => ({
  id: "c1",
  settings: SETTINGS,
  createdAt: "2026-11-28T00:00:00Z",
  status: "none",
  pages: null,
  spine: null,
  renderer: null,
  innerMargin: null,
  error: null,
  downloaded: false,
  arrangement: { revision: 0, made: 0, status: "none", error: null },
  ready: true,
  print: { binding: "perfect", caliper: 0.0399 },
  needsBuild: false,
  ...over,
});

describe("book-designer.md §8, build editor: the settings form", () => {
  it("holds the settings as typed and gives them back", () => {
    const form = formOf(SETTINGS);
    expect(form).toMatchObject({ width: "152", top: "16", font: "Gentium", bleed: false });
    expect(settingsOf(form)).toEqual(SETTINGS);
  });

  it("gives no settings while a number isn't one", () => {
    expect(settingsOf({ ...formOf(SETTINGS), width: "" })).toBeNull();
    expect(settingsOf({ ...formOf(SETTINGS), leading: "11,5" })).toBeNull();
  });

  it("prints past the edge by the bleed's millimeters when ticked", () => {
    expect(settingsOf({ ...formOf(SETTINGS), bleed: true })?.format.bleed).toBe(BLEED_MM);
  });

  it("tells settings apart whatever order their keys are in", () => {
    const reordered = { fonts: SETTINGS.fonts, format: { ...SETTINGS.format } } as LayoutSettings;
    expect(keyOf(reordered)).toBe(keyOf(SETTINGS));
    expect(formIs(formOf(SETTINGS), SETTINGS)).toBe(true);
    expect(formIs({ ...formOf(SETTINGS), gutter: "7" }, SETTINGS)).toBe(false);
    expect(checkpointFor([checkpoint()], reordered)?.id).toBe("c1");
  });

  it("names the common size a width and height make, else custom", () => {
    const presets = [{ id: "a5", width: 148, height: 210 }];
    expect(presetOf({ width: "148", height: "210" }, presets)).toBe("a5");
    expect(presetOf({ width: "149", height: "210" }, presets)).toBe("custom");
  });
});

describe("book-designer.md §8, build editor: the Content tool's ticks", () => {
  it("keeps what's left out with the settings, in one order, and nothing when nothing is", () => {
    const form = { ...formOf(SETTINGS), content: { books: ["Ruth", "Jude"], notes: { kjv: [] } } };
    expect(settingsOf(form)?.content).toEqual({ books: ["Jude", "Ruth"] });
    expect(settingsOf({ ...formOf(SETTINGS), content: { notes: { kjv: [] } } })).toEqual(SETTINGS);
    expect(formIs(form, { ...SETTINGS, content: { books: ["Jude", "Ruth"] } })).toBe(true);
    expect(contentChoice({ annotations: { c: ["b", "a", "b"] } })).toEqual({
      annotations: { c: ["a", "b"] },
    });
  });

  it("ticks a heading's items all at once, and says whether all, some or none are ticked", () => {
    expect(leftOut(["Gen"], ["Ruth", "Jude"], true)).toEqual(["Gen", "Ruth", "Jude"]);
    expect(leftOut(["Gen", "Ruth"], ["Ruth", "Jude"], false)).toEqual(["Gen"]);
    expect(tickOf(["Ruth", "Jude"], undefined)).toBe("all");
    expect(tickOf(["Ruth", "Jude"], ["Ruth"])).toBe("some");
    expect(tickOf(["Ruth", "Jude"], ["Jude", "Ruth", "Gen"])).toBe("none");
  });

  it("sorts a section's books into its places in the order, kept only when it isn't the release's", () => {
    // Genesis and Ruth are one section, Jonah another, between them in the release.
    const books = ["Gen", "Jonah", "Ruth"];
    const sorted = sortedInto({ books: ["Jonah"] }, books, ["Gen", "Ruth"], ["Ruth", "Gen"]);
    expect(sorted).toEqual({ books: ["Jonah"], order: ["Ruth", "Jonah", "Gen"] });
    expect(bookOrder(sorted, books)).toEqual(["Ruth", "Jonah", "Gen"]);
    expect(sortedInto(sorted, books, ["Gen", "Ruth"], ["Gen", "Ruth"])).toEqual({
      books: ["Jonah"],
    });
    const form = { ...formOf(SETTINGS), content: { order: ["Ruth", "Gen", "Ruth"] } };
    expect(settingsOf(form)?.content).toEqual({ order: ["Ruth", "Gen"] });
  });

  it("leaves an import out of settings made before it, as the API does their checkpoints", () => {
    const before = { ...SETTINGS, content: { books: ["Ruth"] } };
    expect(withLeftOut(before, { notes: { net: ["Gen"] } }).content).toEqual({
      books: ["Ruth"],
      notes: { net: ["Gen"] },
    });
    expect(withLeftOut(SETTINGS, {})).toEqual(SETTINGS);
    // Added to what they left out already, and keeping the notes left out one by one.
    const some = {
      ...SETTINGS,
      content: { notes: { leb: ["Exod"] }, entries: { Gen: ["1:1:0"] } },
    };
    expect(withLeftOut(some, { notes: { leb: ["Gen"] } }).content).toEqual({
      notes: { leb: ["Exod", "Gen"] },
      entries: { Gen: ["1:1:0"] },
    });
  });
});

describe("book-designer.md §4, build editor: a saddle-stitched book's sheet paper", () => {
  const papers = [
    { id: "a4", width: 210, height: 297 },
    { id: "a3", width: 297, height: 420 },
  ];
  const a5 = { ...formOf(SETTINGS), width: "148", height: "210", binding: "saddle" as const };

  it("shows the smallest paper two pages fit on, with its size, until one is chosen", () => {
    expect(sheetOf(a5, papers)).toEqual({ paper: "a4", sheetWidth: "210", sheetHeight: "297" });
    // Untouched, the settings leave the booklet out, and the build takes the defaults.
    expect(settingsOf(a5)?.format.booklet).toBeUndefined();
  });

  it("sends a custom paper's size as typed, and a named one's own", () => {
    const custom = { ...a5, paper: "custom", sheetWidth: "320", sheetHeight: "240" };
    expect(settingsOf(custom)?.format.booklet).toEqual({
      sheets: 8,
      paper: "custom",
      width: 320,
      height: 240,
    });
    // A size that isn't a number yet can't be sent.
    expect(settingsOf({ ...custom, sheetWidth: "" })).toBeNull();
  });

  it("gives a size in the account's preferred unit, rounded for reading", () => {
    expect([inUnit(210, "mm"), inUnit(297, "mm"), inUnit(215.9, "mm")]).toEqual([210, 297, 215.9]);
    expect([inUnit(210, "in"), inUnit(297, "in"), inUnit(304, "in")]).toEqual([8.27, 11.69, 11.97]);
  });

  it("tells whether two pages fit, either way round", () => {
    expect(paperFits({ width: 210, height: 297 }, 148, 210)).toBe(true);
    expect(paperFits({ width: 297, height: 210 }, 148, 210)).toBe(true);
    expect(paperFits({ width: 210, height: 297 }, 152, 229)).toBe(false);
  });
});

describe("book-designer.md §8, build editor: the preview's facing pages", () => {
  it("puts a first page on the right beside a blank one", () => {
    expect(spreadOf(0, "right", 5)).toEqual({ left: null, right: 1 });
    expect(spreadOf(1, "right", 5)).toEqual({ left: 2, right: 3 });
    expect(spreadOf(2, "right", 4)).toEqual({ left: 4, right: null });
  });

  it("puts a first page on the left beside the second", () => {
    expect(spreadOf(0, "left", 5)).toEqual({ left: 1, right: 2 });
    expect(spreadOf(2, "left", 5)).toEqual({ left: 5, right: null });
  });

  it("turns two pages at a time, never past the book's last", () => {
    expect(lastSpread("right", 5)).toBe(2);
    expect(lastSpread("left", 5)).toBe(2);
    expect(lastSpread("left", 4)).toBe(1);
    expect(lastSpread("right", 0)).toBe(0);
    expect(keepSpread(3, "right", 4)).toBe(2);
    expect(keepSpread(1, "left", 9)).toBe(1);
  });
});

describe("book-designer.md §8, build editor: its states", () => {
  const form = formOf(SETTINGS);
  const shown = { settings: SETTINGS, book: "Gen", boost: false, first: "right" as const };

  it("is current when the preview shows the form's settings, stale once they change", () => {
    expect(phaseOf({ form, shown, preview: "done", building: false })).toBe("current");
    expect(phaseOf({ form: { ...form, top: "20" }, shown, preview: "done", building: false })).toBe(
      "stale",
    );
    expect(phaseOf({ form, shown: null, preview: null, building: false })).toBe("stale");
  });

  it("is generating, failed or building as the jobs say", () => {
    expect(phaseOf({ form, shown, preview: "waiting", building: false })).toBe("generating");
    expect(phaseOf({ form, shown, preview: "failed", building: false })).toBe("previewFailed");
    expect(phaseOf({ form, shown, preview: "waiting", building: true })).toBe("building");
  });

  const controls = (over: Partial<Parameters<typeof controlsOf>[0]> = {}) =>
    controlsOf({
      phase: "current",
      checkpoint: checkpoint(),
      boost: false,
      spread: 0,
      first: "right",
      images: 6,
      ...over,
    });

  it("locks the settings while a preview or build is made, and covers it while building", () => {
    expect(controls({ phase: "generating" })).toMatchObject({ locked: true, covered: false });
    expect(controls({ phase: "building" })).toMatchObject({ locked: true, covered: true });
    expect(controls()).toMatchObject({ locked: false, covered: false });
  });

  it("builds, and switches quick mode, only settings that have been previewed", () => {
    expect(controls({ phase: "stale" })).toMatchObject({ buildOff: true, boostOff: true });
    expect(controls({ phase: "previewFailed" })).toMatchObject({ buildOff: true });
    expect(controls()).toMatchObject({ buildOff: false, boostOff: false, hasPdf: false });
  });

  it("publishes once the checkpoint's PDF is built and downloaded", () => {
    expect(controls({ checkpoint: checkpoint({ status: "done" }) }).publishOff).toBe(true);
    const ready = controls({ checkpoint: checkpoint({ status: "done", downloaded: true }) });
    expect([ready.hasPdf, ready.publishOff]).toEqual([true, false]);
    expect(controls({ checkpoint: checkpoint({ status: "failed" }) }).buildFailed).toBe(true);
  });

  it("holds the PDFs back while they're made again with a new arrangement (book-designer.md §6.6)", () => {
    const arranging = checkpoint({ status: "done", downloaded: true, ready: false });
    expect(controls({ checkpoint: arranging })).toMatchObject({ hasPdf: false, publishOff: true });
  });

  it("turns pages only out of quick mode, within the book", () => {
    expect(controls()).toMatchObject({ prevOff: true, nextOff: false });
    expect(controls({ spread: 3 })).toMatchObject({ prevOff: false, nextOff: true });
    expect(controls({ boost: true, spread: 1 })).toMatchObject({ prevOff: true, nextOff: true });
  });
});

describe("book-designer.md §8, build editor: the preview's view, remembered on this device", () => {
  it("takes the defaults with nothing stored, or what can't be read", () => {
    expect(readView(null)).toEqual(DEFAULT_VIEW);
    expect(readView("{not json")).toEqual(DEFAULT_VIEW);
    expect(readView("[1,2]")).toEqual(DEFAULT_VIEW);
  });

  it("keeps what's stored, and replaces only the wrong parts", () => {
    const stored = {
      zoom: "actual",
      first: "left",
      guides: { on: true, unit: "pt", chosen: true },
      ruler: { on: true, unit: "in", chosen: true, x: 0.2, y: 0.9, angle: 45, length: 120 },
    };
    expect(readView(JSON.stringify(stored))).toEqual(stored);
    expect(readView(JSON.stringify(stored), "in")).toEqual(stored);
    const wrong = readView(
      JSON.stringify({
        zoom: "huge",
        first: "middle",
        guides: { on: "yes", unit: "cm" },
        ruler: { on: true, x: 7, y: -1, angle: 400, length: "long" },
      }),
    );
    expect(wrong).toEqual({
      zoom: "spread",
      first: "right",
      guides: { on: false, unit: "mm", chosen: false },
      ruler: { on: true, unit: "mm", chosen: false, x: 1, y: 0, angle: 359, length: null },
    });
  });

  it("takes the account's preferred unit for the guides and ruler until one is picked here", () => {
    expect(readView(null, "in")).toMatchObject({
      guides: { unit: "in", chosen: false },
      ruler: { unit: "in", chosen: false },
    });
    // Stored but not picked: the preference still decides.
    const notPicked = {
      guides: { on: true, unit: "mm", chosen: false },
      ruler: { on: true, unit: "mm", chosen: false },
    };
    expect(readView(JSON.stringify(notPicked), "in")).toMatchObject({
      guides: { on: true, unit: "in", chosen: false },
      ruler: { on: true, unit: "in", chosen: false },
    });
    // Picked here: kept, whatever the preference.
    const picked = {
      guides: { unit: "mm", chosen: true },
      ruler: { unit: "pt", chosen: true },
    };
    expect(readView(JSON.stringify(picked), "in")).toMatchObject({
      guides: { unit: "mm", chosen: true },
      ruler: { unit: "pt", chosen: true },
    });
    // Stored before it was told: millimeters were the default, any other unit a choice.
    const before = { guides: { unit: "mm" }, ruler: { unit: "in" } };
    expect(readView(JSON.stringify(before), "in")).toMatchObject({
      guides: { unit: "in", chosen: false },
      ruler: { unit: "in", chosen: true },
    });
  });
});

describe("book-designer.md §8, build editor: the screen's calibration, remembered on this device", () => {
  it("is 1 with nothing stored, or what can't be used", () => {
    for (const raw of [null, "", "  ", "big", "0", "2", "-1"]) expect(readCalibration(raw)).toBe(1);
  });

  it("keeps a stored scale within its range", () => {
    expect(readCalibration("1.04")).toBe(1.04);
    expect(readCalibration("0.5")).toBe(0.5);
    expect(readCalibration("1.5")).toBe(1.5);
  });
});

describe("book-designer.md §8, build editor: Export PDF's file sizes", () => {
  it("are in kilobytes under a megabyte, and megabytes above", () => {
    expect(sizeText(12)).toBe("1 KB");
    expect(sizeText(840_400)).toBe("840 KB");
    expect(sizeText(12_340_000)).toBe("12.3 MB");
    expect(sizeText(245_600_000)).toBe("246 MB");
  });
});

describe("book-designer.md §6.6, build editor: where the page number and running head go", () => {
  it("leaves them out at their defaults, and keeps them otherwise", () => {
    expect(formOf(SETTINGS).numbers).toBe("top-outer");
    expect(formOf(SETTINGS).head).toBe("top-center");
    expect(settingsOf(formOf(SETTINGS))?.format).not.toHaveProperty("numbers");
    const moved = settingsOf({ ...formOf(SETTINGS), numbers: "top-center", head: "top-outer" });
    expect(moved?.format.numbers).toBe("top-center");
    expect(moved?.format.head).toBe("top-outer");
    expect(formOf(moved as LayoutSettings).numbers).toBe("top-center");
  });
});
