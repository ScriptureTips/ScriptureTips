/**
 * Runs the jobs (book-designer.md §8, §9): reads a full build's or a preview's `book.json` from the
 * file store, renders it, and stores what it made beside it (packages/book `BUILD_FILES`,
 * `previewImage`).
 */

import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  type ArrangeJob,
  type ArrangeResult,
  BUILD_FILES,
  buildPrefix,
  FLIP_BLOCK,
  type FlipJob,
  type FlipResult,
  type FullJob,
  type FullResult,
  flipImage,
  type MirrorJob,
  type MirrorResult,
  PREVIEW_CHAPTERS,
  type PreviewJob,
  type PreviewResult,
  previewImage,
  previewPrefix,
  type ThumbnailJob,
  type ThumbnailResult,
  templatePath,
  thumbnailImage,
} from "@scripturetips/book";
import type { FileStore } from "@scripturetips/storage";
import {
  type ArrangedDocument,
  type RenderSettings,
  renderArranged,
  renderFull,
  renderMirror,
  renderPreview,
  renderThumbnail,
} from "./render.ts";

const run = promisify(execFile);

async function description(store: FileStore, prefix: string, id: string): Promise<string> {
  const file = await store.get(`${prefix}book.json`);
  if (!file) throw new Error(`${id} has no book.json`);
  return new TextDecoder().decode(file.body);
}

/**
 * A release's full build: the three PDFs (a saddle-stitched book's sheets too), the unnumbered
 * text and its page map (for arranging the print, book-designer.md §6.6), and the Typst sources.
 */
export async function buildFull(
  job: FullJob,
  store: FileStore,
  settings: RenderSettings,
): Promise<FullResult> {
  const prefix = buildPrefix(job.releaseId);
  const out = await renderFull(await description(store, prefix, job.releaseId), settings);
  await store.put(`${prefix}print.pdf`, out.print, BUILD_FILES["print.pdf"]);
  await store.put(`${prefix}cover.pdf`, out.cover, BUILD_FILES["cover.pdf"]);
  await store.put(`${prefix}read.pdf`, out.read, BUILD_FILES["read.pdf"]);
  if (out.booklets)
    await store.put(`${prefix}booklets.pdf`, out.booklets, BUILD_FILES["booklets.pdf"]);
  await store.put(`${prefix}text.pdf`, out.text, BUILD_FILES["text.pdf"]);
  await store.put(`${prefix}text-read.pdf`, out.textRead, BUILD_FILES["text-read.pdf"]);
  await store.put(`${prefix}pages.json`, out.pageMap, BUILD_FILES["pages.json"]);
  for (const [name, text] of Object.entries(out.sources))
    await store.put(`${prefix}${name}`, text, BUILD_FILES["book.typ"]);
  return {
    pages: out.pages,
    spine: out.spine,
    renderer: out.renderer,
    innerMargin: out.innerMargin,
  };
}

/**
 * A built release's text set again with every page on the other side (`MirrorJob`), from the
 * build's `book.json` and page map.
 */
export async function buildMirror(
  job: MirrorJob,
  store: FileStore,
  settings: RenderSettings,
): Promise<MirrorResult> {
  const prefix = buildPrefix(job.releaseId);
  const pageMap = await store.get(`${prefix}pages.json`);
  if (!pageMap) throw new Error("text-missing");
  const map = new TextDecoder().decode(pageMap.body);
  const out = await renderMirror(
    await description(store, prefix, job.releaseId),
    map,
    settings,
    job.innerExtra,
  );
  await store.put(`${prefix}text-mirror.pdf`, out.text, BUILD_FILES["text-mirror.pdf"]);
  await store.put(
    `${prefix}text-read-mirror.pdf`,
    out.textRead,
    BUILD_FILES["text-read-mirror.pdf"],
  );
  return { pages: (JSON.parse(map) as unknown[]).length };
}

/**
 * A built release's print arranged again (book-designer.md §6.6): from the text its full build
 * kept, the interior, reading PDF, sheets and cover made again with the arrangement, replacing
 * the earlier ones. Fails with `text-missing` for a build made before the text was kept, and
 * `text-outdated` where the page it was set on (page.typ) isn't this worker's: the numbers would
 * be stamped where that page left no room. Both need a new full build.
 */
