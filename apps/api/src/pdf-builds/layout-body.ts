import {
  BINDINGS,
  contentChoice,
  DEFAULT_HEAD,
  DEFAULT_NUMBERS,
  DEFAULT_PLACE,
  type LayoutSettings,
  type PaperId,
  type PrintSettings,
  type SheetPlace,
} from "@scripturetips/book";
import { z } from "zod";

// The shape only: what the values may be is `checkLayout`'s, which says what's wrong.
const Size = z.number();
const FontName = z.string().max(80);
const Ids = z.array(z.string().max(100)).max(20_000);
const ById = z.record(z.string().max(100), Ids);

/**
 * What of the release is left out, and the books' order (packages/book `ContentChoice`): kept to
 * the ids the release has by the API (`withinRelease`).
 */
const ContentBody = z
  .object({
    books: Ids.optional(),
    order: Ids.optional(),
    notes: ById.optional(),
    annotations: ById.optional(),
    // Translator's notes left out one by one: by book, `chapter:verse:position` (`noteEntry`).
    entries: z.record(z.string().max(20), z.array(z.string().max(30)).max(20_000)).optional(),
  })
  .strict();

/** A sheet's paper, and where on it the page goes (checked by `checkLayout`). */
const sheetPaper = {
  paper: z.string().max(20) as z.ZodType<PaperId | "custom">,
  width: Size,
  height: Size,
  at: (z.string().max(20) as z.ZodType<SheetPlace>).optional(),
  offsetX: Size.optional(),
  offsetY: Size.optional(),
};
const BookletBody = z.object({ sheets: Size, ...sheetPaper }).strict();
const SheetBody = z.object(sheetPaper).strict();

/**
 * The place left out at the center and a compensation at 0, so the same sheet is always kept the
 * same way.
 */
function placed<
  T extends {
    at?: SheetPlace | undefined;
    offsetX?: number | undefined;
    offsetY?: number | undefined;
  },
>(sheet: T) {
  const { at, offsetX, offsetY, ...rest } = sheet;
  return {
    ...rest,
    ...(at && at !== DEFAULT_PLACE ? { at } : {}),
    ...(offsetX ? { offsetX } : {}),
    ...(offsetY ? { offsetY } : {}),
  };
}

/** An edition build's layout settings as a request sends them, whole. */
export const LayoutBody = z
  .object({
    format: z
      .object({
        width: Size,
        height: Size,
        bleed: Size,
        margins: z.object({ top: Size, bottom: Size, inner: Size, outer: Size }).strict(),
        gutter: Size,
        fontSize: Size,
        leading: Size,
        caliper: Size,
        binding: z.enum(BINDINGS),
        booklet: BookletBody.optional(),
        sheet: SheetBody.optional(),
        color: z.boolean(),
        // Checked by `checkLayout` (unknown-position), as the other values are.
        numbers: z.string().max(20).optional(),
        head: z.string().max(20).optional(),
      })
      .strict(),
    fonts: z.object({ body: FontName, hebrew: FontName }).strict(),
    content: ContentBody.optional(),
  })
  .strict()
  // Left out rather than undefined, for the bindings they aren't for (the booklet a saddle
  // stitch's, the sheet the others') or at their defaults (the positions), so the settings are
  // kept as they were before these existed.
  .transform(
    ({ format: { booklet, sheet, numbers, head, ...format }, fonts, content }): LayoutSettings => {
      const n = numbers as LayoutSettings["format"]["numbers"];
      const h = head as LayoutSettings["format"]["head"];
      const chosen = contentChoice(content);
      return {
        format: {
          ...format,
          ...(booklet && format.binding === "saddle" ? { booklet: placed(booklet) } : {}),
          ...(sheet && format.binding !== "saddle" ? { sheet: placed(sheet) } : {}),
          ...(n && n !== DEFAULT_NUMBERS ? { numbers: n } : {}),
          ...(h && h !== DEFAULT_HEAD ? { head: h } : {}),
        },
        fonts,
        ...(chosen ? { content: chosen } : {}),
      };
    },
  );

/** How a release is printed (packages/book `PrintSettings`); `checkLayout` checks the values. */
export const PrintBody = z
  .object({
    binding: z.enum(BINDINGS),
    caliper: Size,
    booklet: BookletBody.optional(),
    sheet: SheetBody.optional(),
  })
  .strict()
  .transform(
    ({ booklet, sheet, ...print }): PrintSettings => ({
      ...print,
      ...(booklet ? { booklet: placed(booklet) } : {}),
      ...(sheet && print.binding !== "saddle" ? { sheet: placed(sheet) } : {}),
    }),
  );
