/**
 * Renders a book description with Typst (book-designer.md §6.6, §8, §9). A full build sets the
 * text to print and to read without page numbers, arranges its pages (a saddle stitch's booklets
 * and blank pages, picture leaves) and stamps the numbers on them, lays them out on the user's
 * sheets (a saddle-stitched book's booklet by booklet, `booklets.pdf`; a book of single leaves with
 * a sheet chosen, the interior itself), and makes the cover, whose spine width comes from the
 * arranged page count; a preview sets one book's pages as images, numbered as it goes. Each render runs in a fresh temporary
 * directory holding only its `book.json` and the templates.
 */

import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  type Arrangement,
  type Book,
  bookletOf,
  EMPTY_ARRANGEMENT,
  type FirstPage,
  innerExtra,
  leafPaper,
  type PageDesign,
  type PageVerses,
  type Plan,
  type PreviewChapters,
  type PrintSettings,
  placeAt,
  planBook,
  type SheetPlace,
  TEMPLATES,
  templatePath,
  withPrint,
} from "@scripturetips/book";
import { borderSvg, type Design, designAssets, isDesign } from "@scripturetips/designer";
import { cropCache, cropPictures, PRINT_PPI, READ_PPI, type Sheet } from "./crop.ts";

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
  /** A saddle-stitched book's text sheets, booklet by booklet (`booklets.typ`); null for others. */
  readonly booklets: Uint8Array | null;
  /** The text as set, without page numbers, to print and to read: for arranging again. */
  readonly text: Uint8Array;
  readonly textRead: Uint8Array;
  /** The text's page map (`pages.json`, packages/book `PageVerses`). */
  readonly pageMap: string;
  /** The arranged book's pages: picture and blank pages (a saddle stitch's) included. */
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
  /** The chapters each image shows, in part or whole (`PreviewChapters`). */
  readonly chapters: PreviewChapters;
}

/**
 * Each page's verse at its head and at its foot, as the running head reads them (book.typ
 * `current`, `<page-verses>`, `<page-end>`): `[page, head, foot]`, a verse `{book, cv}` or none.
 */
const PAGE_VERSES = `{
  let v = state("verse", none)
  let ends = (:)
  for m in query(<page-end>) { ends.insert(str(m.value), m.location()) }
  query(<page-verses>).map(m => {
    let p = m.location().page()
    let e = ends.at(str(p), default: none)
    (p, v.at(m.location()), if e != none { v.at(e) })
  })
}`;

/**
 * A Typst run killed without a word of its own (`SIGKILL`) says why it may have been: the kernel
 * stops it when the container's memory runs out (`PDF_WORKER_MEMORY`), and the worker past
 * `TYPST_TIMEOUT_SECONDS`.
 */
function killed(e: unknown, settings: RenderSettings): unknown {
  const err = e as { signal?: string | null; message?: string };
  if (err?.signal !== "SIGKILL" || settings.signal?.aborted) return e;
  const limit = settings.timeout ? `, or it ran past ${settings.timeout / 1000} s` : "";
  return new Error(
    `${err.message?.trim() ?? "typst"}\nTypst was killed: it ran out of memory (raise PDF_WORKER_MEMORY)${limit}.`,
  );
}

type Verse = { readonly cv: string } | null;
const chapterOf = (v: Verse) => (v ? Number(v.cv.split(":")[0]) : null);

/**
 * The chapters on each image: from the one whose verse runs onto the page (the page's first, when
 * none does) to the one at its foot. Images are numbered from 1, the book's first page whichever
 * side it's on.
 */
