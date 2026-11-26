# @scripturetips/book

The neutral book description (book-designer.md §9) and its Typst templates. Pure; the PDF worker renders it.

- `src/book.ts`: the description (`Book`): format in mm, credits, and elements (title, credits, scripture), with every run of text resolved. No engine syntax.
- `src/describe.ts`: `describeCompilation()` lays a compilation's verses out as the reader does (paragraphs, poetry, headings, styles, notes; a note the markup doesn't place still prints), places each source's designation after its runs of verses (a run ends at the latest where its book ends), marks changed verses (†‡§*, as the reader), and writes the credits page: each attribution, what the marks mean, the font's license. `DEFAULT_FORMAT` is the trial's 152 × 229 mm.
- `src/edition.ts`: an edition's format (trim size, binding, caliper, color), the presets and limits, and `formatOf()`, which lays it over the layout defaults. Margins, columns and type stay at the defaults until the layout settings (book-designer-roadmap.md Phase 3).
- **Drop caps** (`templates/book.typ`, `drop-cap-par`): Typst has no text that wraps around a shape, so a chapter's first paragraph is cut: the words that fit in two lines beside the numeral are found by measuring (a binary search over at most 60 words and spaces), set next to it (the numeral sized to the two lines' height), and the rest flows on; the last line beside the numeral is stretched to the width. Only a paragraph that opens with the chapter number gets one (a Psalm or a chapter opening with poetry keeps the old large numeral). Costs about 50% more build time on a whole Bible (137 s against 88 s; measured with `tools/pdf-trial/.work/spike/`).
- `innerExtra()` (`src/edition.ts`): how much wider the inner margin is for a page count (0.6 mm per 100 pages, up to 6 mm, in 0.5 mm steps; a coil or saddle stitch none). The template reads it as `--input inner-extra=`; the worker finds it by setting the interior again.
- `PRINTABLE` (`src/describe.ts`): the LEB's 〚 〛 print as ⟦ ⟧ (Gentium has these, not the originals), so no new font was needed.
- `src/build.ts`: what a build is: the queue name, the job, and the files kept under `pdf-builds/{id}/` (`book.pdf`, `cover.pdf`, `book.json`, `book.typ`, `cover.typ`), all downloadable.
- `templates/book.typ`, `templates/cover.typ`: the interior and the cover (spine = pages × caliper, from `--input pages=N`). The running head uses `state` (querying every verse from every page never finishes on a whole Bible: pdf-engine-trial.md).
- Known gaps: no TrimBox/BleedBox (not needed: the books are printed by their owners), and the layout settings (columns, margins, type) are the defaults until Phase 3 of the roadmap.

Run the tests: `./toolbox pnpm --filter @scripturetips/book test`
