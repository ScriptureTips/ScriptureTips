import { BINDINGS, type LayoutSettings, type PaperId } from "@scripturetips/book";
import { z } from "zod";

// The shape only: what the values may be is `checkLayout`'s, which says what's wrong.
const Size = z.number();
const FontName = z.string().max(80);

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
      })
      .strict(),
    fonts: z.object({ body: FontName, hebrew: FontName }).strict(),
  })
  .strict()
  // Left out rather than undefined, and for any binding but a saddle stitch, so the settings'
  // key (their checkpoint) is the same as without it.
  .transform(
    ({ format: { booklet, ...format }, fonts }): LayoutSettings => ({
      format: booklet && format.binding === "saddle" ? { ...format, booklet } : format,
      fonts,
    }),
  );
