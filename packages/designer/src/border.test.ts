import { describe, expect, it } from "vitest";
import { borderSvg } from "./border.ts";
import { BORDER_STYLES } from "./format.ts";

const border = {
  style: "line",
  color: "#1a3d6b",
  weight: 2,
  background: null,
  opacity: 1,
} as const;

/** The numbers an attribute takes in the SVG. */
const values = (svg: string, name: string) =>
  [...svg.matchAll(new RegExp(` ${name}="([\\d.]+)"`, "g"))].map((m) => Number(m[1]));

describe("designer §3: borders", () => {
  it("draws every style as an SVG the box's size, in the border's color", () => {
    for (const style of BORDER_STYLES) {
      const svg = borderSvg({ ...border, style }, 100, 60, 1);
      expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 100 60"/);
      if (style === "none") expect(svg).not.toContain(border.color);
      else expect(svg).toContain(border.color);
    }
  });

  it("draws its thickness in points against the canvas's unit", () => {
    // 2 pt is 0.706 mm.
    expect(values(borderSvg(border, 100, 60, 25.4 / 72), "stroke-width")).toEqual([0.706]);
    expect(values(borderSvg(border, 100, 60, 1), "stroke-width")).toEqual([2]);
  });

  it("holds the thickness down where the box is too small for it", () => {
    // A 12 pt line round a box 20 across would meet in the middle: a quarter of it at most.
    expect(values(borderSvg({ ...border, weight: 12 }, 20, 40, 1), "stroke-width")).toEqual([5]);
  });

  it("fills a background under it, as solid as its opacity, or none", () => {
    expect(borderSvg(border, 100, 60, 1)).not.toContain("fill-opacity");
    const filled = borderSvg({ ...border, background: "#ffffff", opacity: 0.6 }, 100, 60, 1);
    expect(filled).toContain('fill="#ffffff" fill-opacity="0.6"');
    // The background first, under the line.
    expect(filled.indexOf("#ffffff")).toBeLessThan(filled.indexOf(border.color));
    expect(borderSvg({ ...border, background: "#ffffff", opacity: 0 }, 100, 60, 1)).not.toContain(
      "#ffffff",
    );
  });
});
