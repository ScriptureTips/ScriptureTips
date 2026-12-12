import { describe, expect, it } from "vitest";
import type { SettingsForm } from "./buildEditor.ts";
import type { Step } from "./editorHistory.ts";
import { stepLabel } from "./stepLabel.ts";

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
const settings = (
  before: Partial<SettingsForm>,
  after: Partial<SettingsForm>,
): Step<SettingsForm> => ({
  kind: "settings",
  before: { form: form(before), customSize: false },
  after: { form: form(after), customSize: false },
  fields: "",
  at: 0,
});

describe("stepLabel: what Undo and Redo would change, for their tooltips", () => {
  it("names a sheet's position and paper, a saddle stitch's or another binding's", () => {
    // Choosing a position keeps the paper shown, which counts as changed with it.
    expect(
      stepLabel(
        settings({}, { place: "top-left", paper: "a4", sheetWidth: "210", sheetHeight: "297" }),
        t,
        "mm",
      ),
    ).toBe('history.place {"value":"places.top-left"}');
    expect(
      stepLabel(settings({}, { leafPaper: "a4", leafWidth: "210", leafHeight: "297" }), t, "mm"),
    ).toBe("history.paper");
  });

  it("names the setting and the value the step set, lengths in the account's unit", () => {
    expect(stepLabel(settings({ top: "16" }, { top: "15" }), t, "mm")).toBe(
      'history.top {"value":"15","unit":"mm"}',
    );
    expect(stepLabel(settings({ top: "16" }, { top: "25.4" }), t, "in")).toBe(
      'history.top {"value":"1","unit":"in"}',
    );
    expect(stepLabel(settings({ fontSize: "10" }, { fontSize: "10.5" }), t, "mm")).toBe(
      'history.fontSize {"value":"10.5"}',
    );
    expect(
      stepLabel(settings({ numbers: "top-outer" }, { numbers: "bottom-center" }), t, "mm"),
    ).toBe('history.numbers {"value":"positions.bottom-center"}');
  });

  it("names which part of the content changed", () => {
    expect(stepLabel(settings({ content: {} }, { content: { books: ["Ruth"] } }), t, "mm")).toBe(
      "history.contentBooks",
    );
  });

  it("names a page design's step from what it changed", () => {
    const owner = {};
    expect(
      stepLabel(
        { kind: "design", owner, change: { action: "move", type: "image", count: 1 } },
        t,
        "mm",
      ),
    ).toBe('history.designAction.move {"what":"history.designType.image"}');
    expect(stepLabel({ kind: "design", owner, change: null }, t, "mm")).toBe("history.design");
    expect(stepLabel(undefined, t, "mm")).toBeNull();
  });
});
