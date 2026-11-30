/**
 * Renders a book description with Typst (book-designer.md §8, §9). A full build sets the interior
 * to print, then the reading PDF and the cover, whose spine width comes from the interior's page
 * count; a saddle-stitched book's interior is padded to a multiple of 4 pages and also laid out
 * on sheets, booklet by booklet (`booklets.pdf`); a preview sets one book's pages as images. Each render runs in a fresh temporary
 * directory holding only its `book.json` and the templates.
 */

import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  type Book,
  bookletOf,
  type FirstPage,
  innerExtra,
  paddedPages,
  sheetSides,
  TEMPLATES,
  templatePath,
} from "@scripturetips/book";

const run = promisify(execFile);

/** The most times the interior is set to find an inner margin that suits its page count. */
export const MAX_PASSES = 3;

/** A preview's page images, in pixels per inch: sharp enough to read on a screen. */
export const PREVIEW_PPI = 110;

export type Sources = Readonly<Record<(typeof TEMPLATES)[number], string>>;

export interface RenderSettings {
  /** Where the fonts are (`FONT_PATH`); only these are used, never the system's. */
  readonly fontPath: string;
  /** Threads one Typst run may use (`TYPST_JOBS`); by default one per core the host has. */
  readonly jobs?: number;
  /**
   * How long one Typst run may take, in ms (`TYPST_TIMEOUT_SECONDS`), before it's stopped and
   * its job fails; also when it's killed for lack of memory. None by default.
   */
  readonly timeout?: number;
  /** Stops a run at once (a remote worker that lost its job): its job fails. */
  readonly signal?: AbortSignal;
}

/** The arguments that set `typst compile`'s fonts and threads. */
export function typstArgs(settings: RenderSettings): string[] {
  return [
    "compile",
    "--font-path",
    settings.fontPath,
    "--ignore-system-fonts",
    ...(settings.jobs ? ["--jobs", String(settings.jobs)] : []),
  ];
}

export interface Rendered {
  /** The interior to print. */
  readonly print: Uint8Array;
  readonly cover: Uint8Array;
  /** The reading PDF: no bleed, the same margin on both sides, bookmarked (§6.1). */
  readonly read: Uint8Array;
  /** A saddle-stitched book's sheets, booklet by booklet (`booklets.typ`); null for others. */
  readonly booklets: Uint8Array | null;
  /** The interior's pages, a saddle-stitched book's blank ones at the end included. */
  readonly pages: number;
  /** In mm. */
  readonly spine: number;
  /** The templates as compiled, to store with the build. */
  readonly sources: Sources;
  /** The renderer and its version, as `typst --version` says ("typst 0.15.1"). */
  readonly renderer: string;
  /** The inner margin the book was set with, in mm: the settings', widened for the page count. */
  readonly innerMargin: number;
}

export interface Preview {
  /** The page images, in order. */
  readonly images: Uint8Array[];
  /** The book's page count; null in quick mode. */
  readonly pages: number | null;
}

