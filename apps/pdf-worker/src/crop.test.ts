import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import {
  canvasOf,
  cropCache,
  cropPictures,
  cropPlan,
  frameOf,
  type StampImageLayer,
} from "./crop.ts";

const run = promisify(execFile);
const A5 = { width: 148, height: 210, bleed: 3 };
const centered = { fit: "fill", zoom: 1, focus: { x: 0.5, y: 0.5 } } as const;
/** A cropped picture page's layers. */
const layersOf = (page: { design?: unknown } | undefined): StampImageLayer[] =>
  (page?.design as { layers?: StampImageLayer[] } | undefined)?.layers ?? [];

describe("a picture layer's frame (as stamp.typ draws it)", () => {
  it("is its box on the trimmed page, out to the bleed edge on the sides that reach the page's edge", () => {
    const canvas = canvasOf(A5);
    const inside = frameOf({ box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } }, A5, canvas);
    expect(inside.fw).toBeCloseTo(74);
    expect(inside.fh).toBeCloseTo(105);
    // Out to the bleed on the left and the top.
    const corner = frameOf({ box: { x: 0, y: 0, w: 0.5, h: 0.5 } }, A5, canvas);
    expect(corner.fw).toBeCloseTo(77);
    expect(corner.fh).toBeCloseTo(108);
    // A whole page: both sides each way. Turned, it stays its box.
    const whole = { x: 0, y: 0, w: 1, h: 1 };
    expect(frameOf({ box: whole }, A5, canvas)).toEqual({ fw: 154, fh: 216 });
    expect(frameOf({ box: whole, rotation: 90 }, A5, canvas)).toEqual({ fw: 148, fh: 210 });
  });

  it("in a spread is a fraction of both pages and their inner bleeds", () => {
    const left = canvasOf(A5, { half: "left", bleed: 3 });
    expect(left).toEqual({ ox: 3, cw: 302 });
    expect(canvasOf(A5, { half: "right", bleed: 3 })).toEqual({ ox: -151, cw: 302 });
    expect(frameOf({ box: { x: 0.25, y: 0.1, w: 0.5, h: 0.5 } }, A5, left).fw).toBeCloseTo(151);
  });
});

describe("what a frame shows of a picture", () => {
  it("is all of it, kept whole, when it fits and has no more pixels than needed", () => {
    // 100 mm across at 300 ppi needs about 1181 pixels.
    expect(cropPlan(centered, { fw: 100, fh: 100 }, { sw: 1000, sh: 1000 }, 300)).toBeNull();
  });

  it("is its middle when zoomed in, and scaled down to the resolution asked for", () => {
    // 4000 pixels in 100 mm, zoomed 4×: the middle 1000 pixels show (and 2 on each side).
    const plan = cropPlan(
      { ...centered, zoom: 4 },
      { fw: 100, fh: 100 },
      { sw: 4000, sh: 4000 },
      300,
    );
    expect(plan).toMatchObject({ left: 1498, top: 1498, width: 1004, height: 1004 });
    // 1004 pixels over about 100.4 mm need about 1186 at 300 ppi: none to lose.
    expect(plan?.scale).toBe(1);
    // At 150 ppi, about half of them.
    const read = cropPlan(
      { ...centered, zoom: 4 },
      { fw: 100, fh: 100 },
      { sw: 4000, sh: 4000 },
      150,
    );
    expect(read?.scale).toBeCloseTo(593 / 1004, 3);
  });

  it("follows the focus: a fill's overflow placed by it", () => {
    // A wide picture in a square frame, its left edge shown.
    const plan = cropPlan(
      { fit: "fill", zoom: 1, focus: { x: 0, y: 0.5 } },
      { fw: 50, fh: 50 },
      { sw: 2000, sh: 500 },
      300,
    );
    expect(plan).toMatchObject({ left: 0, top: 0, height: 500, width: 502 });
  });

  it("cuts a stretched picture by its stretched shape: twice as wide, half the pixels across", () => {
    // 1000 pixels square, drawn 2000 wide by 1000: 100 by 50 mm in a 50 mm frame, its middle.
    expect(
      cropPlan(
        { fit: "fill", zoom: 1, focus: { x: 0.5, y: 0.5 }, stretch: 2 },
        { fw: 50, fh: 50 },
        { sw: 1000, sh: 1000 },
        300,
      ),
    ).toEqual({ left: 248, top: 0, width: 504, height: 1000, scale: 1 });
  });

  it("is all of a picture fitted inside, but scaled down when it has too many pixels", () => {
    const plan = cropPlan(
      { fit: "fit", zoom: 1, focus: { x: 0.5, y: 0.5 } },
      { fw: 50, fh: 50 },
      { sw: 6000, sh: 3000 },
      300,
    );
    expect(plan).toMatchObject({ left: 0, top: 0, width: 6000, height: 3000 });
    // 50 mm at 300 ppi: 591 pixels.
    expect(plan?.scale).toBeCloseTo(591 / 6000, 4);
  });
});

