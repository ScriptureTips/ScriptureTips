// The interior (book-designer.md §9): lays out the neutral book description in book.json
// (packages/book). Every page is the trim size plus bleed on all sides, so a full-bleed page
// prints to the trimmed edge. Compile: typst compile --font-path <fonts> book.typ book.pdf
//
// Inputs: those of page.typ (`inner-extra`, `reading=true` for the reading PDF: §6.1, the books
// bookmarked); `first=left` for a preview whose first page is a left-hand one (a blank page comes
// before it); `stamp=true` for a full build, whose page numbers are stamped later, on the
// arranged print (stamp.typ, book-designer.md §6.6): their place is left empty, and the text
// page's verses (`pages.json`: the first and last verse on each page, whether it's numbered, and
// the books it opens) are attached to the PDF for the arranging; `debug=notes` to check the notes
// at the pages' foot with `typst query`: each note drawn (`<fn-entry>`: its page and column, its
// mark's page and its room) and each column's paragraph (`<fn-drawn>`: the room it had, its
// height, and whether it had to be set closer).

#import "page.typ": *
#let gutter = f.gutter * 1mm
#let center-width = 12mm
#let stamp = sys.inputs.at("stamp", default: "false") == "true"
#let debug = sys.inputs.at("debug", default: "") == "notes"

#set document(title: book.title)
#set page(..page-setup)
#set text(font: book.fonts.body, size: f.fontSize * 1pt, lang: "en", hyphenate: true)
#set par(justify: true, leading: (f.leading - f.fontSize) * 1pt + 0.2em, spacing: (f.leading - f.fontSize) * 1pt + 0.2em)
// Translator's notes at the foot of the page (book-designer.md §5.3): each column's notes run on
// as one paragraph under a short rule, its last line on the text area's foot, and any room to
// spare is left above them, at the foot of the text. Typst's footnotes keep a note in its verse's
// column (the verse's line moves on with a note that doesn't fit), but set each note as a block of
// its own. So a note's entry is only room kept, its share of the paragraph from its width on one
// line, and the page's foreground draws the paragraph over it (`foot-notes`). The room depends on
// the note alone, never on where anything fell: a layout read from positions never settles on a
// whole Bible.
#let col-width = (W - inner - outer - gutter) / 2
#let note-size = f.fontSize * 0.78pt
#let note-numbering = "a"
// Between the rule and the notes under it.
#let rule-gap = 0.5 * note-size
// The paragraph's lines are taken as at least this full (they're justified and hyphenated), so the
// room kept is never too little.
#let fill = 0.9
// No note keeps more room than this, so its verse's line still fits in a column beside it.
#let most-room = 0.8 * (H - (f.margins.top + f.margins.bottom) * 1mm)
// The top edge of a line of notes, in ems: Gentium's cap height, where Typst puts it by default,
// but fixed, so a paragraph's first line is known to be this tall without measuring it.
#let note-top = 0.62
#let first-line = note-top * note-size
#let note-par(body, size: note-size, leading: 0.3em) = block(width: col-width, {
  set text(size: size, hyphenate: true, top-edge: note-top * 1em)
  set par(justify: true, leading: leading, first-line-indent: 0pt, hanging-indent: 0pt, spacing: 0pt)
  body
})
// Between two notes: a space a little wider than a word's, where the line can break.
#let note-space = text(spacing: 160%)[ ]
// What each line of a paragraph adds to its height.
#let pitch() = measure(note-par[x \ x]).height - measure(note-par[x]).height

