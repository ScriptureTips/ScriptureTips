/**
 * Renders a book description to PDF with Typst (book-designer.md §9): the interior first, then
 * the cover, whose spine width comes from the interior's page count. Each build runs in a fresh
 * temporary directory holding only its `book.json` and the templates.
 */

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { type Book, innerExtra, TEMPLATES, templatePath } from "@scripturetips/book";

const run = promisify(execFile);

export interface Rendered {
  readonly book: Uint8Array;
  readonly cover: Uint8Array;
  readonly pages: number;
  /** In mm. */
  readonly spine: number;
  /** The templates as compiled, to store with the build. */
  readonly sources: Sources;
  /** The renderer and its version, as `typst --version` says ("typst 0.15.1"). */
  readonly renderer: string;
  /** The inner margin the book was set with, in mm: the format's, widened for the page count. */
  readonly innerMargin: number;
}

/** The most times the interior is set to find an inner margin that suits its page count. */
export const MAX_PASSES = 3;

export type Sources = Readonly<Record<(typeof TEMPLATES)[number], string>>;

export interface RenderSettings {
  /** Where the fonts are (`FONT_PATH`); only these are used, never the system's. */
  readonly fontPath: string;
}

/**
 * Renders `bookJson`. `stored` are the Typst sources a build was first compiled from: a rerun
 * passes them, so it compiles what that build compiled, not the templates as they are now.
 */
export async function render(
  bookJson: string,
  settings: RenderSettings,
  stored?: Sources,
): Promise<Rendered> {
  const book = JSON.parse(bookJson) as Book;
  const dir = await mkdtemp(join(tmpdir(), "pdf-build-"));
  try {
    await writeFile(join(dir, "book.json"), bookJson);
    const sources = {} as Record<(typeof TEMPLATES)[number], string>;
    for (const name of TEMPLATES) {
      sources[name] = stored?.[name] ?? (await readFile(templatePath(name), "utf8"));
      await writeFile(join(dir, name), sources[name]);
    }
    const typst = (args: string[]) =>
      run(
        "typst",
        ["compile", "--font-path", settings.fontPath, "--ignore-system-fonts", ...args],
        { cwd: dir, maxBuffer: 1 << 24 },
      );
    // The inner margin widens with the page count, and a wider margin can add pages: the interior
    // is set again with the margin its page count asks for, until that margin stops changing
    // (it moves in steps, so it does) or MAX_PASSES is reached. The last pass is the book.
    let extra = 0;
    let used = 0;
    let pages = 0;
    for (let pass = 1; pass <= MAX_PASSES; pass++) {
      used = extra;
      await typst(["--input", `inner-extra=${used}`, "book.typ", "book.pdf"]);
      const info = await run("pdfinfo", ["book.pdf"], { cwd: dir });
      pages = Number(/^Pages:\s+(\d+)/m.exec(info.stdout)?.[1]);
      if (!Number.isInteger(pages)) throw new Error(`no page count from pdfinfo: ${info.stdout}`);
      const next = innerExtra(book.format, pages);
      // The first pass finds how thick the book is; it is set again only if that changes the margin.
      if (next === used) break;
      extra = next;
    }
    // A coil or a saddle stitch has no spine: the cover is a plain spread.
    const hasSpine = book.format.binding !== "coil" && book.format.binding !== "saddle";
    const spine = hasSpine ? Math.round(pages * book.format.caliper * 10) / 10 : 0;
    await typst(["--input", `pages=${pages}`, "cover.typ", "cover.pdf"]);
    const renderer = (await run("typst", ["--version"])).stdout.trim().replace(/ \(.*\)$/, "");
    return {
      book: await readFile(join(dir, "book.pdf")),
      cover: await readFile(join(dir, "cover.pdf")),
      pages,
      spine,
      sources,
      renderer,
      innerMargin: Math.round((book.format.margins.inner + used) * 10) / 10,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
