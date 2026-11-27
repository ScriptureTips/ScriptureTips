/**
 * PDF builds of a release's checkpoints (book-designer.md §8, §9): the API describes the book and
 * stores its `book.json`, then queues the job; the PDF worker (apps/pdf-worker) renders it and
 * stores what it made beside it. A **full build** makes the three PDFs (print, cover and read) and
 * keeps the Typst sources with them; a **preview** makes the page images of one book, with its
 * first page on the left or the right, whole or (boost mode) only its first two pages.
 *
 * Each kind waits in its own queue, so a long full build doesn't hold up a preview, nor a standard
 * preview a boost one (book-designer.md §9).
 */

/** The BullMQ queues, by the kind of job they hold. */
export const PDF_QUEUES = {
  full: "pdf-full",
  preview: "pdf-preview",
  boost: "pdf-boost",
} as const;

/** A full build of a checkpoint: its files are under `checkpointPrefix(checkpointId)`. */
export interface FullJob {
  readonly checkpointId: string;
}

/** Which page a book's first page is: left (verso) or right (recto). */
export type FirstPage = "left" | "right";

/** A preview of one book with a checkpoint's settings: its files are under `previewPrefix`. */
export interface PreviewJob {
  readonly checkpointId: string;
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
export interface PreviewResult {
  /** The book's page count; null in boost mode, which sets only the beginning. */
  readonly pages: number | null;
  /** The page images made, `page-1.png` on. */
  readonly images: number;
}

/** A full build's files, by name, with their content types. */
export const BUILD_FILES = {
  "print.pdf": "application/pdf",
  "cover.pdf": "application/pdf",
  "read.pdf": "application/pdf",
  "book.json": "application/json",
  "book.typ": "text/plain; charset=utf-8",
  "cover.typ": "text/plain; charset=utf-8",
} as const;

export type BuildFile = keyof typeof BUILD_FILES;

/** The PDFs a user downloads: the interior to print, the cover, and the reading PDF. */
export const PDF_FILES = ["cover.pdf", "print.pdf", "read.pdf"] as const satisfies BuildFile[];

export type PdfFile = (typeof PDF_FILES)[number];

export const isPdfFile = (name: string): name is PdfFile =>
  (PDF_FILES as readonly string[]).includes(name);

/** Where a checkpoint's files are: its full build's, and its previews' under `previews/`. */
export const checkpointPrefix = (checkpointId: string) => `pdf-builds/${checkpointId}/`;

/** Where one preview's `book.json` and page images are. */
export const previewPrefix = (job: PreviewJob) =>
  `${checkpointPrefix(job.checkpointId)}previews/${job.book}.${job.boost ? "boost" : "full"}.${job.first}/`;

/** A preview's page image `n` (from 1). */
export const previewImage = (n: number) => `page-${n}.png`;

/** A job's ID in its queue: one job per checkpoint, or per checkpoint, book, mode and first page. */
export const fullJobId = (job: FullJob) => job.checkpointId;
export const previewJobId = (job: PreviewJob) =>
  `${job.checkpointId}.${job.book}.${job.boost ? "boost" : "full"}.${job.first}`;
