import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  BUILD_FILES,
  buildPrefix,
  DEFAULT_EDITION,
  describeCompilation,
  formatOf,
  innerExtra,
  templatePath,
} from "@scripturetips/book";
import { memoryStore } from "@scripturetips/storage";
import { describe, expect, it } from "vitest";
import { build } from "./build.ts";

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

/** A PDF page's text, laid out as printed. */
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

/** Builds a description in a memory store, and gives the store, the result and the PDF. */
async function made(id: string, book: ReturnType<typeof describeCompilation>) {
  const store = memoryStore();
  const prefix = buildPrefix(id);
  await store.put(`${prefix}book.json`, JSON.stringify(book), BUILD_FILES["book.json"]);
  const result = await build({ buildId: id }, store, { fontPath });
  const pdf = (await store.get(`${prefix}book.pdf`))?.body ?? new Uint8Array();
  return { store, result, pdf };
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

describe("a PDF build (book-designer.md §8, §9)", () => {
  it("renders the stored book.json, and stores the PDFs and Typst sources beside it", async () => {
    const store = memoryStore();
    const prefix = buildPrefix("b1");
    await store.put(`${prefix}book.json`, JSON.stringify(ruth), BUILD_FILES["book.json"]);

    const result = await build({ buildId: "b1" }, store, { fontPath });

    expect(result.pages).toBeGreaterThanOrEqual(3);
    expect(result.spine).toBeCloseTo(result.pages * ruth.format.caliper, 1);
    expect((await store.list(prefix)).map((k) => k.slice(prefix.length))).toEqual(
      Object.keys(BUILD_FILES).sort(),
    );
    for (const name of ["book.pdf", "cover.pdf"]) {
      const pdf = await store.get(`${prefix}${name}`);
      expect(pdf?.contentType).toBe("application/pdf");
      expect(new TextDecoder().decode(pdf?.body.slice(0, 5))).toBe("%PDF-");
    }
    const source = new TextDecoder().decode((await store.get(`${prefix}book.typ`))?.body);
    expect(source).toContain('json("book.json")');
  }, 60_000);

  it("fails a build whose book.json is missing", async () => {
    await expect(build({ buildId: "none" }, memoryStore(), { fontPath })).rejects.toThrow(
      "no book.json",
    );
  });

  it("builds each edition at its own trim size (book-designer.md §4)", async () => {
    for (const [width, height] of [
      [152, 229],
      [127, 203],
    ] as const) {
      const book = describeRuth(formatOf({ ...DEFAULT_EDITION, width, height }));
      const store = memoryStore();
      const prefix = buildPrefix(`size-${width}`);
      await store.put(`${prefix}book.json`, JSON.stringify(book), BUILD_FILES["book.json"]);
      await build({ buildId: `size-${width}` }, store, { fontPath });
      // Measured on the PDFs themselves, the trim plus the bleed on every side.
      const edge = 2 * book.format.bleed;
      for (const name of ["book.pdf", "cover.pdf"] as const) {
        const size = await pageSize(
          (await store.get(`${prefix}${name}`))?.body ?? new Uint8Array(),
        );
        expect(size.height).toBeCloseTo(height + edge, 0);
        if (name === "book.pdf") expect(size.width).toBeCloseTo(width + edge, 0);
        else expect(size.width).toBeGreaterThan(2 * width + edge);
      }
    }
  }, 120_000);

  it("gives a coil binding a cover without a spine, and a perfect binding one as wide as its pages", async () => {
    const widths: Record<string, number> = {};
    let spine = 0;
    for (const binding of ["perfect", "coil"] as const) {
      const book = describeRuth(formatOf({ ...DEFAULT_EDITION, binding }));
      const store = memoryStore();
      const prefix = buildPrefix(binding);
      await store.put(`${prefix}book.json`, JSON.stringify(book), BUILD_FILES["book.json"]);
      const result = await build({ buildId: binding }, store, { fontPath });
      widths[binding] = (
        await pageSize((await store.get(`${prefix}cover.pdf`))?.body ?? new Uint8Array())
      ).width;
      if (binding === "coil") expect(result.spine).toBe(0);
      else {
        expect(result.spine).toBeGreaterThan(0);
        spine = result.pages * DEFAULT_EDITION.caliper;
      }
    }
    // The perfect-bound cover is wider by the spine: the pages times the paper's thickness.
    expect((widths["perfect"] ?? 0) - (widths["coil"] ?? 0)).toBeCloseTo(spine, 1);
  }, 120_000);

  it("reports the renderer and its version", async () => {
    const store = memoryStore();
    await store.put(`${buildPrefix("r")}book.json`, JSON.stringify(ruth), BUILD_FILES["book.json"]);
    expect((await build({ buildId: "r" }, store, { fontPath })).renderer).toMatch(/^typst \d/);
  }, 60_000);

  it("compiles the Typst sources a build kept when it is a rerun, not the templates as they are", async () => {
    const store = memoryStore();
    const prefix = buildPrefix("again");
    await store.put(`${prefix}book.json`, JSON.stringify(ruth), BUILD_FILES["book.json"]);
    // The sources of an earlier build: the template, laid out with a larger page number.
    const source = (await readFile(templatePath("book.typ"), "utf8")).replace(
      "size: 0.85em",
      "size: 1.4em",
    );
    expect(source).toContain("size: 1.4em");
    await store.put(`${prefix}book.typ`, source, BUILD_FILES["book.typ"]);
    await store.put(
      `${prefix}cover.typ`,
      await readFile(templatePath("cover.typ"), "utf8"),
      BUILD_FILES["cover.typ"],
    );

    await build({ buildId: "again", stored: true }, store, { fontPath });

    const kept = new TextDecoder().decode((await store.get(`${prefix}book.typ`))?.body);
    expect(kept).toBe(source);
    // Without the flag, the templates the worker carries are used.
    await build({ buildId: "again" }, store, { fontPath });
    const fresh = new TextDecoder().decode((await store.get(`${prefix}book.typ`))?.body);
    expect(fresh).not.toBe(source);
  }, 120_000);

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

  it("prints past the trim only when the edition asks (bleed)", async () => {
    const none = await made("bleed-none", describeRuth(formatOf(DEFAULT_EDITION)));
    const bled = await made("bleed-3", describeRuth(formatOf({ ...DEFAULT_EDITION, bleed: 3 })));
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
      format: formatOf({ ...DEFAULT_EDITION, binding: "coil" }),
    });
    expect((await made("thick-coil", coil)).result.innerMargin).toBe(base);
  }, 240_000);
});