/** Runs `work` in a fresh directory holding `book.json` and the templates. */
async function inDirectory<T>(
  bookJson: string,
  settings: RenderSettings,
  work: (dir: string, typst: (args: string[]) => Promise<unknown>, sources: Sources) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "pdf-build-"));
  try {
    await writeFile(join(dir, "book.json"), bookJson);
    const sources = {} as Record<(typeof TEMPLATES)[number], string>;
    for (const name of TEMPLATES) {
      sources[name] = await readFile(templatePath(name), "utf8");
      await writeFile(join(dir, name), sources[name]);
    }
    const typst = (args: string[]) =>
      run("typst", [...typstArgs(settings), ...args], {
        cwd: dir,
        maxBuffer: 1 << 24,
        timeout: settings.timeout ?? 0,
        killSignal: "SIGKILL",
        ...(settings.signal ? { signal: settings.signal } : {}),
      });
    return await work(dir, typst, sources);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function pageCount(dir: string, pdf: string): Promise<number> {
  const info = await run("pdfinfo", [pdf], { cwd: dir });
  const pages = Number(/^Pages:\s+(\d+)/m.exec(info.stdout)?.[1]);
  if (!Number.isInteger(pages)) throw new Error(`no page count from pdfinfo: ${info.stdout}`);
  return pages;
}

/** A full build: the interior, the reading PDF and the cover. */
export async function renderFull(bookJson: string, settings: RenderSettings): Promise<Rendered> {
  const book = JSON.parse(bookJson) as Book;
  return inDirectory(bookJson, settings, async (dir, typst, sources) => {
    // The inner margin widens with the page count, and a wider margin can add pages: the interior
    // is set again with the margin its page count asks for, until that margin stops changing
    // (it moves in steps, so it does) or MAX_PASSES is reached. The last pass is the book.
    let extra = 0;
    let used = 0;
    let pages = 0;
    for (let pass = 1; pass <= MAX_PASSES; pass++) {
      used = extra;
      await typst(["--input", `inner-extra=${used}`, "book.typ", "print.pdf"]);
      pages = await pageCount(dir, "print.pdf");
      const next = innerExtra(book.format, pages);
      // The first pass finds how thick the book is; it is set again only if that changes the margin.
      if (next === used) break;
      extra = next;
    }
    // A saddle-stitched book is folded from sheets of 4 pages: blank pages make up the last one.
    const saddle = book.format.binding === "saddle";
    const blank = saddle ? paddedPages(pages) - pages : 0;
    if (blank > 0) {
      await typst([
        "--input",
        `inner-extra=${used}`,
        "--input",
        `blank-pages=${blank}`,
        "book.typ",
        "print.pdf",
      ]);
      pages = await pageCount(dir, "print.pdf");
    }
    let booklets: Uint8Array | null = null;
    if (saddle) {
      const booklet = bookletOf(book.format);
      if (!booklet) throw new Error("no paper two pages fit on side by side");
      await writeFile(join(dir, "sides.json"), JSON.stringify(sheetSides(pages, booklet.sheets)));
      await typst([
        "--input",
        `paper-width=${booklet.width}`,
        "--input",
        `paper-height=${booklet.height}`,
        "booklets.typ",
        "booklets.pdf",
      ]);
      booklets = await readFile(join(dir, "booklets.pdf"));
    }
    await typst([
      "--input",
      `inner-extra=${used}`,
      "--input",
      "reading=true",
      "book.typ",
      "read.pdf",
    ]);
    // A coil or a saddle stitch has no spine: the cover is a plain spread.
    const hasSpine = book.format.binding !== "coil" && book.format.binding !== "saddle";
    const spine = hasSpine ? Math.round(pages * book.format.caliper * 10) / 10 : 0;
    await typst(["--input", `pages=${pages}`, "cover.typ", "cover.pdf"]);
    const renderer = (await run("typst", ["--version"])).stdout.trim().replace(/ \(.*\)$/, "");
    return {
      print: await readFile(join(dir, "print.pdf")),
      cover: await readFile(join(dir, "cover.pdf")),
      read: await readFile(join(dir, "read.pdf")),
      booklets,
      pages,
      spine,
      sources,
      renderer,
      innerMargin: Math.round((book.format.margins.inner + used) * 10) / 10,
    };
  });
}

/**
 * A preview of the one book `bookJson` describes, as page images. With the first page on the
 * left, a blank page is set before it, so the book's pages fall on the sides they would in print,
 * and isn't kept. Quick mode keeps only the first two pages. The inner margin is the settings'
 * own: a preview of one book can't know the whole book's page count.
 */
export async function renderPreview(
  bookJson: string,
  settings: RenderSettings,
  options: { readonly boost: boolean; readonly first: FirstPage },
): Promise<Preview> {
  return inDirectory(bookJson, settings, async (dir, typst) => {
    const offset = options.first === "left" ? 1 : 0;
    const range = options.boost ? `${1 + offset}-${2 + offset}` : `${1 + offset}-`;
    await typst([
      "--input",
      `first=${options.first}`,
      "--format",
      "png",
      "--ppi",
      String(PREVIEW_PPI),
      "--pages",
      range,
      "book.typ",
      "page-{0p}.png",
    ]);
    const names = (await readdir(dir)).filter((n) => /^page-\d+\.png$/.test(n)).sort();
    const images = await Promise.all(names.map((n) => readFile(join(dir, n))));
    return { images, pages: options.boost ? null : images.length };
  });
}
