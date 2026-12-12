// The arranged pages laid out on the user's sheets of paper (book-designer.md §4, §6.6), with crop
// marks where a sheet is to be cut:
//
// - A saddle-stitched book's sheets (booklets.pdf): print.pdf (padded to a multiple of 4) two pages
//   to a side, in printing order, on the paper turned landscape, with fold marks at the middle. The
//   pages are trimmed: their bleed isn't printed. Fold each booklet's sheets together and staple at
//   the fold.
// - The sheets of a book of single leaves, `leaves=true` (print.pdf itself, where the user chose a
//   sheet): the arranged pages (`source`), a page to a side with its bleed, on the paper the way
//   round it's given.
//
// The pages go `at-x` of the way along the room the paper leaves across, and `at-y` of the way down
// (packages/book `placeAt`; the middle by default). Every second side is a sheet's back, mirrored
// across, so it falls behind its front: print on both sides, flipping on the sheet's upright edge
// (the short edge of a landscape sheet, the long edge of a tall one). An edge of the pages against
// the sheet's edge needs no cutting, so it has no marks (nor any bleed past it).
// `shift-x` and `shift-y` are the user's compensation for their printer, in mm: the pages and their
// marks move that far right and down, the same on every side. Which edges are cut is still judged
// by where the pages were asked to go.
// Compile: typst compile --input paper-width=<mm> --input paper-height=<mm> [--input at-x=<0..1>]
//   [--input at-y=<0..1>] [--input shift-x=<mm>] [--input shift-y=<mm>] [--input leaves=true --input source=<pages.pdf> --input pages=<n>]
//   booklets.typ <out.pdf>
//
// Reads book.json (the trim size and bleed), the source PDF and, for a saddle stitch, sides.json
// (packages/book `sheetSides`: each side's left and right page numbers).

#let book = json("book.json")
#let f = book.format
#let leaves = sys.inputs.at("leaves", default: "false") == "true"
#let source = sys.inputs.at("source", default: "print.pdf")
// Each side's pages, left to right.
#let sides = if leaves {
  range(1, int(sys.inputs.at("pages")) + 1).map(n => (n,))
} else {
  json("sides.json").map(s => (s.left, s.right))
}
#let across = if leaves { 1 } else { 2 }
#let W = f.width * 1mm
#let H = f.height * 1mm
#let b = f.bleed * 1mm
#let paper-w = float(sys.inputs.at("paper-width")) * 1mm
#let paper-h = float(sys.inputs.at("paper-height")) * 1mm
// A booklet's paper is turned landscape (its long side across).
#let sheet-w = if leaves { paper-w } else { calc.max(paper-w, paper-h) }
#let sheet-h = if leaves { paper-h } else { calc.min(paper-w, paper-h) }
#let at-x = float(sys.inputs.at("at-x", default: "0.5"))
#let at-y = float(sys.inputs.at("at-y", default: "0.5"))
#let shift-x = float(sys.inputs.at("shift-x", default: "0")) * 1mm
#let shift-y = float(sys.inputs.at("shift-y", default: "0")) * 1mm
// The pages together, trimmed.
#let cw = across * W
// Crop marks start this far from the trim (past any bleed printed) and are this long, where the
// paper has room.
#let gap = if leaves { calc.max(3mm, b) } else { 3mm }
#let mark = 5mm
#let stroke = 0.25pt

#set document(title: book.title)
#set page(width: sheet-w, height: sheet-h, margin: 0pt)

// One page of the source: a leaf's with its bleed, a booklet's cut to its trim size.
#let slot(n) = {
  // Both sides given: with the width alone, Typst cuts the image to the room left, losing the
  // bleed above and below and printing the page that much too high.
  let page = place(dx: -b, dy: -b, image(source, page: n, width: W + 2 * b, height: H + 2 * b))
  if leaves { page } else { box(width: W, height: H, clip: true, page) }
}

// The marks of the edges to be cut, for the pages with their top left corner `x` from the sheet's
// left and `y` from its top.
#let marks(x, y) = {
  let near = 0.01mm
  // A cut down the sheet is marked above and below the pages.
  for (at, cut) in ((0pt, x > near), (cw, x + cw < sheet-w - near)) {
    if cut {
      place(dx: at, dy: -gap, line(length: mark, angle: -90deg, stroke: stroke))
      place(dx: at, dy: H + gap, line(length: mark, angle: 90deg, stroke: stroke))
    }
  }
  // A cut across it, to both sides.
  for (at, cut) in ((0pt, y > near), (H, y + H < sheet-h - near)) {
    if cut {
      place(dx: -gap, dy: at, line(length: mark, angle: 180deg, stroke: stroke))
      place(dx: cw + gap, dy: at, line(length: mark, angle: 0deg, stroke: stroke))
    }
  }
  // The fold, above and below.
  if across == 2 {
    place(dx: W, dy: -gap, line(length: mark, angle: -90deg, stroke: stroke))
    place(dx: W, dy: H + gap, line(length: mark, angle: 90deg, stroke: stroke))
  }
}

#for (i, side) in sides.enumerate() {
  if i > 0 { pagebreak() }
  // A back (every second side) is mirrored across.
  let x = (sheet-w - cw) * if calc.odd(i) { 1 - at-x } else { at-x }
  let y = (sheet-h - H) * at-y
  place(top + left, dx: x + shift-x, dy: y + shift-y, box(width: cw, height: H, {
    for (k, n) in side.enumerate() {
      place(top + left, dx: k * W, slot(n))
    }
    marks(x, y)
  }))
}
