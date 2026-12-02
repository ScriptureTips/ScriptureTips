/**
 * The user's uploaded documents (domain-model §8.1): read, to find a PDF's page count or an image's
 * size and color profile, and a thumbnail made of the first page with Typst, which is also the
 * check that a book can place it. A file that can't be read, or that Typst can't place, is
 * reported unreadable with the reason; the upload itself is never refused here.
 */

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  type DocumentJob,
  type DocumentPageJob,
  type DocumentPageResult,
  type DocumentResult,
  gatherPageSizes,
  mmFromPoints,
  type PageSize,
} from "@scripturetips/book";
import type { FileStore } from "@scripturetips/storage";
import { type RenderSettings, typstArgs } from "./render.ts";

const run = promisify(execFile);

/**
 * The most pixels an image may have: Typst decodes it whole (four bytes a pixel), and the worker's
 * memory is shared with previews. 50 megapixels is about 200 MB decoded, and more than a full-page
 * picture needs at 300 dpi on A4 (about 8.7 megapixels).
 */
export const MAX_PIXELS = 50_000_000;

/** A thumbnail fits a square this many points wide and tall, at `THUMBNAIL_PPI`. */
export const THUMBNAIL_POINTS = 160;
/** Sharp on a high-density screen: 160 pt at 216 ppi is 480 pixels. */
export const THUMBNAIL_PPI = 216;

/** An image's size in pixels, and whether it carries a color profile of its own (ICC). */
export interface ImageInfo {
  readonly width: number;
  readonly height: number;
  readonly colorProfile: boolean;
}

/** A PNG's size (its IHDR chunk) and whether it has an `iCCP` chunk before its image data. */
export function pngInfo(bytes: Uint8Array): ImageInfo | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 24 || String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return null;
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  let colorProfile = false;
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (type === "iCCP") colorProfile = true;
    if (type === "IDAT" || type === "IEND") break;
    at += 12 + length;
  }
  return width > 0 && height > 0 ? { width, height, colorProfile } : null;
}

/**
 * A JPEG's size (its start-of-frame segment) and whether an APP2 segment holds an ICC profile,
 * from the segments before the image data.
 */
export function jpegInfo(bytes: Uint8Array): ImageInfo | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let size: { width: number; height: number } | null = null;
  let colorProfile = false;
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1] ?? 0;
    // Fill bytes, and markers without a length.
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    const length = view.getUint16(at + 2);
    const isFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame && at + 9 <= bytes.length)
      size = { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
    if (
      marker === 0xe2 &&
      String.fromCharCode(...bytes.subarray(at + 4, at + 15)) === "ICC_PROFILE"
    )
      colorProfile = true;
    at += 2 + length;
  }
  return size && size.width > 0 && size.height > 0 ? { ...size, colorProfile } : null;
}

/** A PDF's page count, whether it's encrypted, and its first page's size in points. */
async function pdfInfo(
  dir: string,
  file: string,
): Promise<{ pages: number; encrypted: boolean; width: number; height: number } | null> {
  const info = await run("pdfinfo", [file], { cwd: dir }).catch(() => null);
  if (!info) return null;
  const pages = Number(/^Pages:\s+(\d+)/m.exec(info.stdout)?.[1]);
  const encrypted = /^Encrypted:\s+yes/m.test(info.stdout);
  const [, w, h] = /^Page size:\s+([\d.]+) x ([\d.]+)/m.exec(info.stdout) ?? [];
  if (!Number.isInteger(pages) || pages < 1) return null;
  return { pages, encrypted, width: Number(w) || 1, height: Number(h) || 1 };
}

/**
 * Every page's trim size in mm, turned as the page is shown (`rot` 90 or 270 swaps them), from
 * `pdfinfo -box`'s output; gathered into the sizes the document has. A page with no TrimBox has
 * its CropBox or MediaBox there (pdfinfo reports the box the PDF standard falls back to).
 */
export function pageSizesFrom(boxes: string): PageSize[] {
  const pages = new Map<number, { width: number; height: number; rot: number }>();
  const page = (n: number) => {
    let found = pages.get(n);
    if (!found) {
      found = { width: 0, height: 0, rot: 0 };
      pages.set(n, found);
    }
    return found;
  };
  for (const [, n, rot] of boxes.matchAll(/^Page\s+(\d+) rot:\s+(-?\d+)/gm))
    page(Number(n)).rot = ((Number(rot) % 360) + 360) % 360;
  for (const [, n, x0, y0, x1, y1] of boxes.matchAll(
    /^Page\s+(\d+) TrimBox:\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/gm,
  )) {
    const p = page(Number(n));
    p.width = mmFromPoints(Math.abs(Number(x1) - Number(x0)));
    p.height = mmFromPoints(Math.abs(Number(y1) - Number(y0)));
  }
  return gatherPageSizes(
    [...pages.entries()]
      .sort(([a], [b]) => a - b)
      .filter(([, p]) => p.width > 0 && p.height > 0)
      .map(([, p]) =>
        p.rot === 90 || p.rot === 270
          ? { width: p.height, height: p.width }
          : { width: p.width, height: p.height },
      ),
  );
}

