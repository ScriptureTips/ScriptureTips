/**
 * PDF builds of a release (book-designer.md §8, §9): the API describes the book and
 * stores its `book.json`, then queues the job; the PDF worker (apps/pdf-worker) renders it and
 * stores what it made beside it. A **full build** makes the three PDFs (print, cover and read) and
 * keeps the Typst sources with them; a **preview** makes the page images of one book, with its
 * first page on the left or the right, whole or (quick mode) only its first two pages.
 *
 * Each kind waits in its own queue, so a long full build doesn't hold up a preview, nor a standard
 * preview a quick one (book-designer.md §9).
 */

import type { Arrangement } from "./arrangement.ts";
import type { PrintSettings } from "./layout.ts";
import type { PageSize } from "./paper.ts";

/** The BullMQ queues, by the kind of job they hold. */
export const PDF_QUEUES = {
  full: "pdf-full",
  preview: "pdf-preview",
  boost: "pdf-boost",
  /** The user's uploaded documents: read, and a thumbnail made (domain-model §8.1). */
  document: "pdf-document",
  /** A built release's print arranged again (book-designer.md §6.6), its text kept. */
  arrange: "pdf-arrange",
  /** Page images of a built release's kept text, to flip through (book-designer.md §6.6). */
  flip: "pdf-flip",
  /** One page of a PDF document as an image, for a picture page's preview (§6.6). */
  documentPage: "pdf-document-page",
  /** One picture page's design as a small image, for the workspace's cards (§8). */
  thumbnail: "pdf-thumbnail",
} as const;

/** A full build of a release: its files are under `buildPrefix(releaseId)`. */
export interface FullJob {
  readonly releaseId: string;
}

/**
 * A bound book's text set again with every page on the other side (book.typ `first=left`: a
 * blank page first, so the text's page `n` is the mirrored PDF's page `n + 1`), for the pages
 * picture leaves move across (book-designer.md §6.6): `text-mirror.pdf` and
 * `text-read-mirror.pdf`, made behind a finished full build by the same workers.
 */
export interface MirrorJob {
  readonly releaseId: string;
  /** The mm the inner margin was widened by when the text was set (`innerExtra`). */
  readonly innerExtra: number;
}

export interface MirrorResult {
  /** The text's pages (not counting the blank one first). */
  readonly pages: number;
}

export const mirrorJobId = (job: Pick<MirrorJob, "releaseId">) => `${job.releaseId}.mirror`;

/** What a worker uploads for a mirrored text. */
export const MIRROR_FILES = ["text-mirror.pdf", "text-read-mirror.pdf"] as const;

/**
 * A built release's print arranged again with the user's arrangement (book-designer.md §6.6),
 * its picture pages' designs in it: from its unnumbered text (`text.pdf`, `text-read.pdf`,
 * `pages.json`), the interior, reading PDF, sheets and cover made again, numbered. `revision` is
 * the arrangement's, reported back.
 */
export interface ArrangeJob {
  readonly releaseId: string;
  readonly revision: number;
  readonly arrangement: Arrangement;
  /** How it's bound and printed now: over the format the text was described with. */
  readonly print: PrintSettings;
  /** The mm the inner margin was widened by when the text was set (`innerExtra`). */
  readonly innerExtra: number;
  /** The documents its picture pages place, by ID: where each is kept, for the worker to read. */
  readonly documents: Readonly<Record<string, ArrangeDocument>>;
}

/**
 * A small image of one picture page of a built release's arrangement, or of the empty page before
 * an insert's pictures, for the workspace's cards. `hash` is of all that the image shows, so a
 * changed design has an image of its own.
 */
export interface ThumbnailJob {
  readonly releaseId: string;
  readonly hash: string;
  /** The arrangement, holding the one insert drawn. */
  readonly arrangement: Arrangement;
  readonly insert: string;
  /** The insert's picture page from 0, or `back`. */
  readonly page: number | "back";
  readonly print: PrintSettings;
  readonly documents: Readonly<Record<string, ArrangeDocument>>;
}

export interface ThumbnailResult {
  readonly hash: string;
}

