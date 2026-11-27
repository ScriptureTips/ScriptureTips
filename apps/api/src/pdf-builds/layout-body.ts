import { BINDINGS } from "@scripturetips/book";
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
        color: z.boolean(),
      })
      .strict(),
    fonts: z.object({ body: FontName, hebrew: FontName }).strict(),
  })
  .strict();
