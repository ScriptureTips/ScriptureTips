// The arranged print (book-designer.md §6.6): the text's pages as book.typ set them (with
// `stamp=true`, no page numbers), in the order the arrangement gives, with picture and blank pages
// between them, and the page numbers stamped where page.typ puts them. Picture and blank pages are
// counted but not numbered. The reading PDF's books are bookmarked again here: a page taken from
// another PDF keeps its text, but not its bookmarks.
// Compile: typst compile --input source=<text.pdf> [--input reading=true]
//   [--input inner-extra=<mm>] [--input mirror=<mirrored.pdf>] stamp.typ <out.pdf>
//
// Reads book.json and stamp.json: `pages`, in order, each `{kind: "text", text, number, books}`
// (`text` the page in the source, from 1; `number` what's printed on it, or null; `books` the
// books it opens; with `mirrored`, taken from `mirror`, the text set on the other side, which has a
// blank page first), `{kind: "blank"}`, `{kind: "back", insert, design}` (the empty page before
// picture leaves, with the user's design) or `{kind: "picture", insert, page, design}`. A picture
// page's `design` is none (blank) or `{file, page, fit, area, caption}`: `file` the document in
// this directory (none where it's gone), `page` its PDF page, `fit` "fill" (covers the area,
// cropped) or "fit" (whole inside it), `area` "bleed" (out to the bleed edge, the trim edge in the
// reading PDF) or "margins" (inside the page's margins), `caption` printed under it. Or the design
// is `{layers}` (the designer's format, docs/designer.md §3), drawn back to front, each with its
// `box` in fractions of the trimmed page: `{type: "image", box, file, page, fit, zoom, focus}`
// (with `stretch`, the picture drawn that many times wider than its shape)
// (nothing drawn where `file` is none; with `crop: {file, x, y, w, h, sw, sh}` the part of it
// that shows, cut out by the worker: `x`..`h` fractions of the whole, `sw` × `sh` pixels) and `{type: "text", box, text, size, align, bold, italic,
// color}` (`size` in pt, lines 1.2 of it apart), and `{type: "border", box, svg}` (the border as the
// designer draws it, an SVG the box's size: data, drawn as an image); any may have a `rotation`, in degrees
// clockwise about its box's center. A design of layers with `spread: {half, bleed}` is a
// spread's (docs/designer.md §5.1): its boxes are fractions of both pages with their inner bleeds
// (`bleed` mm each) between them, and the page shows its `half`, "left" or "right". A design may carry `credits`, lines printed at the page's
// foot. All read as data: no user text is ever Typst source.

#import "page.typ": *
#let plan = json("stamp.json")
#let source = sys.inputs.at("source")
#let mirror = sys.inputs.at("mirror", default: none)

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

// Where a design's canvas lies across the page: its left edge, from the sheet's, and its width.
// A spread's is both trimmed pages with both inner bleeds between them; the left-hand page shows
// it out to its inner bleed edge, the right-hand page from its own (the next column of pixels).
#let canvas-of(d) = {
  let s = d.at("spread", default: none)
  if s == none { return (ox: b, cw: W) }
  let beta = s.bleed * 1mm
  (ox: if s.half == "left" { b } else { b - W - 2 * beta }, cw: 2 * W + 2 * beta)
}

// A layer's turn: degrees clockwise, none for 0.
#let turn(e) = e.at("rotation", default: 0) * 1deg

// Content placed at a box's top-left corner, turned about the box's center.
#let turned(e, x, y, w, h, body) = {
  let a = turn(e)
  if a == 0deg {
    place(top + left, dx: x, dy: y, body)
  } else {
    place(top + left, dx: x, dy: y, box(width: w, height: h, rotate(a, origin: center + horizon, reflow: false, body)))
  }
}