describe("cropping a page's pictures", () => {
  it("cuts the visible part out with vips and names it on the layer, a PDF page left as it is", async () => {
    const dir = await mkdtemp(join(tmpdir(), "crop-test-"));
    try {
      await run("vips", ["black", "map.jpg", "4000", "3000", "--bands", "3"], { cwd: dir });
      const map: StampImageLayer = {
        type: "image",
        box: { x: 0.1, y: 0.1, w: 0.5, h: 0.4 },
        file: "map.jpg",
        page: 1,
        fit: "fill",
        zoom: 3,
        focus: { x: 0.5, y: 0.5 },
      };
      const pdf = { ...map, file: "doc.pdf" };
      const text = { type: "text", text: "Caption" };
      const pages: { kind: string; text?: number; design?: unknown }[] = [
        { kind: "text", text: 1 },
        { kind: "picture", design: { layers: [map, pdf, text] } },
      ];
      const made = cropCache();
      // At 600 ppi the crop's pixels are all needed: cut out, not scaled.
      const [first, picture] = await cropPictures(pages, dir, A5, 600, made);
      expect(first).toBe(pages[0]);
      const [cropped, kept, words] = layersOf(picture);
      expect(kept).toBe(pdf);
      expect(words).toBe(text);
      const crop = cropped?.crop;
      expect(crop).toMatchObject({ sw: 4000, sh: 3000 });
      expect(crop?.file).toMatch(/^crop-[0-9a-f]{16}\.jpg$/);
      // The middle third or so of the picture, and the file is that many pixels.
      expect(crop?.w).toBeLessThan(0.4);
      expect(crop?.x).toBeGreaterThan(0.3);
      const width = async (file = "") =>
        Number((await run("vipsheader", ["-f", "width", file], { cwd: dir })).stdout);
      expect(await width(crop?.file)).toBe(Math.round((crop?.w ?? 0) * 4000));
      // The same crop again is the one already made.
      const again = await cropPictures(pages, dir, A5, 600, made);
      expect(layersOf(again[1])[0]?.crop).toEqual(crop);
      // For reading, the same part, scaled down to half its pixels or less.
      const read = await cropPictures(pages, dir, { ...A5, bleed: 0 }, 150, made);
      const small = layersOf(read[1])[0]?.crop;
      expect(small?.file).not.toBe(crop?.file);
      expect(await width(small?.file)).toBeLessThan(Math.round((small?.w ?? 0) * 4000) / 2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("turns a photo EXIF marks as turned upright first, as Typst shows it, and saves the crop untagged", async () => {
    const dir = await mkdtemp(join(tmpdir(), "crop-test-"));
    try {
      // Stored 400 × 300, its left half white; orientation 6 shows it turned a quarter clockwise,
      // so upright it's 300 × 400 with its top half white.
      await run("vips", ["black", "dark.v", "200", "300"], { cwd: dir });
      await run("vips", ["invert", "dark.v", "light.v"], { cwd: dir });
      await run("vips", ["join", "light.v", "dark.v", "plain.jpg", "horizontal"], { cwd: dir });
      const plain = await readFile(join(dir, "plain.jpg"));
      // An EXIF segment holding only the orientation, after the JPEG's start marker.
      const exif = Buffer.from(
        "ffe10022457869660000" +
          "4d4d002a00000008" +
          "0001" +
          "011200030000000100060000" +
          "00000000",
        "hex",
      );
      await writeFile(
        join(dir, "photo.jpg"),
        Buffer.concat([plain.subarray(0, 2), exif, plain.subarray(2)]),
      );
      const photo: StampImageLayer = {
        type: "image",
        box: { x: 0.1, y: 0.1, w: 0.3, h: 0.4 },
        file: "photo.jpg",
        page: 1,
        fit: "fit",
        zoom: 1,
        focus: { x: 0.5, y: 0.5 },
      };
      // At 20 ppi the whole photo is scaled down: all of it, turned.
      const [page] = await cropPictures(
        [{ kind: "picture", design: { layers: [photo] } }],
        dir,
        A5,
        20,
      );
      const crop = layersOf(page)[0]?.crop;
      expect(crop).toMatchObject({ x: 0, y: 0, w: 1, h: 1, sw: 300, sh: 400 });
      const head = (field: string) =>
        run("vipsheader", ["-f", field, crop?.file ?? ""], { cwd: dir }).then((o) =>
          o.stdout.trim(),
        );
      expect(Number(await head("height"))).toBeGreaterThan(Number(await head("width")));
      await expect(head("orientation")).rejects.toThrow();
      const at = async (y: string) =>
        Number(
          (await run("vips", ["getpoint", crop?.file ?? "", "1", y], { cwd: dir })).stdout.split(
            " ",
          )[0],
        );
      expect(await at("1")).toBeGreaterThan(200);
      expect(await at(String(Number(await head("height")) - 2))).toBeLessThan(50);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("converts a picture with a color profile to sRGB, since the crop is saved without one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "crop-test-"));
    try {
      // A picture tagged with a profile (vips's own sRGB stands in for a camera's).
      await run("vips", ["black", "plain.v", "400", "300", "--bands", "3"], { cwd: dir });
      await run("vips", ["copy", "plain.v", "tagged.jpg[profile=srgb]"], { cwd: dir });
      const profile = (file: string) =>
        run("vipsheader", ["-f", "icc-profile-data", file], { cwd: dir }).then(
          () => true,
          () => false,
        );
      expect(await profile("tagged.jpg")).toBe(true);
      const picture: StampImageLayer = {
        type: "image",
        box: { x: 0.1, y: 0.1, w: 0.3, h: 0.4 },
        file: "tagged.jpg",
        page: 1,
        fit: "fill",
        zoom: 2,
        focus: { x: 0.5, y: 0.5 },
      };
      const cache = cropCache();
      const [page] = await cropPictures(
        [{ kind: "picture", design: { layers: [picture] } }],
        dir,
        A5,
        600,
        cache,
      );
      const crop = layersOf(page)[0]?.crop;
      expect(crop?.file).toMatch(/\.jpg$/);
      expect(await profile(crop?.file ?? "")).toBe(false);
      // Converted once, for both runs.
      expect([...cache.headers.keys()]).toEqual(["tagged.jpg"]);
      expect((await cache.headers.get("tagged.jpg"))?.file).toMatch(/^icc_transform-/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
