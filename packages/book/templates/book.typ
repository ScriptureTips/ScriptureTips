// The interior (book-designer.md §9): lays out the neutral book description in book.json
// (packages/book). Every page is the trim size plus bleed on all sides, so a full-bleed page
// prints to the trimmed edge. Compile: typst compile --font-path <fonts> book.typ book.pdf
//
// Inputs: `inner-extra` (mm the inner margin widens for the page count); `reading=true` for the
// reading PDF (§6.1: no bleed, the same margin on both sides, the books bookmarked); `first=left`
// for a preview whose first page is a left-hand one (a blank page comes before it);
// `blank-pages` (a saddle-stitched book's) blank pages at the end, to make the page count a
// multiple of 4.

#let book = json("book.json")
#let f = book.format
#let reading = sys.inputs.at("reading", default: "false") == "true"
#let b = if reading { 0mm } else { f.bleed * 1mm }
#let W = f.width * 1mm
#let H = f.height * 1mm
#let gutter = f.gutter * 1mm
#let center-width = 12mm
// The inner margin widens with the page count (the worker sets the book again with it).
#let inner-print = (f.margins.inner + float(sys.inputs.at("inner-extra", default: "0"))) * 1mm
#let inner = if reading { (inner-print + f.margins.outer * 1mm) / 2 } else { inner-print }
#let outer = if reading { inner } else { f.margins.outer * 1mm }

#set document(title: book.title)
#set page(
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
#set text(font: book.fonts.body, size: f.fontSize * 1pt, lang: "en", hyphenate: true)
#set par(justify: true, leading: (f.leading - f.fontSize) * 1pt + 0.2em, spacing: (f.leading - f.fontSize) * 1pt + 0.2em)
#set footnote(numbering: "a")
#set footnote.entry(separator: line(length: 25%, stroke: 0.4pt), gap: 0.3em, indent: 0em)
#show footnote.entry: set text(size: 0.78em)
#show footnote.entry: set par(leading: 0.3em, justify: false)

// The verse range of the page: "Genesis 1:1–2:3". Each verse updates `current`; the head reads
// it at the top of the page and at the page's foot (a marker the footer leaves). Querying every
// verse from every page instead is quadratic, and a whole Bible never finishes.
#let current = state("verse", none)
#let page-end() = context [#metadata(here().page())<page-end>]
#let running-head() = context {
  let p = here().page()
  let end = query(<page-end>).find(e => e.value == p)
  let last = if end != none { current.at(end.location()) } else { current.get() }
  if last == none { return }
  let first = current.get()
  // A page that opens a book starts at its first verse, not the last of the book before.
  if first == none or first.book != last.book { first = (book: last.book, cv: last.cv.split(":").first() + ":1") }
  let range = if first.cv == last.cv {
    first.book + " " + first.cv
  } else if first.cv.split(":").first() == last.cv.split(":").first() {
    first.book + " " + first.cv + "–" + last.cv.split(":").last()
  } else {
    first.book + " " + first.cv + "–" + last.cv
  }
  set text(size: 0.85em)
  if calc.even(p) [#str(p) #h(1fr) #smallcaps(range) #h(1fr)] else [#h(1fr) #smallcaps(range) #h(1fr) #str(p)]
}