export const thumbnailJobId = (job: Pick<ThumbnailJob, "releaseId" | "hash">) =>
  `${job.releaseId}.thumb.${job.hash}`;
/** Where a thumbnail is kept, under the release's build prefix. */
export const thumbnailImage = (releaseId: string, hash: string) =>
  `${buildPrefix(releaseId)}thumbs/${hash}.png`;

/** A document a picture page places: its stored file (the file store's key) and what it is. */
export interface ArrangeDocument {
  readonly key: string;
  readonly type: "pdf" | "png" | "jpeg";
  /** A PDF's pages; 1 for an image. */
  readonly pages: number;
  /** A credit line each page placing it must print (its license asks for it). */
  readonly credit?: string;
}

/** The text pages in a block of page images made at once. */
export const FLIP_BLOCK = 8;

/**
 * Page images of a built release's kept text (`text.pdf`, unnumbered), for flipping through
 * the booklets before the PDFs are made: text pages `block × FLIP_BLOCK + 1` onward, `FLIP_BLOCK`
 * of them. Fixed blocks, so a job's ID doesn't move when a booklet's size does.
 */
export interface FlipJob {
  readonly releaseId: string;
  /** From 0. */
  readonly block: number;
  /** The mirrored text's pages (`text-mirror.pdf`), by the same page numbers. */
  readonly mirrored?: boolean;
}

export interface FlipResult {
  readonly block: number;
  readonly images: number;
}

export const flipJobId = (job: FlipJob) =>
  `${job.releaseId}.flip.${job.mirrored ? "mirrored." : ""}${job.block}`;
/** Where a text page's image is kept (page from 1), under the release's build prefix. */
export const flipImage = (releaseId: string, page: number, mirrored = false) =>
  `${buildPrefix(releaseId)}flip/${mirrored ? "mirrored/" : ""}${page}.png`;
export const flipPrefix = (releaseId: string) => `${buildPrefix(releaseId)}flip/`;

/** One page (from 1) of a PDF document made into an image at `imageKey`. */
export interface DocumentPageJob {
  readonly key: string;
  readonly page: number;
  readonly imageKey: string;
}

export interface DocumentPageResult {
  readonly page: number;
}

/** What the worker reports for an arranged print. */
export interface ArrangeResult {
  readonly revision: number;
  /** The arranged book's pages: picture and blank pages included. */
  readonly pages: number;
  /** In mm; 0 for a binding without a spine. */
  readonly spine: number;
}

/** Which page a book's first page is: left (verso) or right (recto). */
export type FirstPage = "left" | "right";

/** A preview of one book with a release's settings: its files are under `previewPrefix`. */
export interface PreviewJob {
  readonly releaseId: string;
  /** The book's OSIS ID. */
  readonly book: string;
  /** Only the first two pages. */
  readonly boost: boolean;
  readonly first: FirstPage;
}

/** What the worker reports for a finished full build. */
export interface FullResult {
  readonly pages: number;
  /** Spine width for the cover, in mm; 0 for a binding without a spine. */
  readonly spine: number;
  /** The renderer and its version ("typst 0.15.1"). */
  readonly renderer: string;
  /** The inner margin the book was set with, in mm: the settings', widened for the page count. */
  readonly innerMargin: number;
}

/** What the worker reports for a finished preview. */
/**
 * The chapters each of a preview's images shows, in part or whole, by image from the first:
 * `[first, last]`, or null for a page without verses (`chapters.json` beside the images).
 */
export type PreviewChapters = readonly (readonly [number, number] | null)[];

/** Where a preview keeps its images' chapters. */
export const PREVIEW_CHAPTERS = "chapters.json";

export interface PreviewResult {
  /** The book's page count; null in quick mode, which sets only the beginning. */
  readonly pages: number | null;
  /** The page images made, `page-1.png` on. */
  readonly images: number;
}