#set footnote(numbering: note-numbering)
// Room for the rule and the paragraph's first line, once in each column that has notes.
#set footnote.entry(gap: 0pt, indent: 0pt, clearance: 0.5 * f.fontSize * 1pt, separator: block(height: rule-gap + first-line))
// Each note's room, marked with what the drawing needs: its mark, its text and its room. None of
// them is read from the layout, so the notes add no step of their own to its settling: they're
// drawn where each room fell in the pass before. (`emph` and `strong` in what's drawn did add one:
// see `render`.)
#show footnote.entry: it => context {
  // The letter measured as two, so the room doesn't wait on the count.
  let wide = measure(text(size: note-size)[#super[mm]#it.note.body#note-space]).width
  let room = calc.min(wide / (col-width * fill) * pitch(), most-room)
  let letter = numbering(it.note.numbering, 1)
  [#metadata((mark: it.note.location(), letter: letter, body: it.note.body, room: room))<foot-note>]
  block(width: 100%, height: room, breakable: false)
}
// The page's notes: each column's under a short rule, the last line on the text area's foot. A
// paragraph its room can't hold (its lines came out shorter than `fill`, or a note longer than
// `most-room`) is set closer, then smaller, so it never runs into the text.
#let foot-notes() = context {
  let p = here().page()
  // The page's notes are those whose room is on it. The notes come in the order of their marks,
  // and Typst can set a note a page from its mark (the mark's line moved on after the note was
  // set, or the second note on a line didn't fit): so from the first marked two pages before,
  // found by halving, to the last marked two pages after. Reading every note from every page
  // would never finish on a whole Bible.
  let all = query(<foot-note>)
  let (lo, hi) = (0, all.len())
  while lo < hi {
    let mid = calc.quo(lo + hi, 2)
    if all.at(mid).value.mark.page() < p - 2 { lo = mid + 1 } else { hi = mid }
  }
  let x0 = b + if calc.even(p) { outer } else { inner }
  let cols = ((), ())
  let i = lo
  while i < all.len() and all.at(i).value.mark.page() <= p + 2 {
    let n = all.at(i)
    let pos = n.location().position()
    if pos.page == p {
      let col = if pos.x > x0 + col-width + gutter / 2 { 1 } else { 0 }
      cols.at(col).push((body: [#super(n.value.letter)#n.value.body], room: n.value.room))
      if debug { [#metadata((page: p, mark: n.value.mark.page(), col: col, room: n.value.room.pt()))<fn-entry>] }
    }
    i += 1
  }
  let bottom = H + b - f.margins.bottom * 1mm
  let tries = ((1, 0.3em), (1, 0.15em), (0.95, 0.15em), (0.9, 0.15em), (0.85, 0.15em), (0.8, 0.1em), (0.7, 0.1em), (0.6, 0.1em))
  for (c, notes) in cols.enumerate() {
    if notes.len() == 0 { continue }
    let room = first-line + notes.map(n => n.room).sum()
    let body = notes.map(n => n.body).join(note-space)
    let (tried, drawn, h) = (0, none, 0pt)
    for (j, (scale, leading)) in tries.enumerate() {
      drawn = note-par(body, size: scale * note-size, leading: leading)
      h = measure(drawn).height
      tried = j
      if h <= room { break }
    }
    let x = x0 + c * (col-width + gutter)
    place(top + left, dx: x, dy: bottom - h, drawn)
    place(top + left, dx: x, dy: bottom - h - rule-gap, line(length: 0.25 * col-width, stroke: 0.4pt))
    if debug { [#metadata((page: p, col: c, count: notes.len(), room: room.pt(), h: h.pt(), tries: tried))<fn-drawn>] }
  }
}

// The verse range of the page: "Genesis 1:1–2:3". Each verse updates `current`; the head reads
// it at the top of the page and at the page's foot (a marker the footer leaves). Querying every
// verse from every page instead is quadratic, and a whole Bible never finishes.
#let current = state("verse", none)
#let verse-name(v) = if v == none { none } else { v.book + " " + v.cv }
// Each book's first verse, by its name before a chapter ("Ruth": "1:1"), for the page it opens.
#let openings = state("openings", (:))
// The first and last verse of a page, from `current` at its head (`top`) and at its foot (`end`,
// none when the page has no foot marker yet).
#let verses-on(top, end) = {
  let last = current.at(if end != none { end } else { top })
  if last == none { return (first: none, last: none) }
  let first = current.at(top)
  // A page that opens a book starts at its first verse, not the last of the book before (nor the
  // first of the chapter the page ends in).
  if first == none or first.book != last.book {
    first = (book: last.book, cv: openings.final().at(last.book, default: last.cv.split(":").first() + ":1"))
  }
  (first: first, last: last)
}
#let running-head() = context {
  let p = here().page()
  let end = query(<page-end>).find(e => e.value == p)
  let (first, last) = verses-on(here(), if end != none { end.location() })
  // Marks the page as having a head, where the pages map reads its verses. Only the page: a
  // value read from the pass before would keep the map a pass behind.
  [#metadata(p)<page-verses>]
  if last == none { return }
  let range = if first.cv == last.cv {
    first.book + " " + first.cv
  } else if first.cv.split(":").first() == last.cv.split(":").first() {
    first.book + " " + first.cv + "–" + last.cv.split(":").last()
  } else {
    first.book + " " + first.cv + "–" + last.cv
  }
  // A book's opening page has its name in large type: no running head over it.
  let opens = query(<book-start>).any(m => m.location().page() == p)
  page-line(p, true, number: if stamp { none } else { str(p) }, head: if opens { none } else { range })
}
// The page's foot: the marker the head reads, and the number when it goes at the bottom.
#let page-foot() = context {
  [#metadata(here().page())<page-end>]
  if not stamp { page-line(here().page(), false, number: str(here().page())) }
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

// `tagged: false` sets italic and bold as plain font styles, not `emph` and `strong`: those are
// elements Typst keeps track of (for tagged PDFs), and in the notes, drawn on the page's foreground
// a pass later, they took the whole book another pass of the layout.
// A chapter's notes numbered in order (`n`, from 1), for their letters.
#let number-notes(runs, n) = {
  let out = ()
  for r in runs {
    if r.t == "note" {
      n += 1
      out.push((..r, n: n))
    } else if r.t == "style" or r.t == "idiom" {
      let (inner, m) = number-notes(r.runs, n)
      n = m
      out.push((..r, runs: inner))
    } else { out.push(r) }
  }
  (out, n)
}

#let render(runs, name, notes, words: false, tagged: true) = for r in runs {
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
    let styled = render(r.runs, name, notes, words: words, tagged: tagged)
    if r.style == "smallcaps" { smallcaps(styled) } else if not tagged {
      if r.style == "italic" { text(style: "italic", styled) } else { text(weight: "bold", styled) }
    } else if r.style == "italic" { emph(styled) } else { strong(styled) }
  } else if r.t == "idiom" {
    [⸤#render(r.runs, name, notes, words: words, tagged: tagged)⸥]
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
      // Its letter from its place in the chapter (`number-notes`), not Typst's footnote counter,
      // which the layout only knows from the pass before: the first pass would set the marks at
      // other widths, its lines would break elsewhere, and the last page's balancing, measured
      // from that pass, would spill.
      let letter = numbering(note-numbering, r.n)
      footnote(numbering: _ => letter)[#text(weight: "bold", r.cv) #render(r.body, name, "none", tagged: false)]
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

// The book's last page with its two columns of equal height. Typst doesn't balance columns, so an
// empty float across both columns at the page's foot shortens them to half the text on the page.
// Its height is measured once, from the layout without it (the pass after the first, which has no
// layout to read), and kept from then on (<balance>): measuring the layout with the float in it
// never settles. A line to spare keeps the text on the page; should the book still run onto
// another page, the float is dropped and the page left as it was (only when a float was placed: the
// page the check reads comes from the pass before, and can differ). A last page with notes counts
// the room they keep in its columns. A last page of fewer than ten lines is left as it is.
#let balance-columns(name) = context {
  let pos = here().position()
  let opening = query(<book-start>).find(m => m.value == name)
  let start = if opening == none { pos.page } else { opening.location().page() }
  let prev = query(<balance>).find(m => m.value.book == name)
  let record = if prev == none {
    (book: name, measured: false, span: 0, gap: 0pt, failed: false)
  } else if not prev.value.measured {
    let top-mark = query(<column-top>).find(m => m.value == name and m.location().page() == pos.page)
    let top = if top-mark != none { top-mark.location().position().y } else { f.margins.top * 1mm + b }
    let full = H + b - f.margins.bottom * 1mm - top
    let used = pos.y - top
    // In the second column past the text area's middle (odd pages have the inner margin at the left).
    let left = b + if calc.odd(pos.page) { inner } else { outer }
    let second = pos.x > left + (W - inner - outer) / 2
    // The room the page's notes keep in each column (their rooms, the separator and its
    // clearance), known from the notes alone, as `foot-notes` finds them.
    let x0 = b + if calc.even(pos.page) { outer } else { inner }
    let separator = 0.5 * f.fontSize * 1pt + rule-gap + first-line
    let (rooms, most) = ((0pt, 0pt), 0pt)
    for n in query(<foot-note>).filter(n => n.location().page() == pos.page) {
      let c = if n.location().position().x > x0 + col-width + gutter / 2 { 1 } else { 0 }
      if rooms.at(c) == 0pt { rooms.at(c) = separator }
      rooms.at(c) += n.value.room
      most = calc.max(most, n.value.room)
    }
    // The first column is full, its notes' room with it; the second holds the text so far and its
    // own notes' room.
    let text-height = if second { full + used + rooms.at(1) } else { used + rooms.at(0) }
    // A line and a paragraph's spacing to spare: the halves split where a line and its spacing
    // don't both fit. With notes, also a second separator (the notes can fall in both columns
    // once balanced) and a line (a note's room can move its verse's line on).
    let notes = rooms.at(0) + rooms.at(1) > 0pt
    let spare = f.leading * 1pt + (f.leading - f.fontSize) * 1pt + 0.2 * f.fontSize * 1pt
    let spare = spare + if notes { separator / 2 + f.leading * 1pt } else { 0pt }
    // A note's room doesn't split: a column must hold the largest beside its verse's line.
    let half = calc.max(text-height / 2, if notes { separator + most + f.leading * 1pt } else { 0pt })
    let gap = full - (half + spare)
    // Fewer than ten lines, all in the first column: too few to be worth balancing (the owner's
    // rule, 2026-12-05).
    let few = not second and used < 10 * f.leading * 1pt
    (book: name, measured: true, span: pos.page - start, gap: if gap > 1pt and not few { gap } else { 0pt }, failed: false)
  } else if prev.value.gap > 0pt and not prev.value.failed and pos.page - start > prev.value.span {
    (..prev.value, gap: 0pt, failed: true)
  } else {
    prev.value
  }
  [#metadata(record)<balance>]
  if record.gap > 0pt { place(bottom, float: true, scope: "parent", clearance: 0pt, block(height: record.gap)) }
}

#let scripture(el) = {
  set page(columns: 2, header: running-head(), footer: page-foot(), foreground: if el.notes == "center" { center-notes() } else if el.notes == "foot" { foot-notes() })
  set columns(gutter: if el.notes == "center" { center-width + 2 * gutter } else { gutter })
  // The book's name, as a bookmark in the PDF's outline only.
  place(hide(heading(outlined: false, bookmarked: true, el.name)))
  [#metadata(el.name)<book-start>]
  if el.chapters.len() > 0 {
    openings.update(o => { o.insert(el.headName, str(el.chapters.first().number) + ":1"); o })
  }
  place(top + center, scope: "parent", float: true, clearance: 4mm, text(size: 1.8em, smallcaps(el.name)))
  // Where the columns start below the title, for balancing the last page's.
  [#metadata(el.name)<column-top>]
  for c in el.chapters {
    let n = 0
    let blocks = ()
    for blk in c.blocks {
      if "runs" in blk {
        let (runs, m) = number-notes(blk.runs, n)
        n = m
        blk.runs = runs
      }
      blocks.push(blk)
    }
    for blk in blocks {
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
  balance-columns(el.name)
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

// The text's pages for arranging the print (book-designer.md §6.6): for each page, the first and
// last verse on it, null where none; whether it has a running head (scripture pages: they're
// numbered when stamped); and the books each page opens, for the reading PDF's bookmarks.
#if stamp {
  context {
    // By page, in one pass each: finding each page's markers among all of them is quadratic. The
    // verses are read from `current` here, as the head reads them: the value the head left is from
    // the pass before, and waiting for it took a full build a layout pass more than a preview.
    let ends = (:)
    for m in query(<page-end>) { ends.insert(str(m.value), m.location()) }
    let heads = (:)
    for m in query(<page-verses>) {
      let p = m.location().page()
      let v = verses-on(m.location(), ends.at(str(p), default: none))
      heads.insert(str(p), (first: verse-name(v.first), last: verse-name(v.last)))
    }
    let starts = (:)
    for m in query(<book-start>) {
      let k = str(m.location().page())
      starts.insert(k, starts.at(k, default: ()) + (m.value,))
    }
    let pages = range(1, counter(page).final().first() + 1).map(p => {
      let h = heads.at(str(p), default: none)
      (
        first: if h == none { none } else { h.first },
        last: if h == none { none } else { h.last },
        numbered: h != none,
        books: starts.at(str(p), default: ()),
      )
    })
    pdf.attach("pages.json", bytes(json.encode(pages, pretty: false)), mime-type: "application/json")
  }
}
