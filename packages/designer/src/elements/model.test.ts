import { describe, expect, it, vi } from "vitest";
import type { Design } from "../format.ts";
import { assetImage, assetInfo, onHost, removeHost, setHost, stringsOf } from "./host.ts";
import {
  arrowStep,
  boxField,
  hexToHsv,
  historyKey,
  hsvToHex,
  layerNames,
  rotateKey,
  textCqw,
  typedColor,
} from "./model.ts";
import { DEFAULT_STRINGS } from "./strings.ts";

const mm = { width: 150, height: 200, unit: "mm" } as const;
const keys = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };

describe("designer §5: the canvas and units", () => {
  it("sizes text against the canvas's width: points in mm, pixels in px", () => {
    // 12 pt is 4.233 mm, 2.822% of a 150 mm page.
    expect(textCqw(12, mm)).toBeCloseTo(2.822, 3);
    expect(textCqw(16, { width: 800, height: 600, unit: "px" })).toBe(2);
  });

  it("moves a layer 1 unit by arrow key, 10 with Shift", () => {
    expect(arrowStep("ArrowLeft", false)).toEqual([-1, 0]);
    expect(arrowStep("ArrowDown", true)).toEqual([0, 10]);
    expect(arrowStep("a", false)).toBeNull();
  });

  it("shows place and size in the host's unit", () => {
    const x = boxField(mm, "mm", "x");
    expect(x.shown(0.5)).toBe(75);
    expect(x.fraction(75)).toBe(0.5);
    const inches = boxField(mm, "in", "h");
    expect(inches.shown(0.254)).toBe(2);
  });
});

describe("designer §7: the R key turns the chosen layer", () => {
  const key = (
    k: string,
    mods: { shift?: boolean; ctrl?: boolean; alt?: boolean; meta?: boolean } = {},
  ) =>
    rotateKey({
      key: k,
      code: "KeyR",
      shiftKey: mods.shift ?? false,
      ctrlKey: mods.ctrl ?? false,
      altKey: mods.alt ?? false,
      metaKey: mods.meta ?? false,
    });

  it("turns 5° clockwise, back with Shift, and 1° with Ctrl", () => {
    expect(key("r")).toBe(5);
    expect(key("R", { shift: true })).toBe(-5);
    expect(key("r", { ctrl: true })).toBe(1);
    expect(key("R", { ctrl: true, shift: true })).toBe(-1);
  });

  it("leaves other keys, and Alt or ⌘ with R, alone", () => {
    expect(
      rotateKey({
        key: "t",
        code: "KeyT",
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
      }),
    ).toBeNull();
    expect(key("r", { alt: true })).toBeNull();
    expect(key("r", { meta: true })).toBeNull();
  });
});

describe("designer §4: undo and redo keys", () => {
  it("takes Ctrl+Z to undo, Ctrl+Shift+Z or Ctrl+Y to redo", () => {
    expect(historyKey({ ...keys, key: "z", ctrlKey: true })).toBe("undo");
    expect(historyKey({ ...keys, key: "Z", metaKey: true, shiftKey: true })).toBe("redo");
    expect(historyKey({ ...keys, key: "y", ctrlKey: true })).toBe("redo");
    expect(historyKey({ ...keys, key: "z" })).toBeNull();
  });
});

describe("designer §6: names and the host", () => {
  const design: Design = {
    version: 1,
    layers: [
      {
        type: "image",
        id: "a",
        box: { x: 0, y: 0, w: 1, h: 1 },
        asset: "doc",
        assetPage: 1,
        fit: "fill",
        zoom: 1,
        focus: { x: 0.5, y: 0.5 },
      },
      {
        type: "text",
        id: "b",
        box: { x: 0, y: 0, w: 1, h: 0.1 },
        text: "  In the\nbeginning ",
        size: 12,
        align: "left",
        bold: false,
        italic: false,
        color: "#000000",
      },
      {
        type: "image",
        id: "c",
        box: { x: 0, y: 0, w: 1, h: 1 },
        asset: null,
        assetPage: 1,
        fit: "fit",
        zoom: 1,
        focus: { x: 0.5, y: 0.5 },
      },
      {
        type: "border",
        id: "d",
        box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
        style: "corners",
        color: "#000000",
        weight: 1,
        background: null,
        opacity: 1,
      },
    ],
  };

  it("names each layer by its type, number and words", () => {
    const names = layerNames(design, DEFAULT_STRINGS, (a) =>
      a === "doc" ? "Jerusalem" : undefined,
    );
    expect(names).toEqual({
      a: "Picture 1: Jerusalem",
      b: "Text 1: In the beginning",
      c: "Picture 2",
      d: "Border 1: Classic corners",
    });
  });

  it("asks the host for a picture once, again while it's being made, and says when it's ready", async () => {
    vi.useFakeTimers();
    const resolveAsset = vi
      .fn()
      .mockResolvedValueOnce("waiting")
      .mockResolvedValue({ url: "/p.png", width: 10, height: 20 });
    setHost("t", { resolveAsset, strings: { undo: "Back" } });
    expect(stringsOf("t").undo).toBe("Back");
    const heard = vi.fn();
    onHost("t", heard);
    expect(assetImage("t", "doc", 1)).toBe("loading");
    expect(assetImage("t", "doc", 1)).toBe("loading");
    await vi.advanceTimersByTimeAsync(0);
    expect(assetImage("t", "doc", 1)).toBe("waiting");
    await vi.advanceTimersByTimeAsync(3000);
    expect(assetImage("t", "doc", 1)).toEqual({ url: "/p.png", width: 10, height: 20 });
    expect(resolveAsset).toHaveBeenCalledTimes(2);
    expect(heard).toHaveBeenCalledTimes(2);
    removeHost("t");
    vi.useRealTimers();
  });

  it("says a picture is missing when the host can't fetch it, and what it doesn't describe", async () => {
    setHost("u", { resolveAsset: () => Promise.reject(new Error("no")) });
    assetImage("u", "x", 1);
    await Promise.resolve();
    await Promise.resolve();
    expect(assetImage("u", "x", 1)).toBe("missing");
    expect(assetInfo("u", "x")).toBeNull();
    removeHost("u");
  });
});

describe("designer §7: the color picker", () => {
  it("turns a color to hue, saturation and brightness and back", () => {
    for (const hex of ["#000000", "#ffffff", "#808080", "#0054a5", "#b3261e", "#44c8f5"])
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    expect(hexToHsv("#ff0000")).toEqual({ h: 0, s: 1, v: 1 });
  });

  it("reads a typed color code, short or long", () => {
    expect(typedColor(" 0054A5 ")).toBe("#0054a5");
    expect(typedColor("#fff")).toBe("#ffffff");
    expect(typedColor("blue")).toBeNull();
  });
});
