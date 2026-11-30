// A saddle-stitched book's sheets (book-designer.md §4): the interior (print.pdf, padded to a
// multiple of 4) laid out two pages to a side, in printing order, centered on the chosen paper
// turned landscape, with crop marks at the corners and fold marks at the middle. The pages are
// trimmed: their bleed isn't printed. Print on both sides, flipping on the short edge; fold each
// booklet's sheets together and staple at the fold.
// Compile: typst compile --input paper-width=<mm> --input paper-height=<mm> booklets.typ booklets.pdf
//
// Reads book.json (the trim size and bleed), print.pdf and sides.json (packages/book `sheetSides`:
// each side's left and right page numbers).

#let book = json("book.json")
#let f = book.format
#let sides = json("sides.json")
#let W = f.width * 1mm
#let H = f.height * 1mm
#let b = f.bleed * 1mm
#let paper-w = float(sys.inputs.at("paper-width")) * 1mm
#let paper-h = float(sys.inputs.at("paper-height")) * 1mm
// Crop marks start this far from the trim and are this long, where the paper has room.
#let gap = 3mm
#let mark = 5mm
#let stroke = 0.25pt

#set document(title: book.title)
// Landscape: the paper's long side across.
#set page(width: calc.max(paper-w, paper-h), height: calc.min(paper-w, paper-h), margin: 0pt)

// One page of print.pdf, cut to its trim size.
#let slot(n) = box(width: W, height: H, clip: true, place(dx: -b, dy: -b, image("print.pdf", page: n, width: W + 2 * b)))

#let marks = {
  let x0 = 0pt
  let x1 = 2 * W
  let y0 = 0pt
  let y1 = H
  for x in (x0, x1) {
    for (y, dir) in ((y0, -1), (y1, 1)) {
      // Down (or up) from each corner, and out to the side.
      place(dx: x, dy: y + dir * gap, line(length: mark, angle: dir * 90deg, stroke: stroke))
      let side = if x == x0 { -1 } else { 1 }
      place(dx: x + side * gap, dy: y, line(length: mark, angle: if side == 1 { 0deg } else { 180deg }, stroke: stroke))
    }
  }
  // The fold, above and below.
  place(dx: W, dy: -gap, line(length: mark, angle: -90deg, stroke: stroke))
  place(dx: W, dy: H + gap, line(length: mark, angle: 90deg, stroke: stroke))
}

#for (i, side) in sides.enumerate() {
  if i > 0 { pagebreak() }
  place(center + horizon, box(width: 2 * W, height: H, {
    place(dx: 0pt, dy: 0pt, slot(side.left))
    place(dx: W, dy: 0pt, slot(side.right))
    marks
  }))
}
