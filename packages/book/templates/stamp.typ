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
// books it opens), `{kind: "blank"}` or `{kind: "picture", insert, page, design}`. A picture
// page's `design` is none (blank) or `{file, page, fit, area, caption}`: `file` the document in
// this directory (none where it's gone), `page` its PDF page, `fit` "fill" (covers the area,
// cropped) or "fit" (whole inside it), `area` "bleed" (out to the bleed edge, the trim edge in the
// reading PDF) or "margins" (inside the page's margins), `caption` printed under it. All read as
// data: no user text is ever Typst source.

#import "page.typ": *
#let plan = json("stamp.json")
#let source = sys.inputs.at("source")

#set document(title: book.title)
#set page(..page-setup)

// A picture page's document as its design places it. In the margins it fills the room the margins
// leave, less a line or two for the caption; at the bleed it covers the page, caption over its
// bottom margin.
#let picture(d) = {
  let placed(w, h) = image(d.file, page: d.page, width: w, height: h, fit: if d.fit == "fill" { "cover" } else { "contain" })
  if d.file == none { return box() }
  if d.area == "bleed" {
    return place(top + left, placed(W + 2 * b, H + 2 * b))
  }
  none
}

#for (i, pg) in plan.pages.enumerate() {
  let p = i + 1
  let number = if pg.kind == "text" and pg.number != none { str(pg.number) } else { none }
  page(
    background: if pg.kind == "text" {
      place(top + left, image(source, page: pg.text, width: W + 2 * b, height: H + 2 * b))
    } else if pg.kind == "picture" and pg.design != none and pg.design.area == "bleed" {
      picture(pg.design)
    },
    header: page-line(p, true, number: number),
    footer: page-line(p, false, number: number),
    {
      if pg.kind == "text" {
        for name in pg.at("books", default: ()) {
          place(hide(heading(outlined: false, bookmarked: true, name)))
        }
      }
      // A picture page: its document inside the margins, with the caption under it; at the bleed
      // the document is the page's background, and only the caption is set here.
      if pg.kind == "picture" and pg.design != none and pg.design.file != none {
        let d = pg.design
        let caption = d.caption != ""
        set text(font: book.fonts.body, size: f.fontSize * 1pt)
        block(width: 100%, height: 100%, {
          if d.area == "margins" {
            let room = if caption { 100% - 3em } else { 100% }
            place(top + center, image(d.file, page: d.page, width: 100%, height: room, fit: if d.fit == "fill" { "cover" } else { "contain" }))
          }
          if caption { place(bottom + center, align(center, d.caption)) }
        })
      } else {
        box()
      }
    },
  )
}
