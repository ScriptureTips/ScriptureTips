/**
 * Named paper and page sizes (domain-model §8.1), to name a document's page sizes ("A4", "A3
 * landscape") and how large an image prints. In mm, portrait (width ≤ height). Pure.
 */

/** A size with a name: ISO A and B, US paper, and the usual book trims (book-designer.md §4). */
export const PAPER_SIZES = [
  { id: "a3", width: 297, height: 420 },
  { id: "a4", width: 210, height: 297 },
  { id: "a5", width: 148, height: 210 },
  { id: "a6", width: 105, height: 148 },
  { id: "b5", width: 176, height: 250 },
  { id: "letter", width: 215.9, height: 279.4 },
  { id: "legal", width: 215.9, height: 355.6 },
  { id: "tabloid", width: 279.4, height: 431.8 },
  { id: "royal", width: 156, height: 234 },
  { id: "152x229", width: 152, height: 229 },
  { id: "140x216", width: 140, height: 216 },
  { id: "demy", width: 138, height: 216 },
  { id: "127x203", width: 127, height: 203 },
] as const;

export type PaperId = (typeof PAPER_SIZES)[number]["id"];

/** Pages of one size in a document, in mm as they're read (turned as the page is shown). */
export interface PageSize {
  readonly width: number;
  readonly height: number;
  /** How many of the document's pages are this size. */
  readonly pages: number;
}

/** How far a page may be from a named size, in mm either way, and still be called by its name. */
export const PAPER_TOLERANCE = 1;

/** A page's named size, either way round (`landscape` when it's wider than tall); or null. */
export function paperOf(width: number, height: number): { id: PaperId; landscape: boolean } | null {
  const [short, long] = width <= height ? [width, height] : [height, width];
  const found = PAPER_SIZES.find(
    (p) =>
      Math.abs(p.width - short) <= PAPER_TOLERANCE && Math.abs(p.height - long) <= PAPER_TOLERANCE,
  );
  return found ? { id: found.id, landscape: width > height } : null;
}

/** The largest named size that fits in `width` × `height` mm, either way round; or null. */
export function largestPaperWithin(width: number, height: number): PaperId | null {
  const [short, long] = width <= height ? [width, height] : [height, width];
  let best: (typeof PAPER_SIZES)[number] | null = null;
  for (const p of PAPER_SIZES)
    if (
      p.width <= short + PAPER_TOLERANCE &&
      p.height <= long + PAPER_TOLERANCE &&
      (!best || p.width * p.height > best.width * best.height)
    )
      best = p;
  return best?.id ?? null;
}

/** Points (1/72 in) in mm. */
export const mmFromPoints = (pt: number) => (pt * 25.4) / 72;

/** The resolution a picture is printed at, in dots per inch (book-designer.md §6.2). */
export const PRINT_DPI = 300;

/**
 * Page sizes found page by page, gathered: pages within half a millimeter of each other count as
 * one size, kept as its first page measured (to 0.1 mm), in the order first seen.
 */
export function gatherPageSizes(pages: readonly { width: number; height: number }[]): PageSize[] {
  const sizes: { width: number; height: number; pages: number }[] = [];
  for (const page of pages) {
    const same = sizes.find(
      (s) => Math.abs(s.width - page.width) <= 0.5 && Math.abs(s.height - page.height) <= 0.5,
    );
    if (same) same.pages++;
    else
      sizes.push({
        width: Math.round(page.width * 10) / 10,
        height: Math.round(page.height * 10) / 10,
        pages: 1,
      });
  }
  return sizes;
}
