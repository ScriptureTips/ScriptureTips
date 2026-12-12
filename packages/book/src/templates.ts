/**
 * The Typst templates that render a book description (`book.json`) to PDF: `book.typ` the
 * interior, `cover.typ` the cover, whose spine width comes from the interior's page count
 * (`--input pages=N`), `stamp.typ` the arranged print with its page numbers (both set their pages
 * with `page.typ`), and `booklets.typ` the arranged pages on the user's sheets of paper: a
 * saddle-stitched book's two to a side in printing order, or one to a side for a book of single
 * leaves with a sheet chosen. Stored with each build beside its `book.json`, so a build can be
 * downloaded and compiled again as it was.
 */

export const TEMPLATES = [
  "book.typ",
  "page.typ",
  "stamp.typ",
  "cover.typ",
  "booklets.typ",
] as const;

export const templatePath = (name: (typeof TEMPLATES)[number]) =>
  new URL(`../templates/${name}`, import.meta.url).pathname;
