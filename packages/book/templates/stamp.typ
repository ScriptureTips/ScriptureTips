// The arranged print (book-designer.md §6.6): the text's pages as book.typ set them (with
// `stamp=true`, no page numbers), in the order the arrangement gives, with picture and blank pages
// between them, and the page numbers stamped where page.typ puts them. Picture and blank pages are
// counted but not numbered. The reading PDF's books are bookmarked again here: a page taken from
// another PDF keeps its text, but not its bookmarks.
// Compile: typst compile --input source=<text.pdf> [--input reading=true]
//   [--input inner-extra=<mm>] stamp.typ <out.pdf>
//
// Reads book.json and stamp.json: `pages`, in order, each `{kind: "text", text, number, books}`
// (`text` the page in the source, from 1; `number` what's printed on it, or null; `books` the
// books it opens), `{kind: "blank"}` or `{kind: "picture", insert, page}`.

#import "page.typ": *
#let plan = json("stamp.json")
#let source = sys.inputs.at("source")

#set document(title: book.title)
#set page(..page-setup)

#for (i, pg) in plan.pages.enumerate() {
  let p = i + 1
  let number = if pg.kind == "text" and pg.number != none { str(pg.number) } else { none }
  page(
    background: if pg.kind == "text" {
      place(top + left, image(source, page: pg.text, width: W + 2 * b, height: H + 2 * b))
    },
    header: page-line(p, true, number: number),
    footer: page-line(p, false, number: number),
    {
      // Picture pages are designed later (book-designer.md §6.6): blank until then.
      if pg.kind == "text" {
        for name in pg.at("books", default: ()) {
          place(hide(heading(outlined: false, bookmarked: true, name)))
        }
      }
      box()
    },
  )
}
