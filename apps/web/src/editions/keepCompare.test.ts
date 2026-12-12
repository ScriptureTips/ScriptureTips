import { describe, expect, it } from "vitest";
import type { Arrangement } from "./arrangement.ts";
import type { SettingsForm } from "./buildEditor.ts";
import { arrangementLines, settingsLines } from "./keepCompare.ts";

// The message key and values, so the test reads what would be said without the catalogue.
const t = (key: string, values?: Record<string, string | number>) =>
  values ? `${key} ${JSON.stringify(values)}` : key;
const form = (change: Partial<SettingsForm> = {}): SettingsForm => ({
  width: "152",
  height: "229",
  top: "16",
  bottom: "18",
  inner: "19",
  outer: "13",
  gutter: "6",
  font: "Gentium Plus",
  fontSize: "10",
  leading: "12",
  binding: "perfect",
  sheets: "",
  paper: "",
  sheetWidth: "",
  sheetHeight: "",
  leafPaper: "",
  leafWidth: "",
  leafHeight: "",
  place: "center",
  offsetX: "0",
  offsetY: "0",
  caliper: "0.1",
  color: false,
  bleed: false,
  numbers: "top-outer",
  head: "top-center",
  hebrew: "",
  content: {},
  ...change,
});

describe("what each device has, in words (book-designer.md §8, Two devices)", () => {
  it("names each setting that differs, a line a side", () => {
    const lines = settingsLines(
      form({ top: "15" }),
      form({ top: "20", fontSize: "11" }),
      ["top", "fontSize"],
      t,
      "mm",
    );
    expect(lines.mine).toEqual([
      'history.top {"value":"15","unit":"mm"}',
      'history.fontSize {"value":"10"}',
    ]);
    expect(lines.theirs).toEqual([
      'history.top {"value":"20","unit":"mm"}',
      'history.fontSize {"value":"11"}',
    ]);
  });

  it("leaves out what is the same, and says the page size once", () => {
    const lines = settingsLines(
      form(),
      form({ width: "100", height: "150" }),
      ["width", "height", "top"],
      t,
      "mm",
    );
    expect(lines.mine).toHaveLength(1);
    expect(lines.theirs).toHaveLength(1);
  });

  it("counts picture runs, leaves and designed pages", () => {
    const a = {
      fixed: {},
      inserts: [
        { id: "a", after: 0, leaves: 2, designs: { "0": {}, "1": {} } },
        { id: "b", after: 8, leaves: 3 },
      ],
    } as unknown as Arrangement;
    expect(arrangementLines(a, t)).toEqual([
      'syncRuns {"runs":2,"leaves":5}',
      'syncDesigned {"count":2}',
    ]);
  });
});