/** A full build's files, by name, with their content types. */
export const BUILD_FILES = {
  "print.pdf": "application/pdf",
  "cover.pdf": "application/pdf",
  "read.pdf": "application/pdf",
  "booklets.pdf": "application/pdf",
  /** The text as set, without page numbers, to print and to read, for arranging (§6.6). */
  "text.pdf": "application/pdf",
  "text-read.pdf": "application/pdf",
  /** The same with every page on the other side (`MirrorJob`). */
  "text-mirror.pdf": "application/pdf",
  "text-read-mirror.pdf": "application/pdf",
  /** The text's page map (`PageVerses`, arrangement.ts). */
  "pages.json": "application/json",
  "book.json": "application/json",
  "book.typ": "text/plain; charset=utf-8",
  "page.typ": "text/plain; charset=utf-8",
  "stamp.typ": "text/plain; charset=utf-8",
  "cover.typ": "text/plain; charset=utf-8",
  "booklets.typ": "text/plain; charset=utf-8",
} as const;

export type BuildFile = keyof typeof BUILD_FILES;

/**
 * The PDFs a user downloads: the interior to print, the cover, the reading PDF, and a
 * saddle-stitched book's sheets.
 */
export const PDF_FILES = [
  "cover.pdf",
  "print.pdf",
  "read.pdf",
  "booklets.pdf",
] as const satisfies BuildFile[];

/** The PDFs every full build makes: a saddle-stitched book's sheets (`booklets.pdf`) are extra. */
export const REQUIRED_PDF_FILES = [
  "cover.pdf",
  "print.pdf",
  "read.pdf",
] as const satisfies PdfFile[];

export type PdfFile = (typeof PDF_FILES)[number];

export const isPdfFile = (name: string): name is PdfFile =>
  (PDF_FILES as readonly string[]).includes(name);

/** Where a release's files are: its full build's, and its previews' under `previews/`. */
export const buildPrefix = (releaseId: string) => `pdf-builds/${releaseId}/`;

/** Where one preview's `book.json` and page images are. */
export const previewPrefix = (job: PreviewJob) =>
  `${buildPrefix(job.releaseId)}previews/${job.book}.${job.boost ? "boost" : "full"}.${job.first}/`;

/** A preview's page image `n` (from 1). */
export const previewImage = (n: number) => `page-${n}.png`;

/** A job's ID in its queue: one job per release, or per release, book, mode and first page. */
export const fullJobId = (job: FullJob) => job.releaseId;
export const arrangeJobId = (job: Pick<ArrangeJob, "releaseId" | "revision">) =>
  `${job.releaseId}.${job.revision}`;
export const previewJobId = (job: PreviewJob) =>
  `${job.releaseId}.${job.book}.${job.boost ? "boost" : "full"}.${job.first}`;

/** The kinds of file a document can be (domain-model §8.1): what Typst can place in a book. */
export const DOCUMENT_TYPES = {
  pdf: "application/pdf",
  png: "image/png",
  jpeg: "image/jpeg",
} as const;

export type DocumentType = keyof typeof DOCUMENT_TYPES;

/**
 * A document the user uploaded, to read and make a thumbnail of: the file at `key`, the thumbnail
 * written to `thumbnailKey`.
 */
export interface DocumentJob {
  readonly key: string;
  readonly type: DocumentType;
  readonly thumbnailKey: string;
}

/** What the worker found in a document: read, its thumbnail made; or why it couldn't be. */
export type DocumentResult =
  | {
      readonly ok: true;
      /** A PDF's page count; 1 for an image. */
      readonly pages: number;
      /** A PDF's page sizes (each trim size, with how many pages have it); null for an image. */
      readonly pageSizes: readonly PageSize[] | null;
      /** An image's size in pixels; null for a PDF. */
      readonly width: number | null;
      readonly height: number | null;
      /** Whether an image has a color profile of its own (ICC); null for a PDF. */
      readonly colorProfile: boolean | null;
    }
  | {
      readonly ok: false;
      /** `encrypted`, `damaged` (it couldn't be read or placed), or `too-many-pixels`. */
      readonly reason: "encrypted" | "damaged" | "too-many-pixels";
    };

/** A document job's ID in its queue: one per stored file. */
export const documentJobId = (fileId: string) => `document.${fileId}`;
