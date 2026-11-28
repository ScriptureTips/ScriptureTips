/**
 * The book format: a short hash of what a book description (`book.json`) means to the templates
 * that render it, the description's types (`book.ts`) and the Typst templates. The app and a
 * worker each work it out from their own copy of this package, and the app gives a job only to a
 * worker whose format is its own, so a worker of another release never renders with other
 * templates (apps/api/src/workers). Derived, never set by hand, so it can't be forgotten.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { TEMPLATES, templatePath } from "./templates.ts";

let format: string | undefined;

export function bookFormat(): string {
  if (format) return format;
  const hash = createHash("sha256");
  const files = [
    new URL("./book.ts", import.meta.url).pathname,
    ...TEMPLATES.map((t) => templatePath(t)),
  ];
  for (const file of files) hash.update(readFileSync(file)).update("\0");
  format = hash.digest("hex").slice(0, 16);
  return format;
}