// A picture layer: its frame, carried out to the bleed edge on each side its box reaches the
// page's edge (the reading PDF has no bleed; nor is a turned frame), the picture drawn in it as
// the designer's `drawnPicture` does, cropped to it, and then the frame turned.
#let picture-layer(e, c) = context {
  let r = e.box
  // Sums of fractions fall short of 1 now and then (0.7 + 0.3).
  let near = 1e-9
  let x0 = c.ox + r.x * c.cw
  let y0 = b + r.y * H
  let x1 = x0 + r.w * c.cw
  let y1 = y0 + r.h * H
  let flat = turn(e) == 0deg
  if flat and r.x <= near { x0 = calc.min(x0, 0mm) }
  if flat and r.y <= near { y0 = calc.min(y0, 0mm) }
  if flat and r.x + r.w >= 1 - near { x1 = calc.max(x1, W + 2 * b) }
  if flat and r.y + r.h >= 1 - near { y1 = calc.max(y1, H + 2 * b) }
  let fw = x1 - x0
  let fh = y1 - y0
  // A picture cut down to what the frame shows (apps/pdf-worker crop.ts): the whole picture is
  // laid out by its size in pixels, and the crop drawn over the part of it that it is.
  let crop = e.at("crop", default: none)
  let natural = if crop == none { measure(image(e.file, page: e.page)) } else { (width: crop.sw * 1pt, height: crop.sh * 1pt) }
  // A stretched picture is fitted, zoomed and placed as a picture of its stretched shape.
  let source = (width: natural.width * e.at("stretch", default: 1), height: natural.height)
  let across = fw / source.width
  let down = fh / source.height
  let scale = (if e.fit == "fill" { calc.max(across, down) } else { calc.min(across, down) }) * e.zoom
  let width = source.width * scale
  let height = source.height * scale
  let dx = (fw - width) * e.focus.x
  let dy = (fh - height) * e.focus.y
  turned(e, x0, y0, fw, fh, box(width: fw, height: fh, clip: true, if crop == none {
    place(top + left, dx: dx, dy: dy, image(e.file, page: e.page, width: width, height: height, fit: "stretch"))
  } else {
    place(top + left, dx: dx + width * crop.x, dy: dy + height * crop.y, image(crop.file, width: width * crop.w, height: height * crop.h, fit: "stretch"))
  }))
}

// A text layer: wrapped in its box's width, as tall as it needs, its line breaks kept; turned
// about its box's center.
#let text-layer(e, c) = turned(e, c.ox + e.box.x * c.cw, b + e.box.y * H, e.box.w * c.cw, e.box.h * H, block(
  width: e.box.w * c.cw,
  height: if turn(e) == 0deg { auto } else { e.box.h * H },
  breakable: false,
  {
    set text(
      font: book.fonts.body,
      size: e.size * 1pt,
      weight: if e.bold { "bold" } else { "regular" },
      style: if e.italic { "italic" } else { "normal" },
      fill: rgb(e.color),
      hyphenate: false,
      top-edge: 0.9em,
      bottom-edge: -0.3em,
    )
    set par(justify: e.align == "justify", leading: 0pt)
    set align(if e.align == "center" { center } else if e.align == "right" { right } else { left })
    par(e.text.replace("\r\n", "\n").replace("\r", "\n").split("\n").join(linebreak()))
  },
))

// A border layer: its SVG stretched over its box, turned about its center.
#let border-layer(e, c) = {
  let w = e.box.w * c.cw
  let h = e.box.h * H
  turned(e, c.ox + e.box.x * c.cw, b + e.box.y * H, w, h, image(bytes(e.svg), format: "svg", width: w, height: h, fit: "stretch"))
}

// A page of layers, back to front.
#let layers(d) = {
  let c = canvas-of(d)
  for l in d.layers {
    if l.type == "text" { text-layer(l, c) } else if l.type == "border" { border-layer(l, c) } else if l.file != none { picture-layer(l, c) }
  }
}

// The credit lines a page's pictures ask for, small and centered at the foot of the page (clear of
// the binding on either side), inside the trim, on white so they read over a picture.
#let credit-lines(lines) = place(bottom + center, dy: -(b + 4mm), box(
  fill: white,
  inset: (x: 1.5pt, y: 1pt),
  text(font: book.fonts.body, size: 6pt, fill: black, lines.join(" · ")),
))

#for (i, pg) in plan.pages.enumerate() {
  let p = i + 1
  let number = if pg.kind == "text" and pg.number != none { str(pg.number) } else { none }
  let design = if pg.kind == "picture" or pg.kind == "back" { pg.design }
  // A design of layers, or of one document.
  let designed = design != none and "layers" in design
  let single = design != none and not designed
  let credits = if design != none { design.at("credits", default: ()) } else { () }
  page(
    foreground: if credits.len() > 0 { credit-lines(credits) },
    background: if pg.kind == "text" {
      // The mirrored text's page `n` is after its blank one.
      let (file, at) = if pg.at("mirrored", default: false) { (mirror, pg.text + 1) } else { (source, pg.text) }
      place(top + left, image(file, page: at, width: W + 2 * b, height: H + 2 * b))
    } else if designed {
      layers(design)
    } else if single and design.area == "bleed" {
      picture(design)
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
      if single and design.file != none {
        let d = design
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
