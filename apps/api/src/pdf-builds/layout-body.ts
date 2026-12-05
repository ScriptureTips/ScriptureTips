import {
  BINDINGS,
  contentChoice,
  DEFAULT_HEAD,
  DEFAULT_NUMBERS,
  type LayoutSettings,
  type PaperId,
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
        booklet: z
          .object({
            sheets: Size,
            paper: z.string().max(20) as z.ZodType<PaperId | "custom">,
            width: Size,
            height: Size,
          })
          .strict()
          .optional(),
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
  // Left out rather than undefined, and for any binding but a saddle stitch (the booklet) or at
  // their defaults (the positions), so the settings are kept as they were before these existed.
  .transform(
    ({ format: { booklet, numbers, head, ...format }, fonts, content }): LayoutSettings => {
      const n = numbers as LayoutSettings["format"]["numbers"];
      const h = head as LayoutSettings["format"]["head"];
      const chosen = contentChoice(content);
      return {
        format: {
          ...format,
          ...(booklet && format.binding === "saddle" ? { booklet } : {}),
          ...(n && n !== DEFAULT_NUMBERS ? { numbers: n } : {}),
          ...(h && h !== DEFAULT_HEAD ? { head: h } : {}),
        },
        fonts,
        ...(chosen ? { content: chosen } : {}),
      };
    },
  );

/** How a checkpoint is printed (packages/book `PrintSettings`); `checkLayout` checks the values. */
export const PrintBody = z
  .object({
    binding: z.enum(BINDINGS),
    caliper: Size,
    booklet: z
      .object({
        sheets: Size,
        paper: z.string().max(20) as z.ZodType<PaperId | "custom">,
        width: Size,
        height: Size,
      })
      .strict()
      .optional(),
  })
  .strict();
