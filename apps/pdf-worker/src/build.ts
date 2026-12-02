/**
 * Runs the jobs (book-designer.md §8, §9): reads a full build's or a preview's `book.json` from the
 * file store, renders it, and stores what it made beside it (packages/book `BUILD_FILES`,
 * `previewImage`).
 */

import {
  BUILD_FILES,
  checkpointPrefix,
  type FullJob,
  type FullResult,
  type PreviewJob,
  type PreviewResult,
  previewImage,
  previewPrefix,
} from "@scripturetips/book";
import type { FileStore } from "@scripturetips/storage";
import { type RenderSettings, renderFull, renderPreview } from "./render.ts";

async function description(store: FileStore, prefix: string, id: string): Promise<string> {
  const file = await store.get(`${prefix}book.json`);
  if (!file) throw new Error(`${id} has no book.json`);
  return new TextDecoder().decode(file.body);
}

/**
 * A checkpoint's full build: the three PDFs (a saddle-stitched book's sheets too), the unnumbered
 * text and its page map (for arranging the print, book-designer.md §6.6), and the Typst sources.
 */
export async function buildFull(
  job: FullJob,
  store: FileStore,
  settings: RenderSettings,
): Promise<FullResult> {
  const prefix = checkpointPrefix(job.checkpointId);
  const out = await renderFull(await description(store, prefix, job.checkpointId), settings);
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
  return { pages: out.pages, images: out.images.length };
}
