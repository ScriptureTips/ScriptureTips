import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { DocumentJob } from "@scripturetips/book";
import { memoryStore } from "@scripturetips/storage";
import { describe, expect, it } from "vitest";
import {
  jpegInfo,
  MAX_PIXELS,
  pageSizesFrom,
  pngInfo,
  readDocument,
  THUMBNAIL_POINTS,
  THUMBNAIL_PPI,
  thumbnailSource,
} from "./document.ts";

const run = promisify(execFile);
const settings = { fontPath: process.env["FONT_PATH"] ?? "/fonts" };

/** What Typst makes of a little source: a PDF of pages, or a PNG. */
async function typst(source: string, format: "pdf" | "png"): Promise<Uint8Array> {
  const dir = await mkdtemp(join(tmpdir(), "document-test-"));
  try {
    await writeFile(join(dir, "x.typ"), source);
    await run(
      "typst",
      [
        "compile",
        "--ignore-system-fonts",
        "--font-path",
        settings.fontPath,
        "--format",
        format,
        ...(format === "png" ? ["--ppi", "72"] : []),
        "x.typ",
        `x.${format}`,
      ],
      { cwd: dir },
    );
    return new Uint8Array(await readFile(join(dir, `x.${format}`)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A PNG's size in pixels, from its header. */
const sizeOf = (png: Uint8Array) => {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
};

/** A document in a fresh store, with the job to read it. */
async function stored(type: DocumentJob["type"], body: Uint8Array) {
  const store = memoryStore();
  const job: DocumentJob = { key: "documents/u/f", type, thumbnailKey: "documents/u/f.thumb.png" };
  await store.put(job.key, body, "application/octet-stream");
  return { store, job };
}

/** A PNG's signature and IHDR, claiming a size; then the chunks given. */
function pngHeader(width: number, height: number, ...chunks: string[]): Uint8Array {
  const out = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const chunk = (type: string, data: number[]) => {
    const n = data.length;
    out.push(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
    out.push(...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0);
  };
  const u32 = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  chunk("IHDR", [...u32(width), ...u32(height), 8, 6, 0, 0, 0]);
  for (const type of chunks) chunk(type, [0]);
  return new Uint8Array(out);
}

describe("domain-model §8.1: reading a document", () => {
  it("counts a PDF's pages and makes a thumbnail of its first page, fitted in a square", async () => {
    const pdf = await typst(
      "#set page(width: 100mm, height: 200mm)\nOne\n#pagebreak()\nTwo\n#pagebreak()\nThree",
      "pdf",
    );
    const { store, job } = await stored("pdf", pdf);
    expect(await readDocument(job, store, settings)).toEqual({
      ok: true,
      pages: 3,
      pageSizes: [{ width: 100, height: 200, pages: 3 }],
      width: null,
      height: null,
      colorProfile: null,
    });
    const thumb = await store.get(job.thumbnailKey);
    expect(thumb?.contentType).toBe("image/png");
    // A tall page: as tall as the square, half as wide.
    const side = Math.round((THUMBNAIL_POINTS * THUMBNAIL_PPI) / 72);
    const size = sizeOf(thumb?.body ?? new Uint8Array());
    expect(size.height).toBe(side);
    expect(Math.abs(size.width - side / 2)).toBeLessThanOrEqual(1);
  });

  it("lists a PDF's page sizes, each with how many pages have it, a turned page as shown", async () => {
    const pdf = await typst(
      [
        '#set page(paper: "a4")',
        "One",
        "#pagebreak()",
        "Two",
        '#set page(paper: "a3", flipped: true)',
        "Three",
        '#set page(paper: "a4", flipped: false)',
        "Four",
      ].join("\n"),
      "pdf",
    );
    const { store, job } = await stored("pdf", pdf);
    const read = await readDocument(job, store, settings);
    expect(read).toMatchObject({
      ok: true,
      pages: 4,
      pageSizes: [
        { width: 210, height: 297, pages: 3 },
        { width: 420, height: 297, pages: 1 },
      ],
    });
  });

  it("reads an image's size, and makes its thumbnail", async () => {
    const png = await typst("#set page(width: 200pt, height: 100pt, fill: blue)", "png");
    const { store, job } = await stored("png", png);
    expect(await readDocument(job, store, settings)).toEqual({
      ok: true,
      pages: 1,
      pageSizes: null,
      width: 200,
      height: 100,
      colorProfile: false,
    });
    const size = sizeOf((await store.get(job.thumbnailKey))?.body ?? new Uint8Array());
    expect(size.width).toBe(Math.round((THUMBNAIL_POINTS * THUMBNAIL_PPI) / 72));
  });

  it("says a damaged file is unreadable, and stores no thumbnail", async () => {
    for (const [type, body] of [
      ["pdf", new TextEncoder().encode("%PDF-1.7\nnot really")],
      ["png", pngHeader(10, 10)],
      ["jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xd9])],
    ] as const) {
      const { store, job } = await stored(type, body);
      expect(await readDocument(job, store, settings)).toEqual({ ok: false, reason: "damaged" });
      expect(await store.get(job.thumbnailKey)).toBeNull();
    }
  });

  it("refuses an image with too many pixels before Typst decodes it", async () => {
    const { store, job } = await stored(
      "png",
      pngHeader(10_000, Math.ceil(MAX_PIXELS / 10_000) + 1),
    );
    expect(await readDocument(job, store, settings)).toEqual({
      ok: false,
      reason: "too-many-pixels",
    });
  });
});

describe("pdfinfo's page boxes", () => {
  it("give each page's trim size, turned by its rotation", () => {
    const boxes = [
      "Page    1 rot:   0",
      "Page    2 rot:   90",
      "Page    1 MediaBox:      0.00     0.00   603.78   850.39",
      "Page    1 TrimBox:       8.50     8.50   595.28   841.89",
      "Page    2 MediaBox:      0.00     0.00   595.28   841.89",
      "Page    2 TrimBox:       0.00     0.00   595.28   841.89",
    ].join("\n");
    const [first, second] = pageSizesFrom(boxes);
    // The trim size, without the bleed: 586.78 × 833.39 pt.
    expect(first).toEqual({ width: 207, height: 294, pages: 1 });
    expect(second).toEqual({ width: 297, height: 210, pages: 1 });
  });
});

describe("image headers", () => {
  it("find a PNG's size and its color profile", () => {
    expect(pngInfo(pngHeader(640, 480))).toEqual({ width: 640, height: 480, colorProfile: false });
    expect(pngInfo(pngHeader(640, 480, "iCCP", "IDAT"))).toMatchObject({ colorProfile: true });
    // A profile after the image data isn't read.
    expect(pngInfo(pngHeader(640, 480, "IDAT", "iCCP"))).toMatchObject({ colorProfile: false });
    expect(pngInfo(new Uint8Array(8))).toBeNull();
  });

  it("find a JPEG's size in its frame, and an ICC profile in APP2", () => {
    const icc = [..."ICC_PROFILE"].map((c) => c.charCodeAt(0));
    const jpeg = new Uint8Array([
      0xff,
      0xd8,
      // APP2, length 2 + 11 + 1.
      0xff,
      0xe2,
      0x00,
      14,
      ...icc,
      0,
      // SOF0: length 11, precision 8, height 300, width 400, one component.
      0xff,
      0xc0,
      0x00,
      11,
      8,
      0x01,
      0x2c,
      0x01,
      0x90,
      1,
      1,
      0x11,
      0,
      0xff,
      0xda,
    ]);
    expect(jpegInfo(jpeg)).toEqual({ width: 400, height: 300, colorProfile: true });
    expect(jpegInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xda]))).toBeNull();
  });

  it("make a thumbnail's source that fits the longer side", () => {
    expect(thumbnailSource("source.pdf", 100, 200, true)).toContain(
      `#image("source.pdf", height: ${THUMBNAIL_POINTS}pt, page: 1)`,
    );
    expect(thumbnailSource("source.png", 300, 200, false)).toContain(
      `#image("source.png", width: ${THUMBNAIL_POINTS}pt)`,
    );
  });
});
