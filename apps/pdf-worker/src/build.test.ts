import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  BUILD_FILES,
  buildPrefix,
  DEFAULT_FORMAT,
  describeCompilation,
  FLIP_BLOCK,
  type Format,
  flipImage,
  innerExtra,
  PREVIEW_CHAPTERS,
  type PreviewJob,
  previewImage,
  previewPrefix,
  printOf,
} from "@scripturetips/book";
import { memoryStore } from "@scripturetips/storage";
import { describe, expect, it, vi } from "vitest";
import { buildArranged, buildFlip, buildFull, buildMirror, buildPreview } from "./build.ts";
import { buildDocumentPage } from "./document.ts";

const formatOf = (changes: Partial<Format>): Format => ({ ...DEFAULT_FORMAT, ...changes });

const fontPath = process.env["FONT_PATH"] ?? "/fonts";

const run = promisify(execFile);
const PT = 72 / 25.4;

/** A stored PDF's page size in mm, as pdfinfo reports it: what the printer gets, not the settings. */
async function pageSize(bytes: Uint8Array): Promise<{ width: number; height: number }> {
  const dir = await mkdtemp(join(tmpdir(), "pdf-size-"));
  try {
    await writeFile(join(dir, "x.pdf"), bytes);
    const out = (await run("pdfinfo", [join(dir, "x.pdf")])).stdout;
    const m = /Page size:\s+([\d.]+) x ([\d.]+) pts/.exec(out);
    return { width: Number(m?.[1]) / PT, height: Number(m?.[2]) / PT };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** What pdfinfo says of a PDF. */
async function pdfInfo(bytes: Uint8Array): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pdf-info-"));
  try {
    await writeFile(join(dir, "x.pdf"), bytes);
    return (await run("pdfinfo", [join(dir, "x.pdf")])).stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A PDF's bookmarks (its outline), as pdftohtml lists them. */
async function bookmarks(bytes: Uint8Array): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pdf-outline-"));
  try {
    await writeFile(join(dir, "x.pdf"), bytes);
    const xml = (await run("pdftohtml", ["-xml", "-i", "-q", "-stdout", join(dir, "x.pdf")]))
      .stdout;
    return /<outline>[\s\S]*<\/outline>/.exec(xml)?.[0] ?? "";
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A PNG's width and height in pixels, from its header. */
function imageSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** A PDF page's text, laid out as printed. */
/** The words on a PDF's page with their boxes, in mm from the page's top left (pdftotext -bbox). */
async function wordBoxes(
  bytes: Uint8Array,
  page: number,
): Promise<{ text: string; left: number; right: number; top: number; bottom: number }[]> {
  const dir = await mkdtemp(join(tmpdir(), "pdf-words-"));
  try {
    await writeFile(join(dir, "x.pdf"), bytes);
    const { stdout } = await run("pdftotext", [
      "-bbox",
      "-f",
      String(page),
      "-l",
      String(page),
      join(dir, "x.pdf"),
      "-",
    ]);
    return [
      ...stdout.matchAll(
        /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g,
      ),
    ].map((m) => ({
      text: m[5] ?? "",
      left: Number(m[1]) / PT,
      top: Number(m[2]) / PT,
      right: Number(m[3]) / PT,
      bottom: Number(m[4]) / PT,
    }));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function pageText(bytes: Uint8Array, page: number): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pdf-text-"));
  try {
    await writeFile(join(dir, "x.pdf"), bytes);
    return (
      await run("pdftotext", [
        "-layout",
        "-f",
        String(page),
        "-l",
        String(page),
        join(dir, "x.pdf"),
        "-",
      ])
    ).stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Builds a description in a memory store, and gives the store, the result and the print PDF. */
async function made(id: string, book: ReturnType<typeof describeCompilation>) {
  const store = memoryStore();
  const prefix = buildPrefix(id);
  await store.put(`${prefix}book.json`, JSON.stringify(book), BUILD_FILES["book.json"]);
  const result = await buildFull({ releaseId: id }, store, { fontPath });
  const file = async (name: string) =>
    (await store.get(`${prefix}${name}`))?.body ?? new Uint8Array();
  return { store, result, pdf: await file("print.pdf"), read: await file("read.pdf") };
}

/** Previews a description of one book, and gives the result and the page images. */
async function previewed(
  book: ReturnType<typeof describeCompilation>,
  options: Omit<PreviewJob, "releaseId" | "book">,
) {
  const store = memoryStore();
  const job: PreviewJob = { releaseId: "p", book: "Ruth", ...options };
  const prefix = previewPrefix(job);
  await store.put(`${prefix}book.json`, JSON.stringify(book), BUILD_FILES["book.json"]);
  const result = await buildPreview(job, store, { fontPath });
  const images = await Promise.all(
    Array.from(
      { length: result.images },
      async (_, i) =>
        (await store.get(`${prefix}${previewImage(i + 1)}`))?.body ?? new Uint8Array(),
    ),
  );
  return { store, result, images, prefix, job };
}

const describeRuth = (format?: Parameters<typeof describeCompilation>[0]["format"]) =>
  describeCompilation({
    ...ruthInput,
    ...(format ? { format } : {}),
  });

const ruthInput: Parameters<typeof describeCompilation>[0] = {
  title: "Ruth",
  subtitle: "A test build",
  books: [
    {
      osis: "Ruth",
      chapters: [1, 2].map((chapter) => ({
        chapter,
        verses: Array.from({ length: 22 }, (_, i) => ({
          chapter,
          verse: i + 1,
          to: null,
          published: null,
          headings: [],
          content: [
            "In the days when the judges ruled there was a famine in the land, and a man went to sojourn. ",
          ],
          notes: i === 3 ? [{ position: 0, body: ["Or “lived as a foreigner”"] }] : [],
          source: "leb",
        })),
      })),
    },
  ],
  attributions: [
    { source: "leb", abbreviation: "LEB", designation: "LEB", statement: "From the LEB." },
  ],
};
const ruth = describeRuth();

describe("a full PDF build (book-designer.md §6.1, §8, §9)", () => {
  it("renders the stored book.json, and stores the three PDFs and the Typst sources beside it", async () => {
    const { store, result } = await made("b1", ruth);
    const prefix = buildPrefix("b1");

    expect(result.pages).toBeGreaterThanOrEqual(3);
    expect(result.spine).toBeCloseTo(result.pages * ruth.format.caliper, 1);
    // Every file but a saddle-stitched book's sheets.
    expect((await store.list(prefix)).map((k) => k.slice(prefix.length))).toEqual(
      Object.keys(BUILD_FILES)
        // The mirrored texts are made behind the build (`buildMirror`).
        .filter((n) => n !== "booklets.pdf" && !n.endsWith("-mirror.pdf"))
        .sort(),
    );
    for (const name of ["print.pdf", "cover.pdf", "read.pdf"]) {
      const pdf = await store.get(`${prefix}${name}`);
      expect(pdf?.contentType).toBe("application/pdf");
      expect(new TextDecoder().decode(pdf?.body.slice(0, 5))).toBe("%PDF-");
    }
    const source = new TextDecoder().decode((await store.get(`${prefix}book.typ`))?.body);
    expect(source).toContain('#import "page.typ"');
    // The page both book.typ and stamp.typ set reads book.json.
    const page = new TextDecoder().decode((await store.get(`${prefix}page.typ`))?.body);
    expect(page).toContain('json("book.json")');
  }, 60_000);

  it("stamps the page numbers on the arranged print where they're chosen, and keeps the unnumbered text and its verses (book-designer.md §6.6)", async () => {
    const { store, pdf } = await made(
      "numbers",
      describeRuth(formatOf({ numbers: "bottom-center" })),
    );
    const prefix = buildPrefix("numbers");
    const map = JSON.parse(
      new TextDecoder().decode((await store.get(`${prefix}pages.json`))?.body),
    ) as { first: string | null; last: string | null; numbered: boolean; books: string[] }[];
    // The title and credits pages aren't numbered; Ruth's first page opens the book.
    const first = map.findIndex((p) => p.numbered);
    expect(first).toBeGreaterThan(0);
    expect(map[first]?.books).toEqual(["Ruth"]);
    // It starts at the book's first verse, though it runs on into another chapter.
    expect(map[first]?.first).toBe("Ruth 1:1");
    expect(map[first]?.last).not.toMatch(/^Ruth 1:/);
    expect(map.at(-1)?.last).toBe("Ruth 2:22");
    // The number is the page's last line, at the bottom; the unnumbered text has none.
    const lines = (t: string) => t.split("\n").filter((l) => l.trim() !== "");
    expect(
      lines(await pageText(pdf, first + 1))
        .at(-1)
        ?.trim(),
    ).toBe(String(first + 1));
    const text = (await store.get(`${prefix}text.pdf`))?.body ?? new Uint8Array();
    expect(
      lines(await pageText(text, first + 1))
        .at(-1)
        ?.trim(),
    ).not.toBe(String(first + 1));
    expect(lines(await pageText(pdf, 1)).join(" ")).not.toMatch(/\b1\b/);
  }, 60_000);

  it("leaves the running head off a book's opening page, and puts it on the pages after", async () => {
    // A small page, so Ruth runs on past its opening page.
    const { store } = await made("opening", describeRuth(formatOf({ width: 105, height: 148 })));
    const prefix = buildPrefix("opening");
    const map = JSON.parse(
      new TextDecoder().decode((await store.get(`${prefix}pages.json`))?.body),
    ) as { numbered: boolean; books: string[] }[];
    const opening = map.findIndex((p) => p.books.includes("Ruth"));
    const text = (await store.get(`${prefix}text.pdf`))?.body ?? new Uint8Array();
    const head = /Ruth \d+:\d+/;
    expect(await pageText(text, opening + 1)).not.toMatch(head);
    expect(await pageText(text, opening + 2)).toMatch(head);
    // Still a scripture page: numbered when stamped, and its verses kept for anchors.
    expect(map[opening]?.numbered).toBe(true);
  }, 60_000);

  it("ends a book with its two columns of equal height", async () => {
    const format = formatOf({ width: 105, height: 148 });
    // Ruth with its only footnote in chapter 1, well before its last page.
    const early = (chapters: (typeof ruthInput.books)[number]["chapters"]) =>
      chapters.map((c) =>
        c.chapter === 1
          ? c
          : { ...c, verses: c.verses.map((v) => ({ ...v, notes: [] as typeof v.notes })) },
      );
    const book = describeCompilation({
      ...ruthInput,
      format,
      books: ruthInput.books.map((b) => ({ ...b, chapters: early(b.chapters) })),
    });
    const { store } = await made("balance", book);
    const prefix = buildPrefix("balance");
    const text = (await store.get(`${prefix}text.pdf`))?.body ?? new Uint8Array();
    const map = JSON.parse(
      new TextDecoder().decode((await store.get(`${prefix}pages.json`))?.body),
    ) as { last: string | null }[];
    // Ruth's last page: a page or so of text past its opening page, not the blank ones after it.
    const page = map.findIndex((p) => p.last === "Ruth 2:22") + 1;
    expect(page).toBeGreaterThan(map.findIndex((p) => p.last !== null) + 1);
    // The words below the running head, in each column: where each column's text ends, in mm.
    const words = await wordBoxes(text, page);
    const mid = (format.width + 2 * format.bleed) / 2;
    const body = words.filter((w) => w.top > format.margins.top + format.bleed);
    const end = (column: typeof body) => Math.max(...column.map((w) => w.bottom));
    const left = end(body.filter((w) => w.right < mid));
    const right = end(body.filter((w) => w.left > mid));
    // Within a couple of lines (a line is 4–5 mm here: the columns are balanced to within the
    // spare the float leaves so the text can't spill), and well short of the page's foot.
    expect(right).toBeGreaterThan(0);
    expect(Math.abs(left - right)).toBeLessThan(12);
    expect(left).toBeLessThan(format.height - format.margins.bottom - 10);
  }, 60_000);

  it("runs each column's notes on in one paragraph at the page's foot, the last page's too, its columns balanced (book-designer.md §5.3)", async () => {
    // Four chapters of Ruth with a short note on every verse: more notes to a column than lines
    // for them, over several pages.
    const book = describeCompilation({
      ...ruthInput,
      books: [
        {
          osis: "Ruth",
          chapters: [1, 2, 3, 4].map((chapter) => ({
            chapter,
            verses: Array.from({ length: 22 }, (_, i) => ({
              chapter,
              verse: i + 1,
              to: null,
              published: null,
              headings: [],
              content: [
                "In the days when the judges ruled there was a famine in the land, and a man went to sojourn in the country of Moab. ",
              ],
              notes: [{ position: 0, body: ["Or “sojourned”"] }],
              source: "leb",
            })),
          })),
        },
      ],
    });
    const { store } = await made("run-in", book);
    const prefix = buildPrefix("run-in");
    const text = (await store.get(`${prefix}text.pdf`))?.body ?? new Uint8Array();
    const map = JSON.parse(
      new TextDecoder().decode((await store.get(`${prefix}pages.json`))?.body),
    ) as { last: string | null }[];
    const { format } = book;
    const mid = (format.width + 2 * format.bleed) / 2;
    const foot = format.height + format.bleed - format.margins.bottom;
    const inLeft = (w: { left: number; right: number }) => (w.left + w.right) / 2 < mid;
    // The page after Ruth's opening page, and its last page, short of text.
    const full = map.findIndex((p) => p.last !== null) + 2;
    const last = map.findIndex((p) => p.last === "Ruth 4:22") + 1;
    expect(last).toBeGreaterThan(full);
    // Each chapter's notes lettered from "a", in order: the 22nd is "v", and chapter 2's second is "b"
    // (a count through the book would make it "x"). (The letters are the
    // template's own, not Typst's footnote counter's.)
    // pdftotext gives a note's letter as a word of its own, just before its verse ("d", "1:4").
    const lettered = new Set<string>();
    for (let page = 1; page <= last; page++) {
      const words = (await wordBoxes(text, page)).map((w) => w.text);
      for (const [i, w] of words.entries()) {
        const next = words[i + 1] ?? "";
        if (/^[a-z]+$/.test(w) && /^\d+:\d+$/.test(next)) lettered.add(w + next);
      }
    }
    // (A column's first note can come out apart from its letter, so these are later ones.)
    for (const ref of ["b1:2", "v1:22", "b2:2", "c3:3", "v4:22"]) expect(lettered).toContain(ref);
    for (const page of [full, last]) {
      const words = (await wordBoxes(text, page)).filter(
        (w) => w.top > format.margins.top + format.bleed,
      );
      // A note opens with its letter and its verse ("d", "1:4"); the verses have no references.
      const refs = words.filter((w) => /\d+:\d+$/.test(w.text));
      const columns = [refs.filter(inLeft), refs.filter((w) => !inLeft(w))];
      expect(columns[0]?.length).toBeGreaterThan(2);
      for (const [i, column] of columns.entries()) {
        if (column.length === 0) continue;
        // More notes than lines of them: they run on, several to a line.
        expect(column.length).toBeGreaterThan(new Set(column.map((w) => Math.round(w.top))).size);
        // The paragraph's last line on the text area's foot (its descenders just below it), any
        // room to spare left above the notes.
        const top = Math.min(...column.map((w) => w.top)) - 0.5;
        const notes = words.filter((w) => w.top >= top && inLeft(w) === (i === 0));
        expect(Math.abs(Math.max(...notes.map((w) => w.bottom)) - foot)).toBeLessThan(1.5);
      }
      if (page === last) {
        // Balanced with its notes: text in both columns, and the first column's ends a line or more
        // above its notes, where unbalanced it would run down to them.
        // A column's text is what's above its notes (its first note's line, less a little).
        const [left, right] = columns.map((column, i) => {
          const notesTop = Math.min(...column.map((w) => w.top)) - 0.5;
          return words.filter((w) => inLeft(w) === (i === 0) && w.bottom < notesTop);
        });
        expect(right?.length).toBeGreaterThan(0);
        const notesTop = Math.min(...(columns[0] ?? []).map((w) => w.top));
        const line = (format.leading * 25.4) / 72;
        expect(notesTop - Math.max(...(left ?? []).map((w) => w.bottom))).toBeGreaterThan(line);
      }
    }
  }, 60_000);

  it("settles the layout of a Bible's worth of books, each last page balanced with its notes counted", async () => {
    // Several books on a small page: some end with a note at the columns' foot, some without.
    // Balancing a last page with room the float didn't know of used to spill a page, and undoing
    // that moved every page after it, which five passes of the layout never settled.
    const verses = (chapter: number, count: number, note: boolean) =>
      Array.from({ length: count }, (_, i) => ({
        chapter,
        verse: i + 1,
        to: null,
        published: null,
        headings: [],
        content: ["In the days when the judges ruled there was a famine in the land, and a man. "],
        notes:
          note && i === count - 1
            ? [{ position: 0, body: ["Or “lived as a foreigner”, a long note of several words"] }]
            : [],
        source: "leb",
      }));
    const books = ["Ruth", "Jonah", "Obad", "Nah", "Hab", "Zeph"].map((osis, n) => ({
      osis,
      chapters: [1, 2].map((chapter) => ({
        chapter,
        verses: verses(chapter, 9 + n * 3, n % 2 === 0),
      })),
    }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const book = describeCompilation({
        ...ruthInput,
        books,
        format: formatOf({ width: 105, height: 148 }),
      });
      const { result } = await made("settles", book);
      expect(result.pages).toBeGreaterThan(8);
      expect(warn.mock.calls.flat().join("\n")).not.toContain("did not converge");
    } finally {
      warn.mockRestore();
    }
  }, 120_000);

  it("arranges a built print again from its kept text: picture leaves counted, the numbers after them moved on (book-designer.md §6.6)", async () => {
    const { store, result } = await made("arranged", ruth);
    const prefix = buildPrefix("arranged");
    const textBefore = (await store.get(`${prefix}text.pdf`))?.body;
    const map = JSON.parse(
      new TextDecoder().decode((await store.get(`${prefix}pages.json`))?.body),
    ) as { numbered: boolean }[];
    // Two picture leaves after the first text leaf: four pages, unnumbered.
    const arranged = await buildArranged(
      {
        releaseId: "arranged",
        revision: 3,
        print: printOf(DEFAULT_FORMAT),
        innerExtra: 0,
        documents: {},
        arrangement: {
          fixed: {},
          inserts: [
            { id: "p", after: 2, leaves: 2, paper: { kind: "silk", gsm: 150 }, anchor: null },
          ],
        },
      },
      store,
      { fontPath },
    );
    expect(arranged).toEqual({ revision: 3, pages: result.pages + 4, spine: expect.any(Number) });
    const pdf = (await store.get(`${prefix}print.pdf`))?.body ?? new Uint8Array();
    expect(Number((await pdfInfo(pdf)).match(/^Pages:\s+(\d+)/m)?.[1])).toBe(result.pages + 4);
    // Pages 3–6 are the pictures (blank until designed); text page 3 is now page 7, numbered so.
    expect((await pageText(pdf, 3)).trim()).toBe("");
    expect(map[2]?.numbered).toBe(true);
    expect(await pageText(pdf, 7)).toMatch(/\b7\b/);
    // The text it was arranged from is kept as it was.
    expect((await store.get(`${prefix}text.pdf`))?.body).toEqual(textBefore);
  }, 120_000);

  it("places a document on a picture page, at the bleed or in the margins, with its caption (book-designer.md §6.6)", async () => {
    const { store } = await made("designed", ruth);
    const prefix = buildPrefix("designed");
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await store.put("documents/u/a", png, "image/png");
    const id = "11111111-1111-4111-8111-111111111111";
    const design = (area: "bleed" | "margins", caption: string) => ({
      document: id,
      documentPage: 1,
      fit: "fill" as const,
      area,
      caption,
    });
    await buildArranged(
      {
        releaseId: "designed",
        revision: 1,
        print: printOf(DEFAULT_FORMAT),
        innerExtra: 0,
        documents: { [id]: { key: "documents/u/a", type: "png", pages: 1 } },
        arrangement: {
          fixed: {},
          inserts: [
            {
              id: "p",
              after: 2,
              leaves: 1,
              paper: { kind: "silk", gsm: 150 },
              anchor: null,
              designs: {
                "0": design("bleed", "Seen at the bleed"),
                "1": design("margins", "In the margins"),
              },
            },
          ],
        },
      },
      store,
      { fontPath },
    );
    const pdf = (await store.get(`${prefix}print.pdf`))?.body ?? new Uint8Array();
    // Pages 3 and 4 are the leaf: each holds the picture, and its caption; neither is numbered.
    const dir = await mkdtemp(join(tmpdir(), "designed-"));
    await writeFile(join(dir, "print.pdf"), pdf);
    const { stdout } = await promisify(execFile)(
      "pdfimages",
      ["-list", "-f", "3", "-l", "4", "print.pdf"],
      {
        cwd: dir,
      },
    );
    await rm(dir, { recursive: true, force: true });
    const rows = stdout.split("\n").filter((l) => /^\s*[34]\s/.test(l));
    // (an image with transparency is listed twice: itself and its mask)
    expect([...new Set(rows.map((r) => r.trim().split(/\s+/)[0]))]).toEqual(["3", "4"]);
    expect(await pageText(pdf, 3)).toContain("Seen at the bleed");
    expect(await pageText(pdf, 4)).toContain("In the margins");
    expect(await pageText(pdf, 3)).not.toMatch(/\b3\b/);
  }, 120_000);

  it("draws a designed page's layers, a PDF's chosen page among them, its text printed as written (book-designer.md §3.3)", async () => {
    const { store } = await made("elements", ruth);
    const prefix = buildPrefix("elements");
    // A two-page PDF to place: the text's own pages will do.
    const source = (await store.get(`${prefix}text.pdf`))?.body ?? new Uint8Array();
    await store.put("documents/u/pdf", source, "application/pdf");
    const id = "22222222-2222-4222-8222-222222222222";
    const picture = (asset: string | null) => ({
      type: "image" as const,
      id: asset ? "picture" : "empty",
      box: { x: 0, y: 0, w: 1, h: 0.5 },
      asset,
      assetPage: 2,
      fit: "fit" as const,
      zoom: 1,
      focus: { x: 0.5, y: 0.5 },
    });
    const words = {
      type: "text" as const,
      id: "words",
      box: { x: 0.1, y: 0.6, w: 0.8, h: 0.1 },
      text: "#pagebreak() *as* $written$\nsecond line",
      size: 12,
      align: "left" as const,
      bold: false,
      italic: false,
      color: "#336699",
    };
    const arranged = await buildArranged(
      {
        releaseId: "elements",
        revision: 1,
        print: printOf(DEFAULT_FORMAT),
        innerExtra: 0,
        documents: { [id]: { key: "documents/u/pdf", type: "pdf", pages: 2 } },
        arrangement: {
          fixed: {},
          inserts: [
            {
              id: "p",
              after: 2,
              leaves: 1,
              paper: { kind: "silk", gsm: 150 },
              anchor: null,
              designs: {
                "0": { version: 1, layers: [picture(null), picture(id), words] },
                "1": { version: 1, layers: [] },
              },
            },
          ],
        },
      },
      store,
      { fontPath },
    );
    const pdf = (await store.get(`${prefix}print.pdf`))?.body ?? new Uint8Array();
    expect(Number((await pdfInfo(pdf)).match(/^Pages:\s+(\d+)/m)?.[1])).toBe(arranged.pages);
    const text = await pageText(pdf, 3);
    expect(text).toMatch(/#pagebreak\(\) \*as\* \$written\$\s*\n\s*second line/);
    // The placed PDF page's own words come with it.
    const placedWords = (await pageText(source, 2)).trim().split(/\s+/)[0] ?? "";
    expect(placedWords).not.toBe("");
    expect(text).toContain(placedWords);
    expect((await pageText(pdf, 4)).trim()).toBe("");
  }, 120_000);

  it("turns a layer clockwise about its box's center (designer.md §3, §10)", async () => {
    const { store } = await made("turned", ruth);
    const prefix = buildPrefix("turned");
    // A PDF to place, turned: the text's own pages will do.
    const source = (await store.get(`${prefix}text.pdf`))?.body ?? new Uint8Array();
    await store.put("documents/u/turned", source, "application/pdf");
    const id = "33333333-3333-4333-8333-333333333333";
    const picture = {
      type: "image" as const,
      id: "picture",
      box: { x: 0, y: 0, w: 1, h: 0.3 },
      asset: id,
      assetPage: 2,
      fit: "fill" as const,
      zoom: 1.5,
      focus: { x: 0.2, y: 0.8 },
      rotation: 30,
    };
    const words = (rotation?: number) => ({
      type: "text" as const,
      id: "words",
      // A short word at the left of a wide box, in the page's middle.
      box: { x: 0.1, y: 0.45, w: 0.8, h: 0.1 },
      text: "Turned",
      size: 12,
      align: "left" as const,
      bold: false,
      italic: false,
      color: "#000000",
      ...(rotation ? { rotation } : {}),
    });
    await buildArranged(
      {
        releaseId: "turned",
        revision: 1,
        print: printOf(DEFAULT_FORMAT),
        innerExtra: 0,
        documents: { [id]: { key: "documents/u/turned", type: "pdf", pages: 2 } },
        arrangement: {
          fixed: {},
          inserts: [
            {
              id: "p",
              after: 2,
              leaves: 1,
              paper: { kind: "silk", gsm: 150 },
              anchor: null,
              designs: {
                "0": { version: 1, layers: [words()] },
                "1": { version: 1, layers: [picture, words(90)] },
              },
            },
          ],
        },
      },
      store,
      { fontPath },
    );
    const pdf = (await store.get(`${prefix}print.pdf`))?.body ?? new Uint8Array();
    const size = (await pdfInfo(pdf)).match(/^Page size:\s+([\d.]+) x ([\d.]+) pts/m);
    // The page's center, which is the box's: in mm, as the word boxes are.
    const cx = Number(size?.[1]) / PT / 2;
    const cy = Number(size?.[2]) / PT / 2;
    const word = async (page: number) => {
      const w = (await wordBoxes(pdf, page)).find((x) => x.text === "Turned");
      if (!w) throw new Error(`no word on page ${page}`);
      return { ...w, w: w.right - w.left, h: w.bottom - w.top };
    };
    const flat = await word(3);
    const turned = await word(4);
    // Flat: wider than tall, at the box's top left. A quarter turn clockwise takes the box's left
    // end to the top and its top edge to the right: taller than wide, running down from the top,
    // just right of the center line (counterclockwise, it would be below and left of it).
    expect(flat.w).toBeGreaterThan(flat.h);
    expect(flat.right).toBeLessThan(cx);
    expect(flat.top).toBeLessThan(cy);
    expect(turned.h).toBeGreaterThan(turned.w);
    expect(turned.left).toBeGreaterThan(cx);
    expect(turned.right).toBeLessThan(cx + (cy - flat.top) + 1);
    expect(turned.bottom).toBeLessThan(cy);
    expect(cy - turned.top).toBeCloseTo(cx - flat.left, 0);
  }, 120_000);

  it("prints a spread across two facing pages, each its half, continuous across the fold (designer.md §5.1)", async () => {
    const format = formatOf({ bleed: 3 });
    const { store } = await made("spread", describeRuth(format));
    const prefix = buildPrefix("spread");
    const W = format.width;
    const C = 2 * W + 2 * 3;
    // A word 30 mm into the left-hand page, and one 20 mm into the right-hand page from its trim.
    const word = (id: string, text: string, at: number) => ({
      type: "text" as const,
      id,
      box: { x: at / C, y: 0.5, w: 40 / C, h: 0.05 },
      text,
      size: 12,
      align: "left" as const,
      bold: false,
      italic: false,
      color: "#000000",
    });
    await buildArranged(
      {
        releaseId: "spread",
        revision: 1,
        print: printOf(format),
        innerExtra: 0,
        documents: {},
        arrangement: {
          fixed: {},
          inserts: [
            {
              id: "p",
              after: 2,
              leaves: 2,
              paper: { kind: "silk", gsm: 150 },
              anchor: null,
              designs: {
                "1": {
                  version: 1,
                  layers: [word("l", "Leftward", 30), word("r", "Rightward", W + 6 + 20)],
                },
              },
              spreads: [1],
            },
          ],
        },
      },
      store,
      { fontPath },
    );
    const print = (await store.get(`${prefix}print.pdf`))?.body ?? new Uint8Array();
    const read = (await store.get(`${prefix}read.pdf`))?.body ?? new Uint8Array();
    const find = async (pdf: Uint8Array, page: number, text: string) =>
      (await wordBoxes(pdf, page)).find((w) => w.text === text);
    // The insert's second page is the book's 4th, a left-hand page; its third the 5th.
    for (const [pdf, bleed] of [
      [print, 3],
      [read, 0],
    ] as const) {
      const left = await find(pdf, 4, "Leftward");
      const right = await find(pdf, 5, "Rightward");
      expect(left?.left).toBeCloseTo(bleed + 30, 0);
      expect(right?.left).toBeCloseTo(bleed + 20, 0);
      expect(await find(pdf, 5, "Leftward")).toBeUndefined();
      expect(await find(pdf, 4, "Rightward")).toBeUndefined();
    }
  }, 120_000);

  it("makes page images of the kept text a block at a time, none past its end (book-designer.md §6.6)", async () => {
    const { store, result } = await made("flipped", ruth);
    const first = await buildFlip({ releaseId: "flipped", block: 0 }, store);
    // The text's own pages: an odd one's print has a blank page more.
    const map = JSON.parse(
      new TextDecoder().decode((await store.get(`${buildPrefix("flipped")}pages.json`))?.body),
    ) as unknown[];
    expect(first.images).toBe(Math.min(FLIP_BLOCK, map.length));
    expect(result.pages).toBe(map.length + (map.length % 2));
    // The mirrored text's, by the same page numbers, kept apart.
    await buildMirror({ releaseId: "flipped", innerExtra: 0 }, store, { fontPath });
    await buildFlip({ releaseId: "flipped", block: 0, mirrored: true }, store);
    for (const page of [1, map.length])
      expect(await store.get(flipImage("flipped", page, true))).toBeTruthy();
    expect(await store.get(flipImage("flipped", map.length + 1, true))).toBeFalsy();
    const image = await store.get(flipImage("flipped", 1));
    expect(
      Buffer.from(image?.body ?? [])
        .subarray(1, 4)
        .toString(),
    ).toBe("PNG");
    expect(await buildFlip({ releaseId: "flipped", block: 50 }, store)).toEqual({
      block: 50,
      images: 0,
    });
    await expect(buildFlip({ releaseId: "none", block: 0 }, memoryStore())).rejects.toThrow(
      "text-missing",
    );
  }, 120_000);

  it("makes an image of one page of a PDF document, for a picture page's preview", async () => {
    const { store } = await made("doc-page", ruth);
    const key = `${buildPrefix("doc-page")}text.pdf`;
    const done = await buildDocumentPage(
      { key, page: 1, imageKey: "documents/u/x.page-1.png" },
      store,
    );
    expect(done).toEqual({ page: 1 });
    const image = await store.get("documents/u/x.page-1.png");
    expect(
      Buffer.from(image?.body ?? [])
        .subarray(1, 4)
        .toString(),
    ).toBe("PNG");
    await expect(
      buildDocumentPage({ key: "nothing", page: 1, imageKey: "x" }, memoryStore()),
    ).rejects.toThrow("document-missing");
  }, 120_000);

  it("won't arrange a build without its kept text, or one set on another page", async () => {
    const job = {
      releaseId: "old",
      revision: 1,
      print: printOf(DEFAULT_FORMAT),
      innerExtra: 0,
      documents: {},
      arrangement: { fixed: {}, inserts: [] },
    };
    await expect(buildArranged(job, memoryStore(), { fontPath })).rejects.toThrow("text-missing");
    const { store } = await made("old", ruth);
    await store.put(`${buildPrefix("old")}page.typ`, "// another page", BUILD_FILES["page.typ"]);
    await expect(buildArranged(job, store, { fontPath })).rejects.toThrow("text-outdated");
  }, 120_000);

  it("fails a build whose book.json is missing", async () => {
    await expect(buildFull({ releaseId: "none" }, memoryStore(), { fontPath })).rejects.toThrow(
      "no book.json",
    );
  });

  it("makes the reading PDF without bleed, and bookmarks its books", async () => {
    const { read } = await made("read", describeRuth(formatOf({ bleed: 3 })));
    const size = await pageSize(read);
    expect(size.width).toBeCloseTo(152, 0);
    expect(size.height).toBeCloseTo(229, 0);
    expect(await bookmarks(read)).toContain("Ruth");
  }, 60_000);

  it("builds at each trim size the settings give (book-designer.md §4)", async () => {
    for (const [width, height] of [
      [152, 229],
      [127, 203],
    ] as const) {
      const book = describeRuth(formatOf({ width, height }));
      const { store } = await made(`size-${width}`, book);
      const prefix = buildPrefix(`size-${width}`);
      // Measured on the PDFs themselves, the trim plus the bleed on every side.
      const edge = 2 * book.format.bleed;
      for (const name of ["print.pdf", "cover.pdf"] as const) {
        const size = await pageSize(
          (await store.get(`${prefix}${name}`))?.body ?? new Uint8Array(),
        );
        expect(size.height).toBeCloseTo(height + edge, 0);
        if (name === "print.pdf") expect(size.width).toBeCloseTo(width + edge, 0);
        else expect(size.width).toBeGreaterThan(2 * width + edge);
      }
    }
  }, 120_000);

  it("gives a coil binding a cover without a spine, and a perfect binding one as wide as its pages", async () => {
    const widths: Record<string, number> = {};
    let spine = 0;
    for (const binding of ["perfect", "coil"] as const) {
      const book = describeRuth(formatOf({ binding }));
      const { store, result } = await made(binding, book);
      const prefix = buildPrefix(binding);
      widths[binding] = (
        await pageSize((await store.get(`${prefix}cover.pdf`))?.body ?? new Uint8Array())
      ).width;
      if (binding === "coil") expect(result.spine).toBe(0);
      else {
        expect(result.spine).toBeGreaterThan(0);
        spine = result.pages * DEFAULT_FORMAT.caliper;
      }
    }
    // The perfect-bound cover is wider by the spine: the pages times the paper's thickness.
    expect((widths["perfect"] ?? 0) - (widths["coil"] ?? 0)).toBeCloseTo(spine, 1);
  }, 120_000);

  it("pads a saddle-stitched book to a multiple of 4 pages, and lays its pages out on sheets, booklet by booklet (book-designer.md §4)", async () => {
    const book = describeRuth(
      formatOf({
        binding: "saddle",
        width: 148,
        height: 210,
        booklet: { sheets: 1, paper: "a4", width: 210, height: 297 },
      }),
    );
    const { store, result, pdf } = await made("saddle", book);
    const prefix = buildPrefix("saddle");
    expect(result.pages % 4).toBe(0);
    // Ruth's last page, then the blank ones: no running head or page number.
    const texts = await Promise.all(
      Array.from({ length: result.pages }, (_, i) => pageText(pdf, i + 1)),
    );
    const last = texts.findLastIndex((t) => t.trim() !== "");
    expect(last).toBeGreaterThan(0);
    expect(result.pages - 1 - last).toBeLessThan(4);
    // One sheet to a booklet: each booklet's front has its last page on the left, its first on
    // the right; two sides a sheet, on A4 turned landscape.
    const sheets = (await store.get(`${prefix}booklets.pdf`))?.body ?? new Uint8Array();
    const size = await pageSize(sheets);
    expect(size.width).toBeCloseTo(297, 0);
    expect(size.height).toBeCloseTo(210, 0);
    const info = (await pdfInfo(sheets)).match(/^Pages:\s+(\d+)/m)?.[1];
    expect(Number(info)).toBe(result.pages / 2);
    // The first side holds page 4 (left) and the title page (right).
    expect(await pageText(sheets, 1)).toContain("Ruth");
  }, 120_000);

  it("prints a book of single leaves on the chosen sheet, where asked, mirrored on its backs (the owner, 2026-12-10)", async () => {
    const [width, height] = [148, 210];
    const a4 = { paper: "a4" as const, width: 210, height: 297 };
    const plain = await made(
      "plain",
      describeRuth(formatOf({ binding: "coil", width, height, bleed: 3 })),
    );
    const { store, result, pdf } = await made(
      "leaf-sheets",
      describeRuth(
        formatOf({
          binding: "coil",
          width,
          height,
          bleed: 3,
          sheet: { ...a4, at: "top-left" },
        }),
      ),
    );
    expect(await store.get(`${buildPrefix("leaf-sheets")}booklets.pdf`)).toBeNull();
    // The interior itself is the sheets: A4 as given, a page to a side, none added.
    const size = await pageSize(pdf);
    expect(size.width).toBeCloseTo(210, 0);
    expect(size.height).toBeCloseTo(297, 0);
    expect(result.pages).toBe(plain.result.pages);
    expect(Number((await pdfInfo(pdf)).match(/^Pages:\s+(\d+)/m)?.[1])).toBe(result.pages);
    let checked = 0;
    for (let page = 1; page <= result.pages; page++) {
      const words = await wordBoxes(pdf, page);
      if (words.length === 0) continue;
      // Fronts against the left edge, backs against the right, both at the top.
      const left = page % 2 === 1 ? 0 : 210 - width;
      expect(Math.min(...words.map((w) => w.left))).toBeGreaterThanOrEqual(left);
      expect(Math.max(...words.map((w) => w.right))).toBeLessThanOrEqual(left + width);
      expect(Math.max(...words.map((w) => w.bottom))).toBeLessThanOrEqual(height);
      checked++;
    }
    expect(checked).toBeGreaterThan(2);
    // The page is where it was on its own, its trim's corner now the sheet's: the 3 mm of bleed
    // up and left of it are off the paper, and nothing has slid or been squeezed.
    const [own] = await wordBoxes(plain.pdf, 1);
    const [laid] = await wordBoxes(pdf, 1);
    expect(laid?.left).toBeCloseTo((own?.left ?? 0) - 3, 1);
    expect(laid?.top).toBeCloseTo((own?.top ?? 0) - 3, 1);
  }, 120_000);

  it("turns a leaf's sheet when the page only fits so, and places it at the bottom right", async () => {
    const { pdf } = await made(
      "turned",
      describeRuth(
        formatOf({
          binding: "perfect",
          width: 148,
          height: 210,
          sheet: { paper: "custom", width: 250, height: 180, at: "bottom-right" },
        }),
      ),
    );
    const size = await pageSize(pdf);
    expect(size.width).toBeCloseTo(180, 0);
    expect(size.height).toBeCloseTo(250, 0);
    const words = await wordBoxes(pdf, 1);
    expect(Math.min(...words.map((w) => w.left))).toBeGreaterThanOrEqual(180 - 148);
    expect(Math.min(...words.map((w) => w.top))).toBeGreaterThanOrEqual(250 - 210);
  }, 120_000);

  it("places a saddle stitch's two pages where asked on its sheet, mirrored on the back", async () => {
    // A6 pages on A4 landscape: room across and down.
    const [width, height] = [105, 148];
    const { store } = await made(
      "placed",
      describeRuth(
        formatOf({
          binding: "saddle",
          width,
          height,
          margins: { top: 10, bottom: 10, inner: 10, outer: 8 },
          gutter: 4,
          fontSize: 8,
          leading: 10,
          bleed: 3,
          booklet: { sheets: 2, paper: "a4", width: 210, height: 297, at: "bottom-left" },
        }),
      ),
    );
    const sheets =
      (await store.get(`${buildPrefix("placed")}booklets.pdf`))?.body ?? new Uint8Array();
    const sides = Number((await pdfInfo(sheets)).match(/^Pages:\s+(\d+)/m)?.[1]);
    expect(sides).toBeGreaterThanOrEqual(2);
    for (let side = 1; side <= sides; side++) {
      const words = await wordBoxes(sheets, side);
      if (words.length === 0) continue;
      const left = side % 2 === 1 ? 0 : 297 - 2 * width;
      expect(Math.min(...words.map((w) => w.left))).toBeGreaterThanOrEqual(left);
      expect(Math.max(...words.map((w) => w.right))).toBeLessThanOrEqual(left + 2 * width);
      expect(Math.min(...words.map((w) => w.top))).toBeGreaterThanOrEqual(210 - height);
    }
    // With a bleed, each page's trim is still what's laid on the sheet, to the millimeter: the
    // first side's right half is page 1.
    const print = (await store.get(`${buildPrefix("placed")}print.pdf`))?.body ?? new Uint8Array();
    const [own] = await wordBoxes(print, 1);
    const laid = (await wordBoxes(sheets, 1)).find((w) => w.left >= width && w.text === own?.text);
    expect(laid?.left).toBeCloseTo(width + (own?.left ?? 0) - 3, 1);
    expect(laid?.top).toBeCloseTo(210 - height + (own?.top ?? 0) - 3, 1);
  }, 120_000);

  it("moves what's printed by the printer compensation, the same on the front and the back", async () => {
    const format = {
      binding: "coil" as const,
      width: 148,
      height: 210,
    };
    const a4 = { paper: "a4" as const, width: 210, height: 297 };
    const still = await made("still", describeRuth(formatOf({ ...format, sheet: a4 })));
    const moved = await made(
      "moved",
      describeRuth(formatOf({ ...format, sheet: { ...a4, offsetX: 0.3528, offsetY: -1.25 } })),
    );
    for (const page of [1, 2, 3, 4]) {
      const [was] = await wordBoxes(still.pdf, page);
      const [now] = await wordBoxes(moved.pdf, page);
      if (!was) continue;
      expect((now?.left ?? 0) - was.left).toBeCloseTo(0.3528, 3);
      expect((now?.top ?? 0) - was.top).toBeCloseTo(-1.25, 3);
    }
  }, 120_000);

  it("makes no sheets for a book that isn't saddle-stitched, and doesn't pad it", async () => {
    const { store } = await made("no-sheets", ruth);
    expect(await store.get(`${buildPrefix("no-sheets")}booklets.pdf`)).toBeNull();
  }, 60_000);

  it("reports the renderer and its version", async () => {
    expect((await made("r", ruth)).result.renderer).toMatch(/^typst \d/);
  }, 60_000);

  it("sets a chapter's number as a drop cap, with its first lines beside it (book-designer.md §4)", async () => {
    const { pdf } = await made("drop-cap", ruth);
    const lines = (await pageText(pdf, 3)).split("\n").filter((l) => l.trim() !== "");
    // Gutter and the running head aside: the numeral opens the first line of text, the second line
    // is set beside it (indented by the numeral's width), and the third runs the full width.
    const first = lines.findIndex((l) => /^\s*1\s+In the days/.test(l));
    expect(first).toBeGreaterThanOrEqual(0);
    const indent = (l: string | undefined) => (l ?? "").search(/\S/);
    const numeral = indent(lines[first]);
    expect(indent(lines[first + 1])).toBeGreaterThan(numeral + 1);
    expect(indent(lines[first + 2])).toBe(numeral);
  }, 60_000);

  it("prints the LEB's 〚 〛 with the white square brackets the font has", async () => {
    const book = describeCompilation({
      ...ruthInput,
      books: [
        {
          osis: "Ruth",
          chapters: [
            {
              chapter: 1,
              verses: [
                {
                  chapter: 1,
                  verse: 1,
                  to: null,
                  published: null,
                  headings: [],
                  content: ["〚So they promptly reported all the things.〛"],
                  notes: [],
                  source: "leb",
                },
              ],
            },
          ],
        },
      ],
    });
    const { pdf } = await made("brackets", book);
    const text = await pageText(pdf, 3);
    expect(text).toContain("⟦So they");
    expect(text).toContain("things.⟧");
  }, 60_000);

  it("prints past the trim only when the settings ask (bleed)", async () => {
    const none = await made("bleed-none", describeRuth(formatOf({})));
    const bled = await made("bleed-3", describeRuth(formatOf({ bleed: 3 })));
    const a = await pageSize(none.pdf);
    const b = await pageSize(bled.pdf);
    expect(a.width).toBeCloseTo(152, 0);
    expect(a.height).toBeCloseTo(229, 0);
    expect(b.width).toBeCloseTo(158, 0);
    expect(b.height).toBeCloseTo(235, 0);
  }, 120_000);

  it("widens the inner margin of a thick book, and records the margin it used", async () => {
    const chapters = Array.from({ length: 400 }, (_, i) => ({
      chapter: i + 1,
      verses: Array.from({ length: 22 }, (_, v) => ({
        chapter: i + 1,
        verse: v + 1,
        to: null,
        published: null,
        headings: [],
        content: ["In the days when the judges ruled there was a famine in the land. "],
        notes: [],
        source: "leb",
      })),
    }));
    const thick = describeCompilation({ ...ruthInput, books: [{ osis: "Ruth", chapters }] });
    const { result } = await made("thick", thick);
    const base = thick.format.margins.inner;
    expect(result.pages).toBeGreaterThan(100);
    expect(result.innerMargin).toBeGreaterThan(base);
    // The margin the page count asks for, within a step: the passes found it.
    expect(result.innerMargin).toBeCloseTo(base + innerExtra(thick.format, result.pages), 0);

    // A coil binding opens flat: its margin stays what it is.
    const coil = describeCompilation({
      ...ruthInput,
      books: [{ osis: "Ruth", chapters }],
      format: formatOf({ binding: "coil" }),
    });
    expect((await made("thick-coil", coil)).result.innerMargin).toBe(base);
  }, 240_000);
});

describe("a preview of one book (book-designer.md §8)", () => {
  // Six chapters: a few pages, so a spread and the quick mode's two pages have something to show.
  const chapters = Array.from({ length: 6 }, (_, i) => ({
    chapter: i + 1,
    verses: Array.from({ length: 22 }, (_, v) => ({
      chapter: i + 1,
      verse: v + 1,
      to: null,
      published: null,
      headings: [],
      content: ["In the days when the judges ruled there was a famine in the land. "],
      notes: [],
      source: "leb",
    })),
  }));
  const ruthOnly = describeCompilation({
    ...ruthInput,
    books: [{ osis: "Ruth", chapters }],
    parts: "scripture",
  });

  it("sets the book's pages as images, and counts them", async () => {
    const { result, images } = await previewed(ruthOnly, { boost: false, first: "right" });
    expect(result.pages).toBe(result.images);
    expect(result.images).toBeGreaterThanOrEqual(2);
    // The page at the trim size: 152 mm at 110 pixels an inch is about 658 pixels.
    const size = imageSize(images[0] ?? new Uint8Array());
    expect(size.width).toBeGreaterThan(640);
    expect(size.width).toBeLessThan(680);
    expect(size.height / size.width).toBeCloseTo(229 / 152, 1);
  }, 60_000);

  it("keeps the chapters each image shows, a chapter running over a page on both", async () => {
    for (const first of ["right", "left"] as const) {
      const { store, prefix, result } = await previewed(ruthOnly, { boost: false, first });
      const chapters = JSON.parse(
        new TextDecoder().decode((await store.get(`${prefix}${PREVIEW_CHAPTERS}`))?.body),
      ) as [number, number][];
      expect(chapters).toHaveLength(result.images);
      // The first image opens chapter 1, the last ends chapter 6, and each picks up where the one
      // before left off, all six chapters in order.
      expect(chapters[0]?.[0]).toBe(1);
      expect(chapters.at(-1)?.[1]).toBe(6);
      for (const [i, c] of chapters.entries()) {
        expect(c[0]).toBeLessThanOrEqual(c[1]);
        if (i > 0) expect(c[0]).toBe(chapters[i - 1]?.[1]);
      }
    }
  }, 60_000);

  it("keeps only the first two pages in quick mode, and can't count the book's", async () => {
    const { result } = await previewed(ruthOnly, { boost: true, first: "right" });
    expect(result).toEqual({ pages: null, images: 2 });
  }, 60_000);

  it("sets a first page on the left as a left-hand page, without the blank before it", async () => {
    const right = await previewed(ruthOnly, { boost: false, first: "right" });
    const left = await previewed(ruthOnly, { boost: false, first: "left" });
    expect(left.result.images).toBe(right.result.images);
    // The inner margin is on the other side, so the pages differ.
    expect(Buffer.from(left.images[0] ?? []).equals(Buffer.from(right.images[0] ?? []))).toBe(
      false,
    );
  }, 60_000);

  it("replaces the images of an earlier preview, leaving none of its pages", async () => {
    const { store, prefix, job, result } = await previewed(ruthOnly, {
      boost: false,
      first: "right",
    });
    const shorter = describeCompilation({
      ...ruthInput,
      books: [{ osis: "Ruth", chapters: chapters.slice(0, 1) }],
      parts: "scripture",
    });
    await store.put(`${prefix}book.json`, JSON.stringify(shorter), BUILD_FILES["book.json"]);
    const again = await buildPreview(job, store, { fontPath });
    expect(again.images).toBeLessThan(result.images);
    const pages = (await store.list(prefix)).filter((k) => k.endsWith(".png"));
    expect(pages).toHaveLength(again.images);
  }, 60_000);
});

describe("book-designer §6.6: the text mirrored, for pages that leaves move to the other side", () => {
  // Several books with notes on a small page: last pages balanced, notes in both columns.
  const books = ["Ruth", "Jonah", "Obad", "Nah"].map((osis, n) => ({
    osis,
    chapters: [1, 2].map((chapter) => ({
      chapter,
      verses: Array.from({ length: 11 + n * 4 }, (_, i) => ({
        chapter,
        verse: i + 1,
        to: null,
        published: null,
        headings: [],
        content: ["In the days when the judges ruled there was a famine in the land, and a man. "],
        notes: i % 3 === 0 ? [{ position: 0, body: ["Or “lived as a foreigner” there"] }] : [],
        source: "leb",
      })),
    })),
  }));
  const format = formatOf({
    width: 105,
    height: 148,
    margins: { top: 12, bottom: 12, inner: 18, outer: 8 },
  });

  it.each(["foot", "center"] as const)(
    "sets the same words on every page, notes at the %s, on the other side; and arranges with them",
    async (notes) => {
      const described = describeCompilation({ ...ruthInput, books, format });
      const book = {
        ...described,
        body: described.body.map((el) => (el.type === "scripture" ? { ...el, notes } : el)),
      };
      const id = `mirror-${notes}`;
      const { store } = await made(id, book);
      const prefix = buildPrefix(id);
      const file = async (name: string) =>
        (await store.get(`${prefix}${name}`))?.body ?? new Uint8Array();
      const map = JSON.parse(new TextDecoder().decode(await file("pages.json"))) as {
        numbered: boolean;
      }[];
      // It throws where a page differs from the build's.
      expect(await buildMirror({ releaseId: id, innerExtra: 0 }, store, { fontPath })).toEqual({
        pages: map.length,
      });
      const text = await file("text.pdf");
      const mirror = await file("text-mirror.pdf");
      const words = async (pdf: Uint8Array, page: number) =>
        (await wordBoxes(pdf, page)).map((w) => w.text).sort();
      for (let page = 1; page <= map.length; page++)
        expect(await words(mirror, page + 1), `page ${page}`).toEqual(await words(text, page));
      // A scripture page: its margins swapped.
      const at = map.findIndex((p) => p.numbered) + 2;
      const left = async (pdf: Uint8Array, page: number) =>
        Math.min(...(await wordBoxes(pdf, page)).map((w) => w.left));
      const swap = (at % 2 === 1 ? 1 : -1) * (format.margins.inner - format.margins.outer);
      expect((await left(text, at)) - (await left(mirror, at + 1))).toBeCloseTo(swap, 0);

      // Leaves after an odd page: an empty page with the user's words, then the pictures, and
      // the text after them from the mirrored file.
      const back = {
        version: 1,
        layers: [
          {
            type: "text",
            id: "t",
            box: { x: 0.1, y: 0.4, w: 0.8, h: 0.1 },
            text: "Overleaf",
            size: 14,
            align: "center",
            bold: false,
            italic: false,
            color: "#000000",
          },
        ],
      } as const;
      const job = {
        releaseId: id,
        revision: 1,
        print: printOf(book.format),
        innerExtra: 0,
        documents: {},
        arrangement: {
          fixed: {},
          inserts: [
            {
              id: "p",
              after: at,
              leaves: 1,
              paper: { kind: "silk", gsm: 150 },
              anchor: null,
              back,
            },
          ],
        },
      } as const;
      // `at` is odd or even: after an odd page there's an empty page to design.
      const after = at % 2 === 1 ? at : at + 1;
      const inserts = [{ ...job.arrangement.inserts[0], after }];
      const result = await buildArranged({ ...job, arrangement: { fixed: {}, inserts } }, store, {
        fontPath,
      });
      expect(result.pages % 2).toBe(0);
      const print = await file("print.pdf");
      expect((await pageText(print, after + 1)).trim()).toBe("Overleaf");
      // The text page after them: three pages further on, on the other side, as mirrored.
      const moved = after + 1;
      expect(await left(print, moved + 3)).toBeCloseTo(await left(mirror, moved + 1), 0);
      // Without the mirrored text it isn't made.
      await store.removeAll(`${prefix}text-mirror.pdf`);
      await expect(
        buildArranged({ ...job, arrangement: { fixed: {}, inserts } }, store, { fontPath }),
      ).rejects.toThrow("mirror-missing");
    },
    120_000,
  );
});