// Notes in the center column, beside the line of their verse; pushed down so none overlap.
#let center-notes() = context {
  let p = here().page()
  let notes = query(<cnote>).filter(n => n.location().page() == p)
  if notes.len() == 0 { return }
  let x = b + (if calc.even(p) { outer } else { inner })
  let text-width = W - inner - outer
  let cx = x + (text-width - center-width) / 2
  let y = 0pt
  for n in notes {
    let body = block(width: center-width, text(size: 6pt, hyphenate: true, par(justify: false, leading: 0.25em)[*#n.value.ref* #n.value.text]))
    let ny = calc.max(n.location().position().y, y)
    place(top + left, dx: cx, dy: ny, body)
    y = ny + measure(body).height + 1.5pt
  }
}

#let plain(runs) = for r in runs {
  if r.t == "text" { r.text } else if r.t == "style" { plain(r.runs) } else if r.t == "idiom" { plain(r.runs) } else { "" }
}

#let render(runs, name, notes, words: false) = for r in runs {
  if r.t == "text" {
    // With `words`, one element per word and space, so a paragraph can be cut between words (the
    // drop cap); otherwise the text as it is, which is much cheaper to lay out.
    if words {
      for (i, w) in r.text.split(" ").enumerate() {
        if i > 0 [ ]
        w
      }
    } else { r.text }
  } else if r.t == "style" {
    let styled = render(r.runs, name, notes, words: words)
    if r.style == "italic" { emph(styled) } else if r.style == "bold" { strong(styled) } else { smallcaps(styled) }
  } else if r.t == "idiom" {
    [⸤#render(r.runs, name, notes, words: words)⸥]
  } else if r.t == "chapter" {
    current.update((book: name, cv: str(r.number) + ":1"))
    // A large numeral two lines tall. Typst has no drop cap that text wraps around yet
    // (pdf-engine-trial.md §3, follow-up 1).
    box(height: 0.75em, align(bottom, text(size: 2.3em, weight: "bold", baseline: 0.15em, str(r.number))))
    if r.at("mark", default: none) != none { super(size: 0.62em, r.mark) }
    h(0.2em)
  } else if r.t == "verse" {
    h(0.25em, weak: true)
    current.update((book: name, cv: r.cv))
    [#super(typographic: false, size: 0.62em, text(weight: "bold", r.label + r.at("mark", default: "")))]
    h(0.08em, weak: true)
  } else if r.t == "note" {
    if notes == "foot" {
      footnote[*#r.cv* #render(r.body, name, "none")]
    } else if notes == "center" {
      [#metadata((ref: r.cv, text: plain(r.body)))<cnote>#super(size: 0.6em, sym.dagger)]
    }
  } else if r.t == "designation" {
    [ (#r.text)]
  }
}

// A chapter's first paragraph opens with its number as a drop cap two lines tall, and the first
// two lines of text set beside it. Typst has no text that wraps around a shape, so the paragraph
// is cut: the words that fit in two lines of the width left of the numeral are found by measuring,
// set next to it, and the rest flows as the same paragraph (its last line stretched to the
// width, as the line before a wrapped one is). With under 4em beside the numeral, there's no drop
// cap.
#let drop-cap-par(first, rest-runs, name, notes) = {
  let body = render(rest-runs, name, notes, words: true)
  context layout(size => {
    let two = measure(block(width: size.width, par(justify: true)[Ag \ Ag])).height
    let cap-ratio = measure(text(size: 100pt, top-edge: "cap-height", bottom-edge: "baseline")[1]).height / 100pt
    let cap-size = two / cap-ratio
    let cap = text(size: cap-size, weight: "bold", top-edge: "cap-height", bottom-edge: "baseline", str(first.number))
    let cap = if first.at("mark", default: none) != none { [#cap#box(height: 0pt, align(top, text(size: 0.12 * cap-size, first.mark)))] } else { cap }
    let cw = measure(cap).width + 0.28em.to-absolute()
    let narrow = size.width - cw
    // Large type in a narrow column leaves no room for words beside the numeral (they would run
    // into the next column): an ordinary paragraph, opening with the large numeral.
    if narrow < 4em.to-absolute() {
      return par(first-line-indent: 0pt, render((first,) + rest-runs, name, notes))
    }
    let kids = if body.has("children") { body.children } else { (body,) }
    let space = [ ].func()
    let join(a, b) = kids.slice(a, b).join()
    let fits(k) = measure(block(width: narrow, par(justify: true, join(0, k)))).height <= two + 0.05pt
    // Two lines hold far fewer than 60 words and spaces: longer beginnings are never measured.
    let k = calc.min(kids.len(), 60)
    if not fits(k) {
      // The most children that fit: binary search (a longer prefix never fits better).
      let lo = 1
      let hi = k
      while lo < hi - 1 {
        let mid = calc.quo(lo + hi, 2)
        if fits(mid) { lo = mid } else { hi = mid }
      }
      k = lo
    }
    // Leading spaces of the rest, and trailing ones of the beginning, are dropped.
    while k > 1 and kids.at(k - 1).func() == space { k -= 1 }
    let rest-from = k
    while rest-from < kids.len() and kids.at(rest-from).func() == space { rest-from += 1 }
    let has-rest = rest-from < kids.len()
    block(breakable: false, above: 0.35em.to-absolute() + 2pt, below: 0pt,
      grid(columns: (cw, narrow), column-gutter: 0pt,
        align(top + left, cap),
        par(justify: true, { join(0, k); if has-rest { linebreak(justify: true) } })))
    if has-rest {
      v(par.leading)
      par(first-line-indent: 0pt, join(rest-from, kids.len()))
    }
  })
}

#let scripture(el) = {
  set page(columns: 2, header: running-head(), footer: page-end(), foreground: if el.notes == "center" { center-notes() })
  set columns(gutter: if el.notes == "center" { center-width + 2 * gutter } else { gutter })
  // The book's name, as a bookmark in the PDF's outline only.
  place(hide(heading(outlined: false, bookmarked: true, el.name)))
  place(top + center, scope: "parent", float: true, clearance: 4mm, text(size: 1.8em, smallcaps(el.name)))
  for c in el.chapters {
    counter(footnote).update(0)
    for blk in c.blocks {
      if blk.kind == "heading" {
        block(above: 0.9em, below: 0.4em, sticky: true, align(center, text(style: "italic", render(blk.runs, el.headName, el.notes))))
      } else if blk.kind == "break" {
        v(0.4em)
      } else if blk.kind == "paragraph" and blk.runs.len() > 0 and blk.runs.first().t == "chapter" {
        current.update((book: el.headName, cv: str(blk.runs.first().number) + ":1"))
        drop-cap-par(blk.runs.first(), blk.runs.slice(1), el.headName, el.notes)
      } else if blk.kind == "paragraph" {
        par(first-line-indent: (amount: 1em, all: true), render(blk.runs, el.headName, el.notes))
      } else {
        let indent = if blk.kind == "poetry1" { 1em } else { 2em }
        par(justify: false, hanging-indent: 2em, first-line-indent: 0em, [#h(indent)#render(blk.runs, el.headName, el.notes)])
      }
    }
  }
}

#if sys.inputs.at("first", default: "right") == "left" { pagebreak() }

#for el in book.body {
  if el.type == "title" {
    set page(header: none, columns: 1)
    align(center + horizon, {
      text(size: 2.4em, smallcaps(book.title))
      v(1em)
      text(size: 1.1em, style: "italic", book.subtitle)
    })
    pagebreak()
  } else if el.type == "credits" {
    set page(header: none, columns: 1)
    align(bottom, {
      set text(size: 0.8em)
      for c in book.credits { par(justify: false, c) }
    })
    pagebreak()
  } else if el.type == "scripture" {
    scripture(el)
  }
}

// A saddle-stitched book's blank pages at the end: no running head or page number.
#let blank-pages = int(sys.inputs.at("blank-pages", default: "0"))
#if blank-pages > 0 {
  set page(header: none, footer: none, columns: 1, foreground: none)
  for i in range(blank-pages) {
    pagebreak()
    box()
  }
}