export async function buildArranged(
  job: ArrangeJob,
  store: FileStore,
  settings: RenderSettings,
): Promise<ArrangeResult> {
  const prefix = buildPrefix(job.releaseId);
  const [text, textRead, pageMap, page] = await Promise.all(
    ["text.pdf", "text-read.pdf", "pages.json", "page.typ"].map((n) => store.get(`${prefix}${n}`)),
  );
  if (!text || !textRead || !pageMap || !page) throw new Error("text-missing");
  const decode = (b: Uint8Array) => new TextDecoder().decode(b);
  if (decode(page.body) !== (await readFile(templatePath("page.typ"), "utf8")))
    throw new Error("text-outdated");
  // The documents its picture pages place; one gone from the store leaves its page blank.
  const documents: Record<string, ArrangedDocument> = {};
  for (const [id, doc] of Object.entries(job.documents)) {
    const file = await store.get(doc.key);
    if (file)
      documents[id] = {
        bytes: file.body,
        type: doc.type,
        pages: doc.pages,
        ...(doc.credit ? { credit: doc.credit } : {}),
      };
  }
  const [mirror, mirrorRead] = await Promise.all(
    ["text-mirror.pdf", "text-read-mirror.pdf"].map((n) => store.get(`${prefix}${n}`)),
  );
  const out = await renderArranged(
    await description(store, prefix, job.releaseId),
    {
      text: text.body,
      textRead: textRead.body,
      pageMap: decode(pageMap.body),
      mirrored: mirror && mirrorRead ? { text: mirror.body, textRead: mirrorRead.body } : null,
    },
    settings,
    job.arrangement,
    job.innerExtra,
    job.print,
    documents,
  );
  await store.put(`${prefix}print.pdf`, out.print, BUILD_FILES["print.pdf"]);
  await store.put(`${prefix}cover.pdf`, out.cover, BUILD_FILES["cover.pdf"]);
  await store.put(`${prefix}read.pdf`, out.read, BUILD_FILES["read.pdf"]);
  // Another binding has no sheets: the ones made before would still be downloadable.
  if (out.booklets)
    await store.put(`${prefix}booklets.pdf`, out.booklets, BUILD_FILES["booklets.pdf"]);
  else await store.removeAll(`${prefix}booklets.pdf`);
  return { revision: job.revision, pages: out.pages, spine: out.spine };
}

/** A picture page's thumbnail, for the workspace's cards. */
export async function buildThumbnail(
  job: ThumbnailJob,
  store: FileStore,
  settings: RenderSettings,
): Promise<ThumbnailResult> {
  const documents: Record<string, ArrangedDocument> = {};
  for (const [id, doc] of Object.entries(job.documents)) {
    const file = await store.get(doc.key);
    if (file)
      documents[id] = {
        bytes: file.body,
        type: doc.type,
        pages: doc.pages,
        ...(doc.credit ? { credit: doc.credit } : {}),
      };
  }
  const image = await renderThumbnail(
    await description(store, buildPrefix(job.releaseId), job.releaseId),
    settings,
    { ...job, documents },
  );
  await store.put(thumbnailImage(job.releaseId, job.hash), image, "image/png");
  return { hash: job.hash };
}

/** A preview of one book: its page images, replacing any made before. */
export async function buildPreview(
  job: PreviewJob,
  store: FileStore,
  settings: RenderSettings,
): Promise<PreviewResult> {
  const prefix = previewPrefix(job);
  const out = await renderPreview(await description(store, prefix, prefix), settings, job);
  await store.removeAll(`${prefix}page-`);
  for (const [i, image] of out.images.entries())
    await store.put(`${prefix}${previewImage(i + 1)}`, image, "image/png");
  await store.put(`${prefix}${PREVIEW_CHAPTERS}`, JSON.stringify(out.chapters), "application/json");
  return { pages: out.pages, images: out.images.length };
}

/** Page images are made at this resolution: enough to see a page's layout, quick to make. */
const FLIP_PPI = 70;

/**
 * A block of page images of a built release's kept text (`text.pdf`), for flipping through the
 * booklets before its PDFs are made (book-designer.md §6.6). Fails with `text-missing` for a
 * build made before the text was kept.
 */
export async function buildFlip(job: FlipJob, store: FileStore): Promise<FlipResult> {
  const source = job.mirrored ? "text-mirror.pdf" : "text.pdf";
  const text = await store.get(`${buildPrefix(job.releaseId)}${source}`);
  if (!text) throw new Error("text-missing");
  // The mirrored text has a blank page before the text's first.
  const offset = job.mirrored ? 1 : 0;
  const first = job.block * FLIP_BLOCK + 1 + offset;
  const dir = await mkdtemp(join(tmpdir(), "pdf-flip-"));
  try {
    await writeFile(join(dir, "text.pdf"), text.body);
    await run(
      "pdftoppm",
      [
        "-png",
        "-r",
        String(FLIP_PPI),
        "-f",
        String(first),
        "-l",
        String(first + FLIP_BLOCK - 1),
        "text.pdf",
        "page",
      ],
      { cwd: dir },
    ).catch(() => undefined);
    // pdftoppm names them `page-<n>.png`, the page number padded to the PDF's page count.
    const made = (await readdir(dir)).filter((n) => /^page-\d+\.png$/.test(n));
    for (const name of made) {
      const page = Number(name.match(/(\d+)\.png$/)?.[1]) - offset;
      await store.put(
        flipImage(job.releaseId, page, job.mirrored),
        await readFile(join(dir, name)),
        "image/png",
      );
    }
    return { block: job.block, images: made.length };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
