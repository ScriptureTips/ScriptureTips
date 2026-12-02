// The page shared by book.typ (the text) and stamp.typ (the page numbers stamped on it after the
// print is arranged, book-designer.md §6.6): its size and margins, and where the page number and
// running head go. Both set the page with it, so a stamped number lands where the text left room.
//
// Inputs: `inner-extra` (mm the inner margin widens for the page count); `reading=true` for the
// reading PDF (no bleed, the same margin on both sides).

#let book = json("book.json")
#let f = book.format
#let reading = sys.inputs.at("reading", default: "false") == "true"
#let b = if reading { 0mm } else { f.bleed * 1mm }
#let W = f.width * 1mm
#let H = f.height * 1mm
#let inner-print = (f.margins.inner + float(sys.inputs.at("inner-extra", default: "0"))) * 1mm
#let inner = if reading { (inner-print + f.margins.outer * 1mm) / 2 } else { inner-print }
#let outer = if reading { inner } else { f.margins.outer * 1mm }
#let numbers-at = f.at("numbers", default: "top-outer")
#let head-at = f.at("head", default: "top-center")

#let page-setup = (
  width: W + 2 * b,
  height: H + 2 * b,
  margin: (
    top: f.margins.top * 1mm + b,
    bottom: f.margins.bottom * 1mm + b,
    inside: inner + b,
    outside: outer + b,
  ),
  binding: left,
)

// The line at the top or the bottom of page `p` (from 1: odd pages are right-hand), with the page
// number and the running head where they're chosen to go. `number` and `head` are none where
// there's none to show.
#let page-line(p, top, number: none, head: none) = {
  let edge = if top { "top" } else { "bottom" }
  let outer-side = if calc.even(p) { left } else { right }
  let side(at) = if at.ends-with("outer") { outer-side } else { center }
  // Sized from book.json, not the caller's text: stamp.typ sets none of its own.
  set text(font: book.fonts.body, size: f.fontSize * 0.85pt)
  block(width: 100%, height: 1em, {
    if head != none and head-at.starts-with(edge) { place(side(head-at) + horizon, smallcaps(head)) }
    if number != none and numbers-at.starts-with(edge) { place(side(numbers-at) + horizon, number) }
  })
}