/** A PDF's page sizes, read page by page with `pdfinfo -box`. */
async function pdfPageSizes(dir: string, file: string, pages: number): Promise<PageSize[]> {
  const boxes = await run("pdfinfo", ["-box", "-f", "1", "-l", String(pages), file], {
    cwd: dir,
    maxBuffer: 1 << 26,
  }).catch(() => null);
  return boxes ? pageSizesFrom(boxes.stdout) : [];
}

/** The Typst source of a thumbnail: the first page, fitted in a `THUMBNAIL_POINTS` square. */
export function thumbnailSource(file: string, width: number, height: number, pdf: boolean): string {
  const side = width >= height ? "width" : "height";
  return [
    "#set page(width: auto, height: auto, margin: 0pt)",
    `#image("${file}", ${side}: ${THUMBNAIL_POINTS}pt${pdf ? ", page: 1" : ""})`,
    "",
  ].join("\n");
}

/** Reads a document and stores its thumbnail; or says why it's unreadable. */
export async function readDocument(
  job: DocumentJob,
  store: FileStore,
  settings: RenderSettings,
): Promise<DocumentResult> {
  const stored = await store.get(job.key);
  if (!stored) throw new Error(`${job.key} isn't in the file store`);
  const dir = await mkdtemp(join(tmpdir(), "document-"));
  try {
    const file = `source.${job.type === "jpeg" ? "jpg" : job.type}`;
    await writeFile(join(dir, file), stored.body);
    let result: DocumentResult & { ok: true };
    let size: { width: number; height: number };
    if (job.type === "pdf") {
      const info = await pdfInfo(dir, file);
      if (!info) return { ok: false, reason: "damaged" };
      if (info.encrypted) return { ok: false, reason: "encrypted" };
      result = {
        ok: true,
        pages: info.pages,
        pageSizes: await pdfPageSizes(dir, file, info.pages),
        width: null,
        height: null,
        colorProfile: null,
      };
      size = info;
    } else {
      const info = job.type === "png" ? pngInfo(stored.body) : jpegInfo(stored.body);
      if (!info) return { ok: false, reason: "damaged" };
      if (info.width * info.height > MAX_PIXELS) return { ok: false, reason: "too-many-pixels" };
      result = { ok: true, pages: 1, pageSizes: null, ...info };
      size = info;
    }
    await writeFile(
      join(dir, "thumbnail.typ"),
      thumbnailSource(file, size.width, size.height, job.type === "pdf"),
    );
    const made = await run(
      "typst",
      [
        ...typstArgs(settings),
        "--format",
        "png",
        "--ppi",
        String(THUMBNAIL_PPI),
        "thumbnail.typ",
        "thumbnail.png",
      ],
      { cwd: dir, timeout: settings.timeout ?? 0, killSignal: "SIGKILL" },
    ).catch(() => null);
    // Typst couldn't place it, so no book could print it.
    if (!made) return { ok: false, reason: "damaged" };
    await store.put(job.thumbnailKey, await readFile(join(dir, "thumbnail.png")), "image/png");
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A document page's image is made at this resolution: for a picture page's small preview. */
const PAGE_IMAGE_PPI = 72;

/**
 * One page of a PDF document as an image (PNG), for a picture page's preview when it uses another
 * page than the first (whose thumbnail is made when the document is read). The page must exist.
 */
export async function buildDocumentPage(
  job: DocumentPageJob,
  store: FileStore,
): Promise<DocumentPageResult> {
  const file = await store.get(job.key);
  if (!file) throw new Error("document-missing");
  const dir = await mkdtemp(join(tmpdir(), "pdf-page-"));
  try {
    await writeFile(join(dir, "in.pdf"), file.body);
    await run(
      "pdftoppm",
      [
        "-png",
        "-r",
        String(PAGE_IMAGE_PPI),
        "-f",
        String(job.page),
        "-l",
        String(job.page),
        "-singlefile",
        "in.pdf",
        "out",
      ],
      { cwd: dir },
    );
    await store.put(job.imageKey, await readFile(join(dir, "out.png")), "image/png");
    return { page: job.page };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
