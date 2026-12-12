# Book designer: roadmap

> Status: proposed 2026-11-23, agreed in outline with the project owner. Companion to [book-designer.md](book-designer.md), which describes the designer; this orders the work.

## Starting point

PDF builds of a compilation exist (book-designer.md §9, "Built"): the API describes the book (`packages/book`), the PDF worker (`apps/pdf-worker`) renders the interior and the cover with Typst, and the files are kept in the file store. The format is fixed at the trial's 152 × 229 mm. There are no editions, design settings, inserts, note streams or preflight checks.

## Decisions that shape the order

- **Self-printed.** Books are printed at home or at a print shop the owner chooses, so there are no printer profiles and no commercial-printer requirements (TrimBox/BleedBox, PDF/X). Page-size presets and paper caliper stay as edition settings; the "generic profile" is just those values.
- **Editions before print polish.** Everything else hangs from an edition and its settings, so the edition comes first.
- **Functionality before layout.** The user interface is designed later (the owner's plan); each phase builds the data, the API and the output, with only the plain forms needed to drive them.
- **Production data is kept.** Editions and builds are new tables; existing PDF builds map to a default edition.
- **Content is versioned, appearance isn't** (decided 2026-11-26, revised 2026-11-27, book-designer.md §8): a release is a snapshot of the edition under an edition version, its print settings and one build are its own, and publishing it makes it final.
- **No monetization** of the platform in any form (AGENTS.md). "Intended use: sell" (§4) is about the user's own printing and the license rules that follow.

## Phase 0: finish the end-to-end tests

The end-to-end suite runs reliably in parallel on its own stack (`./e2e run`, testing.md §11), with five clean full runs in a row. The PDF build test is part of it, and every later phase leans on it.

## Phase 1: editions and settings

> **Built 2026-11-23** (branch `feat/editions-phase-1`). Color has no visible effect until images exist (Phase 6). It holds the format on the edition and builds from the compilation as it is; *Releases and edition versions* below changes that. Since 2026-11-26 there's no default edition, and *Build PDF* is off the compilation page: it's back on the pages of edition builds, under the *Bible printing* page's releases (the layout settings of Phase 3 that a draft build already offers are margins, column spacing, text size and line spacing).

- An `Edition` entity, separate from the compilation it prints: format (trim size, binding, paper caliper, color or black-and-white interior).
- `EditionBuild`: an immutable snapshot of a build's inputs and output files, so a past print can be reproduced.
- The fixed format in `packages/book` becomes edition settings. The existing "Build PDF" keeps working through a default edition.
- **Done when** two editions of one compilation build at different trim sizes, and a build can be rerun from its snapshot.

## Phase 2: print-ready output (self-printed)

> **Built 2026-11-24** (branch `feat/editions-phase-2`). Where it differs from the list below: the 〚 〛 marks print as the look-alike ⟦ ⟧ that Gentium has, so no font was added; the inner margin changes in 0.5 mm steps with at most three passes; the drop cap is two lines tall and applies to a chapter's first paragraph (poetry-first chapters keep the numeral).

- Drop caps that text wraps around.
- A font that has the LEB's 〚 〛 marks (Gentium lacks them).
- The cover with its calculated spine, for binding by hand; bleed as an edition option, off by default.
- The gutter that widens with page count.
- Not needed: TrimBox/BleedBox, PDF/X. Optional later, only if a use appears.
- **Done when** the interior and cover print cleanly on the owner's printer and bind to the right spine width.

## Releases and edition versions (proposed, before Phase 3)

> **Partly built 2026-11-26** as releases and builds, to an earlier description. The owner's explanation of 2026-11-27 and its revisions (book-designer.md §8: checkpoints in place of edition builds, then, on 2026-12-10, one build per release) replace it, and the list below follows them as built then. What they leave open is in sources.md §8, item 38.

Layout settings (Phase 3) are a release's print settings, so this comes first.

- A **release** freezes everything printed. The books and chapters are chosen on the edition, not when building.
- `EditionVersion`: a new number when a release is made from an edition that has changed since the previous version.
- A draft release can be deleted from the releases page, after asking.
- The build editor: previews of one book (full or quick), print settings saved as checkpoints, and one full build (print, cover and reading PDFs) for a checkpoint (since 2026-12-10, the release's own settings and one build).
- A published release's three PDFs are downloaded from a modal on its card.
- Full builds in a queue and worker apart from the previews', ideally with quick previews apart from standard ones too, ready for outside services (book-designer.md §9).
- Publishing a release locks it, gives it a release version, and deletes its preview PDFs.
- Later: copying a published release, with the same content and its settings, as a draft (built 2026-12-03).
- The format moves from `edition` to the releases' settings; the intended use and delivery countries wait for the license checks, which are deferred (Phase 4). Existing editions, releases and builds are kept (production data).
- Releases are deleted with their edition and compilation.
- **Done when** one release previews and builds at two page sizes, building again after a change replaces the PDF with the pictures kept, nothing in the release changes when the compilation is edited, and a published release can't be changed.

## Phase 3: layout settings (book-designer.md §4)

- Columns (one or two), paragraph or verse-per-line text, verse and chapter number styles, section headings, red letter, poetry indents, running heads, typography.
- Page-count rules: chapters or testaments starting on a right-hand page with automatic blanks. Rounding to a multiple of 4, 16 or 32 is optional (it only matters when folding signatures).
- Generated front matter: half-title, title page, dividers, table of contents.
- **Done when** the layout can be judged against the chosen reference book (to be named by the owner; the `tex-bible` LEB edition is the candidate).

## Phase 4: checks before a build (book-designer.md §6.2, trimmed)

- Fonts embedded and licensed for embedding.
- Content inside the margins and the gutter.
- Image resolution (once images exist, Phase 6).
- **Deferred (project owner, 2026-11-27):** the license check against the intended use and delivery countries, from `packages/licenses`, with the reason for any refusal in the build report.
- Not needed: page limits for a binding, a printer's PDF standard.
- **Done when** (for the deferred license check, once it's taken up) a build marked "sell" is refused where the LEB 25% rule or a delivery-country limit fails, and says why.

## Phase 5: note streams and printing collections (book-designer.md §5)

In this order, starting with a spike on one book, since several footnote series and center-column references are the likeliest custom Typst work:

1. Lettered footnotes: translator's notes and verse-origin notes.
2. Center-column references.
3. End-of-chapter and end-of-book placement.

Items come from the annotation collections that exist. Includes the density limits and the page-growth report.

**Done when** a study edition prints the user's links, annotations and translator's notes in separate streams.

## Phase 6: documents and anchored inserts (book-designer.md §3.2, §10)

- Documents (the assets) in document collections, in the file store, with a rights status and a credit line (domain-model §8.1).
- `image` and `map` inserts, with placements in this order: `next_page` and `page_top`, then `facing_page`, `spread` and `full_bleed`. The list of maps. The resolution and bleed checks (Phase 4).
- Rich-text pages (preface, essays) need a rich-text editor, a new dependency: ask before adding it (recommended: TipTap's MIT core).
- **Done when** a map anchored to Exodus 13:17 stays with its verse when edits to the compilation move the verse to another page.

## Phase 7: the impact report and reproducing (book-designer.md §7, §8)

- The impact report: page count and spine, missing anchors, versification and canon differences, license shift.
- Clone an edition's content. The proof-copy checklist.
- **Done when** a change to the compilation that affects an edition's book lists every exception with a suggested fix. (Swapping the compilation belonged here until an edition was pinned to its compilation, 2026-11-27: sources.md §8, item 38.)

## Later (not blocking)

- Rule-based "smart" collections and the curation view.
- A reading PDF (hyperlinks and bookmarks), live preview, the link index, glossary, research appendix and the default map library. (A published release's download modal needs the reading PDF: *Releases and edition versions* above, 2026-11-28.)
- EPUB and HTML export.
- Printer profiles for particular services, if the owner ever wants them (book-designer.md §6.4 and §11, question 2).

## Risks

- **Typst on a whole Bible:** the trial found the running head needed `state` to finish. Multiple footnote series and center-column references (Phase 5) may need custom work, so they start with a spike.
- **Build time:** a full Bible takes minutes. Phase 3 measures it, since live preview and the page-count rules depend on it.
- **Large changes:** each phase is built on its own branch, and suggested to the owner before it starts.