export function chaptersOn(
  pages: readonly (readonly [number, Verse, Verse])[],
  images: number,
  offset: number,
): PreviewChapters {
  const byPage = new Map(pages.map(([p, head, foot]) => [p, [head, foot] as const]));
  return Array.from({ length: images }, (_, i) => {
    const [head, foot] = byPage.get(i + 1 + offset) ?? [null, null];
    const last = chapterOf(foot ?? head);
    if (last === null) return null;
    return [chapterOf(head) ?? 1, last] as const;
  });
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
    const typst = async (args: string[]) => {
      const out = await run("typst", [...typstArgs(settings), ...args], {
        cwd: dir,
        maxBuffer: 1 << 24,
        timeout: settings.timeout ?? 0,
        killSignal: "SIGKILL",
        ...(settings.signal ? { signal: settings.signal } : {}),
      }).catch((e: unknown) => {
        throw killed(e, settings);
      });
      // A layout that didn't settle can leave the page map (pages.json) wrong: say so in the log.
      if (out.stderr.includes("did not converge"))
        console.warn(`typst ${args.join(" ")}: the layout did not converge\n${out.stderr}`);
      return out;
    };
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

/**
 * The text's page map (book-designer.md §6.6): the `pages.json` book.typ attaches to a text PDF
 * set with `stamp=true`.
 */
async function pageMap(dir: string, pdf: string): Promise<PageVerses[]> {
  await run("pdfdetach", ["-savefile", "pages.json", "-o", "pages.json", pdf], { cwd: dir });
  return JSON.parse(await readFile(join(dir, "pages.json"), "utf8")) as PageVerses[];
}

/** A document's bytes, for a picture page to place. */
export interface ArrangedDocument {
  readonly bytes: Uint8Array;
  readonly type: "pdf" | "png" | "jpeg";
  readonly pages: number;
  readonly credit?: string;
}

/** The file name a document is written to in the work directory: the ID is a UUID. */
export const documentFile = (id: string, type: ArrangedDocument["type"]) =>
  `doc-${id}.${type === "jpeg" ? "jpg" : type}`;

/** The file of a placed document and the page of it used; no file where none is chosen or it's gone. */
function placed(
  documents: Readonly<Record<string, ArrangedDocument>>,
  id: string | null,
  documentPage: number,
) {
  const doc = id ? documents[id] : undefined;
  return {
    file: id && doc ? documentFile(id, doc.type) : null,
    page: Math.min(documentPage, doc?.pages ?? 1),
  };
}

/**
 * A design of layers for stamp.typ, in order (back to front): its pictures' files named, and each
 * border drawn as the designer draws it (`borderSvg`) for a canvas `canvas` mm across.
 */
function layersOf(
  design: Design,
  documents: Readonly<Record<string, ArrangedDocument>>,
  canvas: { readonly width: number; readonly height: number },
) {
  return {
    layers: design.layers.map((l) => {
      if (l.type === "text") return l;
      if (l.type === "border") {
        const { type, box, rotation } = l;
        const svg = borderSvg(l, box.w * canvas.width, box.h * canvas.height, 25.4 / 72);
        return { type, box, svg, ...(rotation ? { rotation } : {}) };
      }
      const { type, box, fit, zoom, focus, rotation, stretch } = l;
      return {
        type,
        box,
        ...placed(documents, l.asset, l.assetPage),
        fit,
        zoom,
        focus,
        ...(rotation ? { rotation } : {}),
        ...(stretch ? { stretch } : {}),
      };
    }),
  };
}

/** The credit lines a page's pictures ask for, each once. */
function creditsOf(design: PageDesign, documents: Readonly<Record<string, ArrangedDocument>>) {
  const ids = isDesign(design) ? designAssets(design) : [design.document];
  return [...new Set(ids.flatMap((id) => (id ? (documents[id]?.credit ?? []) : [])))];
}

/** A design of one page for stamp.typ, `half` of a spread's canvas or the whole of its own. */
function drawn(
  design: PageDesign,
  half: "left" | "right" | null,
  documents: Readonly<Record<string, ArrangedDocument>>,
  bleed: number,
  trim: { readonly width: number; readonly height: number },
) {
  // A spread's credit is printed once, on its right-hand page.
  const credits = half === "left" ? [] : creditsOf(design, documents);
  const printed = credits.length > 0 ? { credits } : {};
  // A spread's canvas is both pages and their inner bleeds (stamp.typ `canvas-of`).
  const canvas = half ? { width: 2 * trim.width + 2 * bleed, height: trim.height } : trim;
  if (isDesign(design))
    return {
      ...layersOf(design, documents, canvas),
      ...(half ? { spread: { half, bleed } } : {}),
      ...printed,
    };
  return {
    ...printed,
    ...placed(documents, design.document, design.documentPage),
    fit: design.fit,
    area: design.area,
    caption: design.caption,
  };
}

/**
 * A picture page's design for stamp.typ (data in stamp.json, never Typst source): its layers,
 * or for a design of one document the file to place, how it fits, where, and its caption. Null
 * where there's no design; a document that's gone is not drawn.
 */
function designOf(
  arrangement: Arrangement,
  documents: Readonly<Record<string, ArrangedDocument>>,
  page: { readonly insert: string; readonly page: number },
  bleed: number,
  trim: { readonly width: number; readonly height: number },
) {
  const insert = arrangement.inserts.find((i) => i.id === page.insert);
  const spreads = new Set(insert?.spreads ?? []);
  // The page after a spread shows its right half (designer.md §5.1), wherever it now falls.
  const half = spreads.has(page.page) ? "left" : spreads.has(page.page - 1) ? "right" : null;
  const design = insert?.designs?.[String(half === "right" ? page.page - 1 : page.page)];
  return design ? drawn(design, half, documents, bleed, trim) : null;
}

/**
 * The arranged print's pages for stamp.typ: the plan's, each text page numbered only where the
 * text has a running head (not the title or credits), with the books it opens.
 */
export function stampPages(
  plan: Plan,
  map: readonly PageVerses[],
  arrangement: Arrangement = EMPTY_ARRANGEMENT,
  documents: Readonly<Record<string, ArrangedDocument>> = {},
  bleed = 0,
  /** The trimmed page, in mm: a border's thickness is drawn against it. */
  trim: { readonly width: number; readonly height: number } = { width: 148, height: 210 },
) {
  return plan.pages.map((p) => {
    if (p.kind === "picture")
      return { ...p, design: designOf(arrangement, documents, p, bleed, trim) };
    if (p.kind === "back") {
      const design = arrangement.inserts.find((i) => i.id === p.insert)?.back;
      return { ...p, design: design ? drawn(design, null, documents, bleed, trim) : null };
    }
    if (p.kind !== "text") return p;
    const page = map[p.text - 1];
    return { ...p, number: page?.numbered ? p.number : null, books: page?.books ?? [] };
  });
}

/** A thumbnail's width in pixels: three to each of a card's. */
const THUMBNAIL_WIDTH = 240;

/** One picture or `back` page's design as a small PNG, trimmed (no bleed). */
export async function renderThumbnail(
  bookJson: string,
  settings: RenderSettings,
  options: {
    readonly arrangement: Arrangement;
    readonly insert: string;
    readonly page: number | "back";
    readonly print: PrintSettings;
    readonly documents: Readonly<Record<string, ArrangedDocument>>;
  },
): Promise<Uint8Array> {
  const described = JSON.parse(bookJson) as Book;
  const book: Book = { ...described, format: withPrint(described.format, options.print) };
  const { width, height, bleed } = book.format;
  return inDirectory(JSON.stringify(book), settings, async (dir, typst) => {
    for (const [id, doc] of Object.entries(options.documents))
      await writeFile(join(dir, documentFile(id, doc.type)), doc.bytes);
    const target =
      options.page === "back"
        ? ({ kind: "back", insert: options.insert } as const)
        : ({ kind: "picture", insert: options.insert, page: options.page } as const);
    const pages = stampPages(
      { pages: [target] } as unknown as Plan,
      [],
      options.arrangement,
      options.documents,
      bleed,
      book.format,
    );
    const ppi = Math.ceil(THUMBNAIL_WIDTH / (width / 25.4));
    const cropped = await cropPictures(pages, dir, { width, height, bleed: 0 }, ppi, cropCache());
    await writeFile(join(dir, "stamp.json"), JSON.stringify({ pages: cropped }));
    await typst([
      "--input",
      "source=unused.pdf",
      "--input",
      "reading=true",
      "--format",
      "png",
      "--ppi",
      String(ppi),
      "stamp.typ",
      "thumbnail.png",
    ]);
    return readFile(join(dir, "thumbnail.png"));
  });
}

/**
 * A full build: the text set once to print and once to read, without page numbers (book.typ,
 * `stamp=true`), then arranged (book-designer.md §6.6: with the default arrangement, no picture
 * leaves) and numbered (stamp.typ): the interior, the reading PDF, a saddle-stitched book's
 * sheets, and the cover, whose spine width comes from the arranged page count. The unnumbered
 * text PDFs and their page map are kept, for arranging again.
 */
export async function renderFull(
  bookJson: string,
  settings: RenderSettings,
  arrangement: Arrangement = EMPTY_ARRANGEMENT,
): Promise<Rendered> {
  const book = JSON.parse(bookJson) as Book;
  return inDirectory(bookJson, settings, async (dir, typst, sources) => {
    // The inner margin widens with the page count, and a wider margin can add pages: the interior
    // is set again with the margin its page count asks for, until that margin stops changing
    // (it moves in steps, so it does) or MAX_PASSES is reached. The last pass is the book.
    let extra = 0;
    let used = 0;
    let textPages = 0;
    for (let pass = 1; pass <= MAX_PASSES; pass++) {
      used = extra;
      await typst([
        "--input",
        `inner-extra=${used}`,
        "--input",
        "stamp=true",
        "book.typ",
        "text.pdf",
      ]);
      textPages = await pageCount(dir, "text.pdf");
      const next = innerExtra(book.format, textPages);
      // The first pass finds how thick the book is; it is set again only if that changes the margin.
      if (next === used) break;
      extra = next;
    }
    await typst([
      "--input",
      `inner-extra=${used}`,
      "--input",
      "stamp=true",
      "--input",
      "reading=true",
      "book.typ",
      "text-read.pdf",
    ]);
    // The reading PDF is arranged by the print's plan: its text must break into the same pages
    // (the same text width, the margins only evened out).
    const readPages = await pageCount(dir, "text-read.pdf");
    if (readPages !== textPages)
      throw new Error(`the reading text has ${readPages} pages, the print ${textPages}`);
    const map = await pageMap(dir, "text.pdf");
    const arranged = await arrangeIn(dir, typst, book, {
      textPages,
      extra: used,
      map,
      arrangement,
      documents: {},
    });
    const renderer = (await run("typst", ["--version"])).stdout.trim().replace(/ \(.*\)$/, "");
    return {
      ...arranged,
      text: await readFile(join(dir, "text.pdf")),
      textRead: await readFile(join(dir, "text-read.pdf")),
      pageMap: JSON.stringify(map),
      sources,
      renderer,
      innerMargin: Math.round((book.format.margins.inner + used) * 10) / 10,
    };
  });
}

/**
 * booklets.typ's arguments for a sheet of paper, where the pages go on it, and the printer
 * compensation.
 */
function onSheet(
  paper: { readonly width: number; readonly height: number },
  sheet: { readonly at?: SheetPlace; readonly offsetX?: number; readonly offsetY?: number },
): string[] {
  const { x, y } = placeAt(sheet.at);
  const inputs = {
    "paper-width": paper.width,
    "paper-height": paper.height,
    "at-x": x,
    "at-y": y,
    "shift-x": sheet.offsetX ?? 0,
    "shift-y": sheet.offsetY ?? 0,
  };
  return Object.entries(inputs).flatMap(([name, v]) => ["--input", `${name}=${v}`]);
}

/** The arranged print: what arranging the set text makes (book-designer.md §6.6). */
export interface Arranged {
  readonly print: Uint8Array;
  readonly cover: Uint8Array;
  readonly read: Uint8Array;
  readonly booklets: Uint8Array | null;
  /** The arranged book's pages: picture and blank pages (a saddle stitch's) included. */
  readonly pages: number;
  /** In mm. */
  readonly spine: number;
}

/**
 * Arranges the text set in `dir` (`text.pdf`, `text-read.pdf`, unnumbered) by the arrangement
 * and stamps the page numbers on it (stamp.typ): the interior, the reading PDF, a saddle-stitched
 * book's sheets, and the cover, whose spine width comes from the arranged page count.
 */
async function arrangeIn(
  dir: string,
  typst: (args: string[]) => Promise<unknown>,
  book: Book,
  text: {
    readonly textPages: number;
    /** The mm the inner margin was widened by when the text was set. */
    readonly extra: number;
    readonly map: readonly PageVerses[];
    readonly arrangement: Arrangement;
    readonly documents: Readonly<Record<string, ArrangedDocument>>;
    /** The mirrored texts are in `dir` (`text-mirror.pdf`, `text-read-mirror.pdf`). */
    readonly mirrored?: boolean;
  },
): Promise<Arranged> {
  const saddle = book.format.binding === "saddle";
  const booklet = saddle ? bookletOf(book.format) : null;
  if (saddle && !booklet) throw new Error("no paper two pages fit on side by side");
  const plan = planBook({
    binding: book.format.binding,
    textPages: text.textPages,
    sheets: booklet?.sheets ?? 1,
    arrangement: text.arrangement,
  });
  const mirrors = plan.pages.some((p) => p.kind === "text" && p.mirrored);
  if (mirrors && !text.mirrored) throw new Error("mirror-missing");
  const mirror = (file: string) => (mirrors ? ["--input", `mirror=${file}`] : []);
  for (const [id, doc] of Object.entries(text.documents))
    await writeFile(join(dir, documentFile(id, doc.type)), doc.bytes);
  const pages = stampPages(
    plan,
    text.map,
    text.arrangement,
    text.documents,
    book.format.bleed,
    book.format,
  );
  // Each PDF's pictures cut down to what its pages show of them, at its resolution: the print's
  // pages have a bleed, the reading PDF's don't.
  const { width, height, bleed } = book.format;
  const cache = cropCache();
  const stamp = async (sheet: Sheet, ppi: number) =>
    writeFile(
      join(dir, "stamp.json"),
      JSON.stringify({ pages: await cropPictures(pages, dir, sheet, ppi, cache) }),
    );
  const margin = ["--input", `inner-extra=${text.extra}`];
  await stamp({ width, height, bleed }, PRINT_PPI);
  // With a sheet chosen for a book of single leaves, the interior is its pages laid on the sheets.
  const leaf = saddle ? undefined : book.format.sheet;
  const stamped = leaf ? "leaves.pdf" : "print.pdf";
  await typst([
    ...margin,
    "--input",
    "source=text.pdf",
    ...mirror("text-mirror.pdf"),
    "stamp.typ",
    stamped,
  ]);
  await stamp({ width, height, bleed: 0 }, READ_PPI);
  await typst([
    ...margin,
    "--input",
    "source=text-read.pdf",
    ...mirror("text-read-mirror.pdf"),
    "--input",
    "reading=true",
    "stamp.typ",
    "read.pdf",
  ]);
  const count = plan.pages.length;
  if (leaf) {
    const paper = leafPaper(book.format, leaf);
    await typst([
      "--input",
      "leaves=true",
      "--input",
      `source=${stamped}`,
      "--input",
      `pages=${count}`,
      ...onSheet(paper, leaf),
      "booklets.typ",
      "print.pdf",
    ]);
  }
  let booklets: Uint8Array | null = null;
  if (booklet) {
    // The text's sheets, booklet by booklet; picture sheets are printed on their own paper.
    const sides = plan.booklets.flatMap((b) =>
      b.sheets
        .filter((s) => s.sheet.kind === "text")
        .flatMap((s) => [
          { left: s.front.left + 1, right: s.front.right + 1 },
          { left: s.back.left + 1, right: s.back.right + 1 },
        ]),
    );
    await writeFile(join(dir, "sides.json"), JSON.stringify(sides));
    await typst([...onSheet(booklet, booklet), "booklets.typ", "booklets.pdf"]);
    booklets = await readFile(join(dir, "booklets.pdf"));
  }
  // A coil or a saddle stitch has no spine: the cover is a plain spread.
  const hasSpine = book.format.binding !== "coil" && book.format.binding !== "saddle";
  const spine = hasSpine ? Math.round(count * book.format.caliper * 10) / 10 : 0;
  await typst(["--input", `pages=${count}`, "cover.typ", "cover.pdf"]);
  return {
    print: await readFile(join(dir, "print.pdf")),
    cover: await readFile(join(dir, "cover.pdf")),
    read: await readFile(join(dir, "read.pdf")),
    booklets,
    pages: count,
    spine,
  };
}

/**
 * A built release's print arranged again (book-designer.md §6.6): its text as the full build
 * set it, unnumbered, with its page map, arranged by `arrangement` and numbered. Its text was set
 * with the inner margin widened by `extra` mm, which the stamped numbers must match.
 */
export async function renderArranged(
  bookJson: string,
  text: {
    readonly text: Uint8Array;
    readonly textRead: Uint8Array;
    readonly pageMap: string;
    /** The mirrored texts (`renderMirror`), for an arrangement that moves pages across. */
    readonly mirrored?: Mirrored | null;
  },
  settings: RenderSettings,
  arrangement: Arrangement,
  extra: number,
  print: PrintSettings,
  documents: Readonly<Record<string, ArrangedDocument>> = {},
): Promise<Arranged> {
  // The print settings now, over the format the text was described with: they change the sheets
  // and the cover (cover.typ reads book.json), not the text.
  const described = JSON.parse(bookJson) as Book;
  const book: Book = { ...described, format: withPrint(described.format, print) };
  bookJson = JSON.stringify(book);
  return inDirectory(bookJson, settings, async (dir, typst) => {
    await writeFile(join(dir, "text.pdf"), text.text);
    await writeFile(join(dir, "text-read.pdf"), text.textRead);
    if (text.mirrored) {
      await writeFile(join(dir, "text-mirror.pdf"), text.mirrored.text);
      await writeFile(join(dir, "text-read-mirror.pdf"), text.mirrored.textRead);
    }
    const map = JSON.parse(text.pageMap) as PageVerses[];
    const textPages = await pageCount(dir, "text.pdf");
    if (textPages !== map.length)
      throw new Error(`the text has ${textPages} pages, its page map ${map.length}`);
    return arrangeIn(dir, typst, book, {
      textPages,
      extra,
      map,
      arrangement,
      documents,
      mirrored: !!text.mirrored,
    });
  });
}

/** The text set with every page on the other side, each PDF with a blank page first. */
export interface Mirrored {
  readonly text: Uint8Array;
  readonly textRead: Uint8Array;
}

/**
 * Sets a built text again with every page on the other side (book-designer.md §6.6): book.typ's
 * `first=left` puts a blank page first, so each page falls on the opposite side, its margins,
 * running head and notes with it. It must break into the very pages the build's did (`pageMap`):
 * otherwise an error, never a text that would drop or repeat words where pages are taken from it.
 */
export async function renderMirror(
  bookJson: string,
  pageMapJson: string,
  settings: RenderSettings,
  extra: number,
): Promise<Mirrored> {
  const built = JSON.parse(pageMapJson) as PageVerses[];
  return inDirectory(bookJson, settings, async (dir, typst) => {
    const set = async (file: string, ...inputs: string[]) => {
      await typst([
        "--input",
        `inner-extra=${extra}`,
        "--input",
        "stamp=true",
        "--input",
        "first=left",
        ...inputs,
        "book.typ",
        file,
      ]);
      const pages = (await pageCount(dir, file)) - 1;
      if (pages !== built.length)
        throw new Error(`mirror-differs: ${file} has ${pages} pages, the build ${built.length}`);
    };
    await set("text-mirror.pdf");
    const map = (await pageMap(dir, "text-mirror.pdf")).slice(1);
    const differs = map.findIndex((p, i) => JSON.stringify(p) !== JSON.stringify(built[i]));
    if (differs >= 0) throw new Error(`mirror-differs: page ${differs + 1}`);
    await set("text-read-mirror.pdf", "--input", "reading=true");
    return {
      text: await readFile(join(dir, "text-mirror.pdf")),
      textRead: await readFile(join(dir, "text-read-mirror.pdf")),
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
    // The chapters on each page, read from a second layout beside the images' (the images can't
    // carry them): a Psalms takes some 3 s against 5 s for its images.
    const [, verses] = await Promise.all([
      typst([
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
      ]),
      run(
        "typst",
        [
          "eval",
          ...typstArgs(settings).slice(1),
          "--input",
          `first=${options.first}`,
          "--in",
          "book.typ",
          PAGE_VERSES,
        ],
        {
          cwd: dir,
          maxBuffer: 1 << 24,
          timeout: settings.timeout ?? 0,
          killSignal: "SIGKILL",
          ...(settings.signal ? { signal: settings.signal } : {}),
        },
      ),
    ]);
    const names = (await readdir(dir)).filter((n) => /^page-\d+\.png$/.test(n)).sort();
    const images = await Promise.all(names.map((n) => readFile(join(dir, n))));
    const pages = JSON.parse(verses.stdout) as [number, Verse, Verse][];
    return {
      images,
      pages: options.boost ? null : images.length,
      chapters: chaptersOn(pages, images.length, offset),
    };
  });
}
