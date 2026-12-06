# ScriptureTips: Book Designer

> Status: draft, 2026-10-25. Companion to [vision.md](vision.md) §3.9 and [domain-model.md](domain-model.md) §8.

## 1. Purpose

One of the primary features of ScriptureTips: a user can **design, print and bind their own customized Holy Bible**. They choose the compilation, add their own cover, maps, pictures, notes sections and study material, and get print-ready files they can send to any print-on-demand service or local printer.

The original `tex-bible` LEB edition is the reference case: 152 × 229 mm (6 × 9 in) perfect-bound paperback, 60 gsm paper, 1,096 pages, 43.7 mm spine, two columns with drop caps, printed by Snowfall Press.

An **edition** (the content of a printed book) is separate from the compilation it draws on. A user can have several compilations and several editions.

**Planned (project owner, 2026-11-27):** an edition goes on changing, and is pinned to its one compilation. A **release** is a snapshot of it. A release has its own appearance and placement settings, saved as **checkpoints** while it's a draft, so it can be tried pocket-sized, in large print, as a study copy, on A4 or on A5; publishing it from one checkpoint's PDFs makes it final. How they fit together: §8.

## 2. Core principle: anchor to scripture, never to pages

Editing the compilation, changing the font size or adding a map all move page breaks. So **nothing in a design is tied to a page number**:

- **Inserts are anchored to canonical passages or to structure**, not pages. Examples: "full-page map *before* Exodus 13", "notes section *after* Malachi", "picture *at* Luke 2:7, top of the column".
- **Cross-references between parts are labels**, not numbers. "See Map 3" is a reference to the label `map-exodus-route`, and its page number is filled in at render time. The same applies to the table of contents, the list of maps, and indexes.
- **Generated sections** (table of contents, list of maps, attribution page, index of the user's links) are rebuilt on every render.

Because of this, a change to the text needs **no manual repair**. Everything reflows and every page reference updates. What *can* change is reported to the user (§7).

## 3. Book structure

An edition's content is an ordered tree of **elements**, grouped into regions.

**Planned (decided 2026-11-26):** the elements, and the passage each insert is anchored to, are content, which a release keeps as it is (§8); how they're laid out on the page is among the release's print settings (§3.2, §4).

| Region | Typical elements |
|---|---|
| **Cover** (separate print file) | Front cover, spine, back cover; optional dust jacket |
| **Front matter** | Half-title, title page, dedication, *attribution and license page (generated)*, preface, table of contents (generated), list of maps (generated), how to use this edition |
| **Scripture body** | Testament / section dividers, books from the compilation, *additional writings* section (if included, e.g. between the testaments as in the 1611 KJV) |
| **Anchored inserts** (placed inside the body) | Maps, pictures, rich-text pages, the user's notes (e.g. studies), blank or ruled journaling pages |
| **Back matter** | Notes sections, maps section, the user's notes (e.g. studies), research appendix (e.g. Hebrew letter pictographs), glossary of original words, index of the user's links, concordance (later), blank notes pages, colophon |

### 3.1 Element types

| Type | Content | Notes |
|---|---|---|
| `scripture` | A book range from the compilation (e.g. Genesis–Malachi) | Laid out by the design's scripture style (§4). |
| `divider` | Testament or section title page | Optional image or ornament. |
| `rich_text` | The user's own pages: preface, essays, notes | Rich-text editor; can include images, tables and scripture quotations. |
| `image` | A picture, illustration or map | Placement options in §3.2. |
| `map` | Same as `image`, plus a caption, map list entry and label | Feeds the generated list of maps. |
| `note` | One of the user's notes (e.g. a study), laid out as pages | Generated from their data. |
| `research` | Entries from a research library | e.g. the pictograph table. |
| `notes_pages` | N blank, lined or dot-grid pages | Journaling space. |
| `generated` | TOC, list of maps, attribution page, link index, glossary | Always rebuilt. |
| `blank` | Intentional blank page | Usually inserted automatically (§6.3). |

### 3.2 Placement of inserts

Each anchored insert has:
- **Anchor:** a passage (canonical ref), or a structural point (start/end of a book, chapter, testament or section).
- **Position:** `before` or `after` the anchor.
- **Placement:**
  - `inline` (in the column, at that verse);
  - `column_top` / `column_bottom`;
  - `page_top` / `page_bottom` (spanning both columns);
  - `next_page` (a full page after the anchor's page);
  - `facing_page` (opposite the anchor's page; may add a blank page);
  - `spread` (a two-page spread, starting on a left-hand page);
  - `full_bleed` (a full page printed to the trimmed edge).
- **Label:** for cross-references and the list of maps.
- **Fallback:** what to do if the anchor doesn't exist in the current compilation (§7).

**Planned (decided 2026-11-26):** the anchor, position, label and fallback are content; the **placement** is a print setting, kept in checkpoints (§8).

**Crop, zoom and position (the owner, 2026-12-05; built the same day for picture pages, §6.6).** For **every image** a user places, whatever its source (their own uploads or a default collection) and wherever it goes (inserts, picture leaves, §6.6, and any other use of an image), the user can:
- **crop** it;
- **zoom** it;
- **position** it on the page.

These belong to the placement, so the document's file isn't changed and the same image can be set differently each time it's used. The effective resolution (§6.2) is worked out from the part kept, at the size printed. Cropping may count as changing a licensed image, which its credit must then say, and a share-alike license then applies to the cropped version. Open points: [sources.md](sources.md) §8, item 44.

### 3.3 Designed pages: text elements and reusable pages

**The owner's plan (2026-12-05).** Built the same day for picture pages: text elements, saving and reusing your own pages, and four base templates (frames and sample text, no pictures). **Not built:** sharing pages with others, and templates that hold pictures.

- **Text elements:** on a page they design, the user can create any number of text elements, such as a custom heading, subheading or caption. Each can be **resized** and **dragged** into position, and has its own **font size** and other text settings. Images on the page are cropped, zoomed and positioned as in §3.2.
- **Reusable pages:** a designed page can be **saved** and used again in the user's own editions, or **shared** with others for theirs.
- **Base templates:** ScriptureTips provides starting pages, added with one click and then changed as the user likes.

**As built:** a page is a list of layers, back to front (the designer's format, [designer.md](designer.md) §3; Bible printing's limits in packages/book `page.ts`), at most 30; text is at most 2,000 characters. Places and sizes are fractions of the trimmed page, so a page fits any paper size; a design placed on another width has its text sizes scaled. A picture's box is its frame: *fill* or *fit*, a zoom (1 to 10) and a pan choose what shows, and what falls outside is cropped. A box reaching a page edge is carried out to the bleed in print. Text is set in the book's body font, top-aligned, with lines 1.2 times the size apart. Using a template or a design copied in from another release takes a copy.

A reusable page is a page's content and layout. It isn't the **design template** of §4, which holds an edition's layout settings. Open points: [sources.md](sources.md) §8, item 45.

## 4. Design and layout settings

Settings are grouped into a **design template**, so a user can reuse a look across books and share templates publicly.

**Planned (decided 2026-11-26, revised 2026-11-27):** these are a release's **print settings** (§8), not part of its content. Each checkpoint keeps its own copy, and they can be changed until the release is published. **License checks are deferred** (project owner, 2026-11-27): the check against a book's intended use and delivery countries, and where those are chosen, are left for later (sources.md §8, item 38). The checks the app already makes on every build aren't affected: a license problem that forbids any use or change of a text stops it, translator's notes go in only where their license lets them, and the required attributions are printed.

**Saddle stitching (built 2026-11-30; the owner's choices):** a saddle-stitched book's interior (`print.pdf`) is padded with blank pages at the end (no running head or page number) to a multiple of 4, and a full build also makes **`booklets.pdf`**: the pages two to a side, in printing order (packages/book `sheetSides`), cut into booklets of the chosen number of **sheets per booklet** (1–25, 8 by default; the last booklet takes what's left, so it can be shorter), each sheet's front and then its back, from the outermost sheet in. Each side is the chosen **sheet paper** turned landscape: a named size (packages/book `PAPER_SIZES`; the smallest two pages fit on side by side by default) or *Custom*, whose width and height are typed in (100–1,500 mm; a named size shows its own, read-only), the two fields marked with an error when two pages don't fit (the list's sizes and the error's in the account's preferred unit), with the two pages trimmed (their bleed isn't printed) and centered, crop marks at the corners and fold marks at the middle. It's printed on both sides, flipped on the short edge; each booklet's sheets are folded together and stapled at the fold. `print.pdf` stays in reading order for a printer who imposes it; `read.pdf` isn't padded. The settings are `format.booklet` (`{sheets, paper, width, height}`), kept only for a saddle stitch and left out until chosen, so earlier checkpoints keep their identity.

**Built (2026-11-26):** a draft build's page (§8) offers the base options: paper size (the presets, with A4, or another size), binding, paper caliper, color, bleed, the four margins, the space between columns, the body font (Gentium only so far), text size and line spacing (packages/book `LayoutSettings`, checked by `checkLayout`: each within its limits, and room left for two columns of text, each at least 22 mm and 6 times the text size wide). A new draft starts with the default layout.

| Area | Options |
|---|---|
| **Format** | Trim size in mm (presets: 152 × 229, 140 × 216, 127 × 203, A5, and custom); binding (perfect-bound, case-bound/hardcover, coil, saddle-stitch for short works); paper weight and caliper (for spine width); color or black-and-white interior |
| **Intended use** | *Personal* · *give away* · *sell*, plus the delivery countries. License checks depend on it (e.g. the LEB's 25% limit applies only to sold works; the KJV can't be printed for UK delivery without permission; AWMC maps are non-commercial). See [licenses.md](licenses.md). |
| **Margins** | Top, bottom, outside, gutter. **The gutter widens automatically with page count** (thick perfect-bound books need more). Optional wide outer margin for a **journaling edition**. |
| **Scripture layout** | One or two columns; paragraph or verse-per-line; verse number style; chapter number style (drop cap / large numeral / heading); section headings on or off; red letter (optional); poetry indentation; small caps for LORD |
| **Running heads** | Book, chapter and verse range of the page (e.g. "Genesis 1:1–2:3"); page number position |
| **Cross-references and annotations** | Set up as note streams (§5.3) |
| **Verse origin marks** | Optional subtle marks or footnotes showing which source each verse came from, and where a verse is the user's own rendering |
| **Typography** | Fonts (open-licensed only, embedded in the PDF), size, leading, Hebrew and Greek fonts, Paleo-Hebrew font, ornaments |
| **Color** | Accent color for headings and drop caps (in color editions) |

## 5. Footnotes, cross-references and annotation collections

### 5.1 Annotation collections
A **annotation collection** is a named, reusable set of annotations that can be used in **any number of publications and editions**, and also as a layer in the reading view and the plugins.

- **What a collection can hold:** scripture links, annotations (passage and word-study), translator's notes from the compilation, external references and research footnotes. Links and annotations are equals (vision §3.7.2): either can print in a margin or a footer, wherever the collection's note stream puts it (§5.3).
- **Items are referenced, not copied:** fixing a typo in an annotation updates every collection that holds it. To word an item differently for one edition (shorter in a pocket Bible, fuller in a study Bible), the user copies it on the annotations page: the copy is an item of its own, and can be pinned to words in another wording. A printed edition can always be reproduced exactly. **Planned (decided 2026-11-26):** a release keeps a copy of the chosen collections' items, and every PDF made from it prints those (§8).
- **Tags:** users label their links and annotations with their own tags (e.g. *messianic*, *youth study*, *Exodus route*), at any time, independent of any compilation. Tags are the everyday way of grouping work, and the easiest way to build collections for a particular publication, edition or audience.
- **Two ways to fill a collection, which can be combined:**
  - **Hand-picked:** "Add to collection" from anywhere a link or annotation appears while reading or studying. Built so far: the annotations page, where each item has a checkbox for each collection, and can be moved or copied.
  - **Rule-based ("smart") collections:** filters such as "tag: youth study", "my links of type *fulfills*", "tag: messianic", "note: The Lamb of God", "my group's published links", "external references in the Gospels", "created since January". Hand-picked includes and excludes override the rules.
- **Curating from quick capture:** most links are made quickly in study mode, with the words selected and a note, before anyone knows which collection they'll be in. A **curation view** is where the user picks them for a collection or an edition. It also reconciles each link's selected words, which are pinned to one translation's wording, with the compilation the collection or edition belongs to: the words are used where the compilation's wording matches (or the quote is found), otherwise the link falls back to the verse and the user can re-select the words (vision §3.7.1). Links to verses the compilation omits are handled as in §5.4.
- **Other people's published work** can be included, always with credit to its author (under the license its author chose: CC BY 4.0 by default).
- **Ownership like everything else:** private until published. Groups can keep collections (e.g. a church's shared study annotations). A collection can be published so others can use it in their own editions.

### 5.2 Where an annotation attaches in the text
- **Verse level** (default): the marker is placed after the verse, or after its first word.
- **Word level:** attached to a specific word. Stored as the **original-language word** (token) where possible, then located in the compilation through its alignment (domain model §2.3). If the compilation has no alignment for that word, the annotation falls back to verse level, and the impact report says so (§7).
- **Range level:** spans several verses, with the marker at the start of the range.

Because every anchor is canonical, annotation collections survive changes to the compilation just as inserts do.

### 5.3 Note streams (the print apparatus)
In an edition, each collection is assigned to a **note stream**. A stream decides how its notes are printed.

**Planned (decided 2026-11-26):** which collections a stream prints is content, kept in a release; placement, marker, numbering reset and typography are print settings. Which of the other settings change what's printed is open (§11).

| Setting | Options |
|---|---|
| **Placement** | Footnotes · center column · outer margin · end of chapter · end of book · back-matter section · not printed |
| **Marker** | Superscript letters (a, b, c), numbers, symbols (*, †, ‡), or none (e.g. center-column references keyed by verse number) |
| **Numbering reset** | Per page · per chapter · per book · continuous |
| **Format** | *References only* (compact: "1:1 a Jn 1:1–3; Heb 11:3"), *reference + note text*, or *full note*. Optional relationship symbols for links (e.g. ↔ complements, → fulfills). |
| **Link direction** | Show a link at its source verse, its target verse, or both |
| **Limits and overflow** | Maximum notes per verse or page; overflow moves to the end of the chapter with a "see note" marker |
| **Typography** | Font, size, column count for footnotes |

Several streams can be used at once, for example:
- **Stream A:** the user's cross-references, as compact references in the center column.
- **Stream B:** translator's notes and verse-origin notes, as lettered footnotes.
- **Stream C:** study notes from a group collection, at the end of each chapter.
- **Stream D:** external references, as endnotes with QR codes.

**Built (2026-12-05, the owner's choice): translator's notes at the foot of the page,** lettered, run in under each column. Each column's notes run on as one paragraph under a short rule instead of a line each, as `tex-bible` printed them (footmisc's `para`). They sit at the very foot of every page, a book's last page too, and any room to spare is left above them, at the foot of the text. A book's last page has its columns balanced with its notes, their room counted (before, a last page with notes was left unbalanced). A band of notes across the whole page was offered and set aside: Typst keeps a note's room in its verse's column, and a band across the page would mean laying the book out again until no page's notes moved, which a whole Bible may never do. How it's done: packages/book AGENTS.md. Open items: sources.md §8, item 42.

**Built (2026-12-05, the owner's choice): a release's annotations and links print interleaved with the translator's notes,** in the same paragraph at the page's foot and lettered with them, one series a chapter. Each is marked after the words it was made on, where they're found in the release's wording, or else at the end of its verse. An annotation prints its text; a link the passage it links to, then its own note. The ticks in *Content* say which print. How it's done: apps/api AGENTS.md (`annotation-notes.ts`). The streams above (placements other than the foot, markers, links at their target) aren't built.

### 5.4 Conflicts and quality checks
- **Duplicates:** the same item in two collections is printed once, in the higher-priority stream.
- **Dense verses:** verses with more notes than the stream limit are listed in the build report, so the user can trim or move them.
- **Page growth:** the impact report shows how many pages each stream adds, so the user can see the cost of including a large collection.
- **Broken targets:** links to passages the compilation omits (e.g. a link into additional writings that aren't included) are listed with options: print anyway, show in the source translation, or leave out.

## 6. Print production

**Planned (decided 2026-11-26):** output files, preflight checks and page-count rules belong to a release's full PDF build (§8).

### 6.1 Output files
- **Interior PDF:** print-ready, fonts embedded, PDF/X where the printer supports it, with the correct trim and bleed (usually 3 mm) for full-bleed pages.
- **Cover PDF:** a single spread (back + spine + front) with bleed. **Spine width is calculated** from page count × paper caliper, and the cover template updates whenever the page count changes. A **cover editor** is a future feature, not yet discussed; until then a full build keeps making the cover automatically (2026-11-27).
- **Reading PDF:** a screen version with hyperlinks, bookmarks and no bleed. A published release offers it beside the interior and the cover (2026-11-28, §8).
- **Planned (2026-11-30, §6.6):** page numbers are stamped after a post-build arrangement (booklets, picture leaves on their own paper), which makes the interior's sheets, a PDF of the picture sheets for each paper, an assembly guide, and the reading PDF.
- Later: EPUB and HTML exports.

### 6.2 Preflight checks (run on every build)
- **Image resolution:** at least 300 dpi at printed size, with a warning below that.
- **Images in color** in a black-and-white interior.
- **Content inside the safe area:** nothing important within the trim and gutter margins.
- **Full-bleed images** actually extend into the bleed.
- **Page count** within the printer's limits for the binding (e.g. maximum pages for perfect binding).
- **Fonts:** all embedded and licensed for embedding.
- **Licenses** (deferred, §4): the license composition (domain model §7) passes, and the attribution page is complete.
- **Copyright of images and quotes:** every document printed (§10) has a rights status.

### 6.3 Page-count rules
- Chapters, testaments or inserts can be set to start on a right-hand page, adding blank pages automatically.
- An optional total page count rounding (e.g. to a multiple of 4, 16 or 32 for some printers), padded with notes pages or blank pages.

### 6.4 Printer profiles
A **printer profile** holds one printer's requirements: trim sizes, bleed, paper options and caliper, page limits, PDF standard and cover specifications. Users pick a profile, and the preflight checks follow it. Start with a generic profile and add the popular print-on-demand services (Lulu, IngramSpark, Amazon KDP, Snowfall Press …). *Later:* order directly through a printer's API (e.g. Lulu's print API), with the user paying the printer directly.

### 6.5 What license an edition carries

The ScriptureTips code license (AGPL-3.0) **doesn't apply to editions.** It covers the program and modified versions of it, not the program's output, and a PDF holds the rendered pages, not our template or engine code. An edition's license comes from what's in it:

- **Scripture text:** each source translation's license. The license engine calculates the result (DerivedLicense, domain model §7): for example, a share-alike source makes the edition CC BY-SA, and the NLT brings its fair-use limits.
- **The user's own content:** the license the user chose (CC BY 4.0 by default for published contributions).
- **Fonts, maps and images:** each under its own license, checked in preflight (§6.2).
- **Design templates:** templates shipped with ScriptureTips are AGPL-3.0 as part of the code; templates users make and share are user content under the license they chose. Either way, a template reaches the PDF only as appearance, so it adds no license terms to the edition.

The generated attribution and license page (§3) states the result.

### 6.6 Arranging the print: booklets and picture leaves (designed 2026-11-30, being built)

**Built so far (2026-12-02):** the plan (packages/book `planBook`: booklet sizes with fixed ones, picture leaves with a saddle stitch's partner leaves, the printed numbers, anchoring and carrying over by verse, all tested but not run); the page number's and running head's places (under *Page numbers* in the build editor's *Page* tool, below the margins, since 2026-12-05; a Design tool of its own before); and a full build that sets the text without numbers and stamps them on the arranged pages, with the default arrangement (no picture leaves), keeping the unnumbered text and its page map. Storing an arrangement for a checkpoint and arranging again without setting the text (built 2026-12-02): the API keeps each checkpoint's arrangement with a count of its saves and the save its PDFs were made with, and the queues worker makes the print, reading PDF, sheets and cover again from the text the full build kept (apps/api AGENTS.md, *Arranging the print*); the PDFs can't be downloaded or published until they match the arrangement saved last. **Post-build page and page design (built 2026-12-02/03):** under *Export PDF*, *Arrange pages* fills the build editor's main column with the booklets as cards (a slider for each booklet's sheets) and the picture leaves as cards, with a **+** card that opens the form to add one; *Build PDF* in the toolbox makes the PDFs again. The binding, paper thickness and booklets (*print settings*) belong to the checkpoint and are saved on it at once, outside its identity: they make no new preview, and only moving between a binding that widens the inside margin (perfect, case) and one that doesn't (coil, saddle) needs a new build. **Page design (rebuilt 2026-12-05):** choosing a picture page with the ***Image*** tool shows it in the main column, with *Back to arranging*, and its elements' controls in the toolbox (under the page below 72rem). Elements and saved pages are described in §3.3. The design is kept inside the insert in the arrangement, so it is saved, counted and rebuilt with it; stamp.typ places it (text and file names are data in stamp.json, never Typst source). A page designed with one document, as before (*Fit*, *Area* and a caption), opens as elements, stays stored and printed as it was until it's changed. A picture below 300 dpi warns (§6.2). **Flipping through a booklet (built 2026-12-03):** each booklet card has *Flip through*, which replaces the cards with the booklet's pages two at a time as they face each other in the printed book (the book's first page is a right-hand one), with *Back to the booklets* above and *Previous* and *Next* below; hovering a text page screens it over with a big square **+** card, which opens the add form with *After page* filled in (the leaves go after that page's own leaf). The images are the kept, unnumbered text, made by the PDF worker on its own `pdf-flip` queue in fixed blocks of 8 text pages when a page is first shown, and kept under the checkpoint's `flip/` files until it's built again; picture pages show a stand-in, since the exact pages are in the PDFs. It works while the PDFs are out of date. Other bindings have no booklets, so no flip-through yet. **Not built yet:** the picture sheets' PDFs, booklets as separate downloads, and the assembly guide. The developer's choices are in sources.md §8, item 41.

The project owner's design, from a discussion on 2026-11-30. Pictures are printed on coated paper, which is less durable than uncoated paper of the same weight, so **text and pictures are never on the same sheet**: pictures go on **leaves** of their own, which the user prints separately and puts in by hand.

**Plan, then arrange, then number.** The full build sets the text once for print and once for reading, as now, but **without page numbers** (their place is kept). How many pages the text takes is known only then, so everything that depends on it comes after, in a **post-build** step on the built checkpoint:

1. **Booklets** (saddle stitch). The text is first split into equal booklets of at most the chosen sheets, with the least padding, at the end. The user may make any booklet shorter: it's then fixed at that size, and the rest (still automatic) are split again. Picture leaves are extra to the maximum.
2. **The booklets as cards**, in a grid. Opening one flips through its pages (a preview). On any page, the user can **insert 1 or 2 leaves of pictures** there, choosing the **paper's type and weight** (coated, gsm).
3. **Page design:** the toolbox, on the selected picture page or pages, lays them out: the documents placed (§10), how they fit, crop, zoom and position (§3.2), bleed or margins, the caption. Resolution is checked at the printed size (§6.2).
4. **Page numbers are stamped last**, on the final arrangement: each text page is embedded and its number drawn. Picture pages are **counted but not numbered**: numbering resumes on the next text page, counting them. Anything else that names a page (a contents page, "Map 3, facing page 214") is filled in at the same step (§2).
5. **Downloads:** the booklets' text sheets, each as its own PDF or all in one; a PDF of the picture sheets for each paper type and weight; an **assembly guide** saying how each booklet's sheets go together before folding (outside in: "T1, T2, P1 (coated 150 gsm), T3…"); and the reading PDF, with the pictures in place and its pages numbered the same way.

**Where a leaf can go.** A leaf goes **between leaves**, after an even-numbered page: a page and the next after an odd one are the two sides of the same paper. Inserting whole leaves keeps every text page on its side (a right-hand page stays right).
- **Saddle stitch:** a folded sheet is two leaves, either side of the booklet's middle. Two leaves at the **middle** are one sheet: four consecutive pages, the only place a picture can run unbroken across two facing pages. **One leaf anywhere else** brings its partner at the mirror place in the same booklet: the editor shows that leaf at once, for the user to fill or leave blank (the owner's choice, (a); gluing in a single leaf was the other). Two consecutive leaves away from the middle are two nested sheets, with two leaves at the mirror place.
- **Coil, perfect and case binding:** single sheets, glued or bound at the edge, so any leaf goes between any two leaves, with no partner. Only the margin differs (§4). No signatures (a printer's folded sections): the book is printed at home. Included from the start (the owner, 2026-11-30).

**Anchored to the text, not the page (§2).** A leaf is chosen by page, but kept with the verse that opens the text page after it (as built, the last verse before it: sources.md §8, item 41). The arrangement (booklet sizes, leaves, their paper and page designs) belongs to the checkpoint whose build it arranges. **Changing (the owner, 2026-12-06, for 1.8.0):** page designs move to the release as entities of their own, in versions, and the arrangement places a version, so each checkpoint keeps its pages as they were left; see [designer.md](designer.md) §9. **Building again** (new settings, so a new text and page count) **carries the arrangement over**, each leaf to the place of its verse, and **warns** that it may need adjusting, saying what changed (the page count, the booklet sizes, which leaves moved and from where to where), in the spirit of §7's page-placement messages.

**Page numbers and running heads (the owner, 2026-11-30):** the user chooses where they go and how they look. The page number: **top outer**, **top center**, **bottom center** or **bottom outer**. The running head (the book and chapter, or the verse range): **top center** or **top outer**. The stamping step draws the page number where it's chosen; the text setting keeps that place free, and doesn't put the running head where the page number goes. **Picture pages** (an inserted document's or picture's) have **no running head and no page number** (the owner, 2026-12-02): they're counted, and the text after them goes on with the numbers they took.

**Decided with it (the rest "self-explanatory", the owner, 2026-11-30):**
- **Paper for picture leaves:** a type (coated gloss, coated silk, coated matt, or uncoated) and a weight in gsm, typed in; one PDF of picture sheets for each type and weight.
- **A spread across a booklet's middle** shows in the reading PDF as its two pages in order, like every other page: the reading PDF is single pages.
- **Case binding** is single sheets bound at the edge, like perfect binding.

## 7. Swapping the compilation (and other big changes)

**Since 2026-11-27 an edition is pinned to its one compilation** (§8), so it can't be pointed at another; since 2026-12-03 its releases hold their own copy of it, made when the edition was, and the edition outlives it. Whether swapping is dropped or comes back later is open (sources.md §8, item 38). The report below applies to the other changes.

When the compilation or the edition's content is changed, or the print settings are, so that the book reflows, the designer runs an **impact report** before the next build. Releases already made don't change.

| Check | Example |
|---|---|
| **Page count and spine** | "1,096 → 1,142 pages; spine 43.7 → 45.5 mm. The cover has been updated." |
| **Missing anchors** | "Map 'Exodus route' was anchored to Exodus 13:17. That verse exists. ✔". Or: "Picture at Daniel 3:24 is in the Prayer of Azariah, which isn't in this compilation's canon. Choose: move to Daniel 3:23, move to the back matter, or remove." |
| **Versification differences** | "Insert anchored to Malachi 4:1. This compilation uses Hebrew numbering, so it's now Malachi 3:19 (same text). ✔" |
| **Canon differences** | Additional writings added or removed, and what happens to the inserts inside them |
| **Page placement changes** | "The 'Jerusalem' spread now falls on a right-hand page. A blank page has been added before it." |
| **License composition** | "LEB share: 31% → 22%. This edition, marked *for sale*, now passes the LEB rule (under 25%)." Or the reverse, with a warning. |
| **Cross-reference targets** | Links or notes pointing at passages that the compilation now omits |

Anchors use canonical passages, so most inserts survive such changes automatically. The report covers only the exceptions, with a suggested fix for each.

## 8. Editing experience

**Editions, releases and checkpoints.** The project owner's explanation (2026-11-27), word for word, so that agents, developers and users know how they fit together and why. It guides all work on them, and replaces earlier decisions where they differ. **What it says of builds was revised later the same day** (below): checkpoints replace edition builds.

> An edition is constantly living. It is always pinned to the one compilation, but that compilation can still be edited. The edition can have annotations/links/translator notes added/removed. A release is a snapshot of the edition at the given moment. The edition version is incremented when a release is made from it, if it has changed since the previous version. In this way, one editionVersion can have many releases, but every release has one editionVersion. From a release, multiple builds can be created, and these always begin as drafts. The builds can be adjusted to have different page size, margins, fonts etc, and a pdf from that build is still a draft. Once a user is happy with one of the builds, they select to publish that build. This marks the release as published, and no further edits can be made to it. We will delete all other drafts. The release receives a version at that time. Draft releases have a null version. This means that the editionVersion and releaseVersion form part of the build metadata. If the user wants to later on adjust a published build, they would copy the release, so that there is a new release with the same content and the one build. The build will also become draft status so that adjustments can be made. This preserves the previous build while enabling a new build. From a user's perspective, a published release will be equivalent to a build. The release entity exists only for the managing of multiple builds while in draft mode. The same effect could be achieved with a single build and config checkpoints, but having separate builds is more explicit.

**Revision (project owner, 2026-11-27): checkpoints replace edition builds.** While designing the build editor, the owner wrote "I think this also questions our plans around EditionBuilds. It seems that we have used checkpoints instead", and then, to the question whether checkpoints replace them, "I think they do! Yes update documentation. This is easier to understand." Where the explanation above speaks of builds:

- A release has one **build editor**, and what was to be several draft builds is its **checkpoints**: saved print settings.
- The release is published from one checkpoint's PDFs. Publishing deletes PDFs only: every checkpoint's settings are kept.
- A copy of a published release keeps all its checkpoints. Copying is to be designed later.
- The edition version and the release version belong to the release.

**Redesign (project owner, 2026-12-03): the edition is its releases.** In his words:

> I think we need to bypass the editions actually, it's a confusing step. If we name each release by the edition itself and then give it a release name, we can just make it seem like the first release is actually THE edition. The user doesn't need to know there is anything about releases at all, only later on when they have published or printed the edition, they might want to make a different version of it, maybe one with less footnotes and smaller, so it's easier to carry in their purse or whatever, so they will be able to copy the release. In this way, a release is always a copy of an existing release, and an edition automatically creates a first release. In this way, the release content is actually detatched from the compilation the moment an edition is created (same with annotations), and we can give a way for them to pull/sync from the release settings if they want to. This is a pretty major change of design, so take your time to review the plans to make sure we have everything covered.

And on the edition's own pages, the same day:

> Always opens the editor. Releases are grouped by edition in the edition list. So the Edition list becomes a list of releases, effectively. Rename now only exists in the release (editions do not exist without any releases), description goes out the door. Delete is only on the release, and when the last remaining release is deleted, it deletes the edition. List of copies = no such thing. The only thing that exists is copies of EditionReleases.

His other answers that day: the build editor gets a **Content** tool (below), moved from the edition's pages; annotations are only ticked for now (printing them comes later; built 2026-12-05, §5.3); translator's notes are ticked a book at a time under each translation; the ticks are print settings, kept in checkpoints like the layout; other translations' notes and annotation collections are **imported** from inside the tool, not copied in when the edition is made; pulling changes from the compilation (*sync*) comes later, so the ticks are kept by ID for it. A published release opens a **locked editor** (its downloads and *Make a copy* only); a published release **can be deleted**, after a warning that its PDFs go too; deleting a compilation **keeps its editions**. Where the rest of this section differs, this wins.

The rest of the explanation stands. The entities are in domain-model §8. The owner's wireframes are kept in [wireframes/bible-printing](wireframes/bible-printing/README.md). **Not all of this is built:** the *Built* notes below say where the app differs. What is still open is in [sources.md](sources.md) §8, item 38.

- **Outline view:** the book as a tree of regions and elements. Drag to reorder, and click an element to edit its content and placement.
- **Bible printing** (2026-12-03): the user's releases as cards, grouped under each edition's name, and a **+** card last that opens *Choose compilation*. A card opens the release's editor. A release's card is headed by its own name, or the edition's for one without (the first). (Editions made before editions came with a release had a card that made their first; it went 2026-12-04, with those editions, as production had none.)
- **Getting started** (from the owner's wireframes; the list of editions is now the list above): *Bible printing* needs a handle; there's no access until the user has one. A user with no editions sees a welcome, centered, with a *Get started* card (project owner, 2026-11-29), which goes to the compilations page if they have no compilations, and otherwise opens *Choose compilation*, a modal over the page (project owner, 2026-11-29; before, a page of its own, whose address now comes back to *Bible printing*). A user with editions sees a paragraph saying what editions are and how to open or make one (project owner, 2026-11-29), then the editions as cards, with a card holding a **+** as the last one, which also opens *Choose compilation*: one way of making an edition for everyone (project owner, 2026-11-28). There, *Select* opens a modal over it to confirm the choice, where the user names the new edition and chooses its **paper size** (2026-12-03, from *New release*); *Create* makes the edition with its first release, a copy of the compilation as it is then (saying so while it copies; nothing is made if a license refuses), and opens that release's build editor. As drawn, an edition's card shows only its name (the developer's guess, sources.md §8, item 38).
- **Edition editor** (replaced 2026-12-03: an edition has no pages of its own; its *Reader*, *Annotations*, *Translator's Notes*, *Releases* and *Settings* went, with the description, and their choices are the build editor's *Content* tool. Kept as the history of the design): a left column with the edition's name, the composition figure and the menu *Releases*, *Reader*, *Annotations*, *Translator's Notes* and *Settings* (the Reader added 2026-11-28; *Releases* moved to the top by the project owner, 2026-11-29). *Settings* is a page that renames or deletes the edition, and holds a description of it, at most 500 characters, only for the user to remember what the edition is for (project owner, 2026-11-29, replacing a cog at the column's bottom left; deleting is under *Advanced settings*, closed at first, beneath a paragraph saying it can't be recovered, and asks first, saying its releases, published ones included, and their PDFs go too, then returns to the list of editions, or the welcome if none is left). A new edition opens at *Annotations*, one with a release at *Releases*.
  - *Reader:* the edition's text a chapter at a time, with its translator's notes as they print, the chapter's counts, and under it its links and annotations by collection. It shows only what's been chosen, as the PDF prints it; it has no chooser of its own, since the next two pages do the choosing (project owner, 2026-11-28).
  - *Annotations* and *Translator's Notes:* the collections, or translations, as cards, each a selectable card whose round check at its top right includes it in the edition (project owner, 2026-11-29; before, a checkbox). A translation whose license lets its text be printed without its notes, but not the notes, is greyed, and its box can't be ticked: the edition prints its text without the notes (project owner, 2026-11-28). Making a book without annotations is fine: with none to choose, the page says that no annotations are available (2026-11-28).
  - **Phone and tablet layouts** come later (project owner, 2026-11-28); the wireframes are for wide screens.
- **A release's content** (2026-12-03): the first release copies the compilation's text when the edition is made, with the translator's notes of the translations it's from where their licenses let them in, and credits; a copy copies its release. Nothing else changes it but imports from the *Content* tool, into a draft. **Before (2026-11-27):** a release freezes everything printed: scripture, translator's notes, credits, the books and chapters included, added pages, pictures, maps and annotations. It has an **edition version**, a new one if the edition has changed since the previous version, so several releases can share one. Making a release is private, and the edition goes on changing.
- **A release's editor** (2026-12-03): under the edition's name and the release's own, *Rename* (the edition's name, which its releases share, and the release's own name, unique in the edition, capitals aside; not offered for a published release), *Make a copy* (asks the copy's name; a new draft with the release's content and every checkpoint's settings, not its PDFs, previews or arranged pages; any release, published or not, can be copied) and *Delete release* (asks first, saying a published release's PDFs go too and that the edition goes with its last release). A published release's editor is locked: what it was published as, and its PDFs to download. The old edition pages' addresses open the edition's release.
- **Releases page** (replaced 2026-12-03 by *Bible printing* and the release's editor; kept as the history of the design): an edition's published releases and its drafts, as cards, with a card holding a **+** last among the drafts, as on the list of editions (project owner, 2026-11-29; before, a button). A draft opens its build editor. The **+** card (*New release*) opens a modal that asks for the release's **name**, unlike any other of the edition's releases (capitals aside), and its **paper size** (a common size or the user's own), then opens the build editor (project owner, 2026-11-29; before, it was made at once, with nothing asked). The name heads the release's card: it's only to remind the user which release is which, apart from the publication name given when publishing. Releases made earlier have none. A draft's card also has a trash icon, which deletes the release, with its checkpoints and PDFs, after a prompt saying it can't be got back. A draft's card shows the date it was made; a published release's card shows its release version and name, and the date it was published (project owner, 2026-11-28). A published release isn't opened (viewing its settings is deferred, 2026-11-28): its card has a download icon, which opens a modal with its three PDFs (§6.1): **Cover**, **Print** (the interior) and **Read** (the reading PDF) (project owner, 2026-11-28). The edition editor's menu and breadcrumbs call this page **Releases** (project owner, 2026-11-29; before that, *Publications*), as the code, the URLs and these docs do. It isn't the publication of a compilation (§11).
- **Build editor** (planned, 2026-11-27, from the owner's wireframes), one for each draft release, with these tools and the history of checkpoints. There's no cover editor: that's a future feature, not yet discussed.
  - **Content** (2026-12-03), the first tool, with its own row: *Books* (under Old Testament, New Testament and Additional writings), *Annotations* (an accordion for each collection, with its links and annotations) and *Translator's notes* (under each translation, its books), and *Notes on this page* (project owner, 2026-12-05: the translator's notes, by translation, and the annotations and links, by collection, on the chapters the preview's spread shows, each with a tick that prints it or leaves it out, read again at each turn of the preview's pages, to fine-tune which notes print; a translator's note left out here is left out one by one, by book, chapter, verse and its place among the verse's notes; an item in several collections is left out of all of them, as it prints once; a translation's notes left out for the whole book in *Translator's notes* show unticked and can't be ticked here). Each item has a round tick that prints it or leaves it out, and each heading one that ticks or unticks all of its own. A book's row is laid out as a table of contents: its name at the left, a dotted leader, and its tick at the right where a page number would be (project owner, 2026-12-04), in *Books* and *Translator's notes*. In *Books*, a handle (⠿) at the left of each book's name sorts it into the order it's printed, within its section only (project owner, 2026-12-04: the headings keep meaning what they say), by mouse, finger or keyboard; the order is a setting kept in the checkpoint with the ticks (only when it isn't the release's own), and the full PDF prints the books in it. The ticks are settings, kept in checkpoints by what's left out (by book, collection item or translation and book, by ID), so they show after *Regenerate preview*. A preview and a build print only the books ticked; the translator's notes left out aren't printed, nor credited when they're a translation's only part of the book. Annotations aren't printed yet. A draft's *Annotations* imports one of the user's collections (a copy of it now), and its *Translator's notes* another translation's notes, where the license lets them in, each on the first verse it's on; an import is left out of the checkpoints already made, so each still matches its previews and PDFs.
  - **Settings** (2026-11-28): *Design* (project owner, 2026-11-29: one tool, with a second row of tools for *Margins* (top, bottom, inside, outside, space between columns) and *Font* (font, text size, line spacing); its *Page size* tool was removed on 2026-11-30, its fields moved to the top of *Paper and binding*); *Publishing* (the same day: a second row with *Paper and binding*; from 2026-11-30 no second row, the print button opening *Paper and binding* itself); *Export PDF*, a tool of its own after *History* (moved there and renamed from *Downloads* the same day), which holds the build results, *Build PDF*, then once built the three PDFs listed with their sizes (*Cover*, *Print*, *Read*, each with a download icon) and *Publish* centered under them; *Paper and binding* (the page size: *Page size* (the common sizes and *Custom*, each named as it's known: "A5", "6 × 9 in", with its size in mm after it when the account prefers mm), width and height, shown and typed in the account's preferred unit and kept in mm (`MeasureInput`, as in *New release*); then binding, a saddle stitch's booklets, paper thickness, color pages, bleed). A checkpoint holds all of them.
  - **Build results** (2026-11-28): once the full PDF is built, the editor shows its page count, spine width, the inside margin as printed and what made it.
  - **When something goes wrong, or takes time** (decided 2026-11-28, left to the developer by the owner): a preview that fails says so, offers *Try again*, and saves no checkpoint; a full build that fails says so, and *Build PDF* stays. The *New release* modal waits, saying the edition is being copied; if the release is refused (e.g. a license doesn't allow a text), it says why and no release is made. A full build carries on when the user leaves, and the editor shows it again when they return.
  - **Preview:** one book at a time, as two facing pages, with the book's first page on the left or on the right (the inner margin makes these different layouts, and a first page on the right has a blank one before it). *Next* and *Previous* turn two pages at a time, and never run into another book. Choosing a book (Old Testament, New Testament, Additional writings) builds its preview. The page count shown is the book's.
  - **Settings aren't applied by themselves:** after a change, *Regenerate preview*, over the pages, builds it, with the editor's settings locked meanwhile. The API serves a stored preview where one matches.
  - **Quick mode:** previews only the book's first two pages, to come back almost at once. Off at first, then remembered for each user on that device (`localStorage`). While it's on, the page count reads "2 pages", greyed, with a tip saying it can't be counted, and the arrows are off. Turning it on or off builds the preview at once; it can't be turned while settings haven't been built. So a book has up to four preview PDFs for a checkpoint: full or quick, first page left or right.
  - **The pages** lie on a grey desk with a fine edge, so the paper's edges show; with bleed, a dashed line marks the trim on each page (the images include the bleed).
  - **Zoom and rulers** (the preview's footer, 2026-11-29): *Two pages* across the pane (the default), *One page* across it, or *Actual size* (the printed size, bleed included, in CSS millimeters, so true to size only on a screen whose scale is set correctly); zoomed past the pane, the pages scroll and can be dragged sideways. *Guides* turns on rulers outside the pages on all four sides, 0 at each page's trim edge. A **movable ruler** lies over the pages to measure with, turned on and off by its own button (*Ruler*). Hovering over either button, a long press on it, or the up arrow shows a menu of its units (millimeters, inches, points); choosing one turns it on. Pressing and dragging moves it. A tap or a right-click (or Enter, or the context menu key) opens its menu: *Rotate* and *Length*, each a slider with a field to type in, and *Close*, which closes the menu and leaves the ruler showing. *Calibrate for this screen* (in the menu, folded) shows a ruler of real length (100 mm, 4 in or 288 pt, what's past the menu's edge hidden): the user holds a ruler against the screen and changes *Scale* until they match. The scale is remembered on the device for each user (`localStorage`) and scales *Actual size*, so the pages, the guides and the movable ruler measure true there. Beside *Rotate*, buttons turn it anticlockwise and clockwise to the next multiple of 45°; beside *Length*, − and + take an inch off or add one, and it's never shorter than that inch. The sliders snap to 5° and to about an inch (25 mm, 1 in or 72 pt); the fields take any degree, or a millimeter, an eighth of an inch or a point. A left click (not a drag) focuses it (outlined), and then the arrow keys move it, R turns it 90° clockwise (Shift+R back), Ctrl+R by 5° (Ctrl+Shift+R back), and Ctrl+L makes it about an inch longer (25 mm, 1 in or 72 pt; Ctrl+Shift+L shorter). Touch has no shortcuts: its menu does it all. It starts a page wide. The zoom, the first page's side, the guides and the ruler (shown or not, unit, place, turn, length) are remembered on the device for each user, as quick mode is (`localStorage`), and restored when the editor opens. Until a unit is picked for the guides or the ruler on the device, each takes the account's preferred unit (*Preferences* in the account settings: millimeters or inches; 2026-11-30).
  - **Checkpoints:** building a preview with settings that have no checkpoint saves one (the settings and the time); choosing another book with saved settings doesn't. A release keeps at most 50, dropping the oldest, even one with a built PDF, since the release is still a draft. A checkpoint keeps its preview PDFs. Opening one shows all its settings, with *Restore* (which asks first if settings would be lost) and *Delete* (which always asks, and removes its settings and PDFs). The checkpoint in the preview is highlighted, and can't be deleted. After *Regenerate preview* or *Restore* the preview stays on the same page numbers, up to the new layout's last page.
- **Build PDF** (planned, 2026-11-27; renamed *Generate pages* by the project owner, 2026-12-05, as it isn't the last step: its own width, with a help icon saying why the pages are generated and what comes after): builds the whole book with the current checkpoint's settings. It first says that this typically takes several minutes, during which the editor is unavailable, so the user should be happy with every change; when more than two build jobs are waiting, it adds that they're done in the order received. It makes three PDFs (§6.1): the print one (the interior), the cover (made automatically, for now) and the reading one. They're stored with their checkpoint, one set for each, and *Build PDF* gives way to *Download PDF* and *Publish*. *Download PDF* opens the same modal as a published release's download icon: *Cover*, *Print* and *Read*. A user can't delete them on their own, or rebuild them, since the same settings would give the same files. ScriptureTips may delete stored PDFs, e.g. when a new feature needs them rebuilt, and *Build PDF* then returns. **Risk:** for a published release there's no way to build them again (sources.md §8, item 38).
- **Publishing** (planned, 2026-11-27): possible once the *Print* or the *Read* PDF has been downloaded (the cover alone doesn't count). It's a loose check that the release has been reviewed before it's published (project owner, 2026-11-28). It asks first, saying that the release will be locked, with no further changes, and become a **published release**, in a **declaration form** (project owner, 2026-11-28): the user gives the publication its name, and ticks a declaration that, to the best of their ability, they have ensured it's lawful and true and doesn't infringe any copyright or other rights. *Publish* stays off until both are done. The release keeps which version of the declaration's wording was accepted, and when. Release names don't have to be unique. The declaration's wording in the wireframes is the developer's draft. The release gets its **release version** (null until then). The preview PDFs and the other checkpoints' PDFs are deleted; every checkpoint's settings are kept. It makes nothing public (domain-model §1.4). To adjust the release later, the user **copies** it, to be designed later.
- **Built (2026-11-28):** the pages and the API above, from the owner's wireframes, replacing the earlier releases and edition builds (whose data was deleted, as nothing had been deployed): getting started, *Choose compilation*, the edition editor with its *Reader*, *Annotations*, *Translator's Notes*, *Releases* and *Settings*, and the build editor with its four tools, *History*, quick mode, previews by book, *Build PDF*, its results, the downloads and publishing with the declaration. Previews, quick previews and full builds have a queue each (§9). **Differs from the explanation above:** releases have no edition version yet, and can't be copied; there are no proof PDFs, use and country checks, phone layouts, cover editor, or viewing a published release's settings. *Build PDF* doesn't say when other builds are waiting, since the API doesn't count them yet. **Chosen by the developer** (not decided by the owner; sources.md §8, item 38): a published release's version is the edition's count of published releases plus one; a draft release is the only kind deleted on its own; *Choose compilation*'s section sizes count the compilation's base translation, by the user's canon (Protestant if none is chosen); a quick preview typesets the book's first chapters, enough to fill its two pages, and shows those two pages; edition names don't have to be unique; and a preview doesn't widen the inside margin for the book's page count, as a full build does, so a thick book's preview can show a narrower inside margin than its PDF.
- **Proof PDFs** (planned 2026-11-26): an edition that hasn't been released can be built as a proof, marked as one. Whether this is still wanted, with previews and PDFs made from a draft release, is open (sources.md §8, item 38).
- **Deletion** (2026-12-03): a release, published or not, is deleted from its editor, with its checkpoints and PDFs, after asking; the edition goes with its last release. Deleting a compilation keeps its editions: their releases hold their own copy. **Before:** releases, with their checkpoints and PDFs, went with their edition and compilation, and only a draft release could be deleted by itself. Withdrawing a publication doesn't affect releases made from it, except where content is removed for legal reasons (planned).
- **Built (2026-12-03, v1.7.1):** the redesign above: *Bible printing* as releases grouped by edition, a new edition made with its first release, the release's editor with *Rename*, *Make a copy* and *Delete release*, the locked editor of a published release, and the *Content* tool. **Chosen by the developer** (sources.md §8, item 38, (u)–(ad)).
- **Clone an edition:** a full, independent copy of the content, to make a book with different content (e.g. a youth edition with its own studies). After cloning, the two editions are **not linked**, and changes to one never affect the other. Another page or type size needs no clone: it's another checkpoint, or another release.
- **Live page preview:** see the pages as they will print, with spreads, cover and spine. Fast, incremental preview matters a lot for a 1,000-page book (see §9).
- **Proof copy:** a reminder (and checklist) to order a single proof copy before a larger print run.
- **History:** every published release is fixed (content, checkpoints' settings, and the published PDFs with their inputs) until deleted, so a user can go back to "the copy I printed in March".
- **Collaboration (later):** a group can co-design a church edition (e.g. a congregation's Bible with their own maps and study material).

## 9. Rendering engine: Typst (decided)

The prototype used LaTeX (as did `tex-bible`). Typst is the strongest alternative. **This is the most important technical decision for the designer**, and should be settled with a short trial before any designer UI is built.

| Criterion | LaTeX (LuaLaTeX / XeLaTeX) | Typst |
|---|---|---|
| Speed | Slow: minutes for a full Bible, several passes for references | Fast, with incremental compilation; makes live preview practical |
| Maturity for Bibles | Proven (`tex-bible`, many published Bibles); packages for parallel columns, multiple footnote series, drop caps | Younger. Columns, footnotes and scripting are good, but advanced layouts (several footnote series, center-column references) may need custom work |
| Hebrew, Greek, right-to-left | Mature (with LuaLaTeX/XeLaTeX) | Supported; needs testing on mixed-direction pages |
| Templating from code | Escaping and macros are fragile (the prototype needed special backslash escaping) | Built-in scripting and data loading (JSON in, pages out) |
| PDF standards for print | PDF/X via packages | Check its current support for PDF/X; PDF/A is supported |
| Operations | Large Docker image, slow builds | Single small binary, fast workers |

**Trial:** typeset the same sample (Genesis 1–11, Ruth, a two-column page with center-column links, a full-bleed map spread, a Hebrew interlinear page, and a cover with a calculated spine) in both engines. Then compare quality, speed and effort.

Whichever engine wins, the designer produces a **neutral book description** (JSON: regions, elements, resolved content, settings), and the engine-specific renderer turns that into a PDF. The engine can then be replaced without touching the designer or the data.

**Decided (project owner, 2026-10-29):** whichever engine wins, production builds run in a **queue worker** (BullMQ on Valkey, vision §7) in **its own Docker container**, with the engine and fonts installed there, never in the API or web containers. The trial runs in the toolbox.

**Planned (project owner, 2026-11-27):** full PDF builds need a queue and worker of their own, apart from the previews' (§8), so that a long build doesn't hold up a preview; the aim is also to keep quick previews apart from standard ones, three queues in all. They're to be designed so that outside services can take the jobs, e.g. compute on demand or a dedicated queue server. **Built (2026-11-28):** the three queues, `pdf-full`, `pdf-preview` and `pdf-boost`, taken by one worker.

**Decided (project owner, 2026-11-28): remote workers for full builds.** Full builds are processed offsite, by workers that poll the app over HTTPS, so on-demand instances, started only when there's work, can share it and cut server costs. A worker is registered by the app instance that queues the work, which signs its JWT and keeps the list of workers; the token generator also runs on its own on the server, for deployments without Ansible. The app doesn't tell workers apart: it locks the next job to whichever asks and records its ID. The worker downloads the job's assets, says it has started, says when it's done, and is told where to upload; once the upload is complete it says so, and the app checks the files and acks. Previews stay on the server for now; they may move off it the same way later. AWS Lambda was looked at for cost: perhaps later for quick previews, not for full builds. **Decided (project owner, 2026-11-29): full builds are fire-and-forget.** A request never waits for a build's preparation: the server's queue worker (`api-jobs`) prepares the book data and queues it for the remote workers. Licenses aren't checked again then: a release whose content they don't allow is refused when it's made. **Built (2026-11-29)** after a whole-Bible build ran the API out of memory in production: `apps/api/src/prepare`, the description written a Bible book at a time. Previews still describe their one book in the request. **Built (2026-11-28):** `pdf_job` (the full-build queue, in PostgreSQL instead of Valkey) and `pdf_worker`, the routes under `/api/worker/v1` and the token CLI (`apps/api/src/workers`), the worker's remote mode (`apps/pdf-worker/src/remote.ts`), and `infra/deploy/compose.worker.yaml`; the protocol and running a worker are in infra/deploy/README.md, "Remote PDF workers". **Chosen by the developer:** the job's calls name its attempt, and a worker whose heartbeat (every 30 s) stops for 3 minutes loses the job to the next, at most 3 attempts; tokens don't expire, and are revoked through the list; the app gives work only to a worker whose book format (a hash of the description's types and the templates, packages/book `bookFormat`) is its own, a small exception to not telling workers apart, so a worker of another release never builds with other templates; the worker's files are uploaded in chunks of at most `WORKER_UPLOAD_CHUNK_MB` (default 32 MiB), so they pass Cloudflare's 100 MB body limit without a hostname that bypasses it and would reveal the server's address (the owner's decision, 2026-11-28), and are joined in the file store, each checked against the size and SHA-256 it declared; and a build waits, *Queued*, for as long as no worker asks.

**Trial run (2026-10-29):** results in [pdf-engine-trial.md](pdf-engine-trial.md).

**Built (2026-10-29):** PDF builds of a compilation, before editions exist: the API describes the book (packages/book), keeps its `book.json` in the file store and queues it; the PDF worker (apps/pdf-worker) renders the interior and the cover, and keeps the PDFs and the Typst sources beside it, all downloadable (the project owner's wish: the working files are assets too). The format was fixed at the trial's at first.

**Built (2026-11-23, roadmap Phase 1):** editions. A compilation has any number, all added by the user (none is made automatically, since 2026-11-26; *Build PDF* left the compilation page then, and returned on an edition build's page, §8); each holds trim size, binding, paper caliper and color, and its builds are made in it. A build can be made again from the `book.json` and Typst sources it kept, so a print is reproduced as it was. Margins, columns and type are still the defaults (Phase 3). This differs from the planned model (§8): the edition holds the format, and a build reads the compilation as it is. Replaced on 2026-11-28 (§8): the format is a checkpoint's, and a build reads its release's copy.

**Built (2026-11-24, roadmap Phase 2):** print-ready output for self-printing: chapter-opening drop caps that text wraps around (custom Typst code), the inner margin widening with the page count (found by setting the interior again), bleed as an edition option (off by default), a cover without a spine for coil and saddle-stitched books, and the LEB's 〚 〛 printed as ⟦ ⟧. TrimBox/BleedBox and PDF/X aren't needed.

**Decided (project owner, 2026-10-29): Typst.** Its three follow-ups (pdf-engine-trial.md §3) are done or dropped.

## 10. Documents (assets) and the map library

- **Documents** (built 2026-11-30, not yet placed in editions) are the book's assets, under this name: the user uploads images, maps and PDFs into **document collections** from the account menu (vision §3.9.1, domain-model §8.1), each with an optional title and caption, and metadata: type, size, date, pages, page sizes (a PDF's trim sizes, named where they're standard), pixel size and print size at 300 dpi (images), color profile, rights status (`own_work` · `public_domain` · `licensed` (+ license) · `permission_confirmed`), credit line. The effective dpi is worked out at each placement. How an edition places them: as picture leaves inserted after the build (§6.6, designed, not built); anchored inserts in the text (§3.2) aren't designed yet.
- Documents are private until published, like all user content (vision §4.2). Publishing an edition or template that contains documents goes through review.
- **ScriptureTips default image collections (first built 2026-12-06,** domain-model §8.1, *The library*; the open data below is still later): maps from BibleMapper (non-commercial: not for editions users sell) and images from OpenBibleImages (license per image), chosen by the owner (2026-12-05). Other candidates for starter maps are open data such as Natural Earth (public domain), OpenBible.info's geocoding of biblical places (CC BY 4.0) and the Ancient World Mapping Center (CC BY-NC: not for editions users sell). Candidate sources for default maps, landscapes and Bible characters are in [licenses.md](licenses.md) §6; open choices are [sources.md](sources.md) §8, item 43.

## 11. Open questions

1. ~~Rendering engine~~: **Typst** (§9).
2. Which printer profiles to support first, with a recommended shortlist and reasons. **Deferred** until after the first public release, which ships with the generic profile only.
3. Which binding layouts the exporter supports at launch. Printing and binding are done by the printer (files are download only), but the PDF must be laid out for the binding: the cover's spine width, a hardcover case wrap's extra bleed, and inner margins. Recommended: perfect-bound paperback first, hardcover from the printer shortlist.
4. A rich-text editor for notes pages and the preface (a new dependency). Recommended: TipTap's open-source core (MIT, built on ProseMirror, React, custom elements for scripture references, Yjs support for groups), without its paid add-ons; alternative: Lexical (MIT).
5. Which note-stream settings change what's printed (references only or full note text, link direction, limits and overflow, "not printed"), and so are kept in a release rather than being print settings (§5.3).

**Decided:**
- **Design templates** can be shared publicly from the start.
- **Print files are download only:** no ordering prints from within ScriptureTips.
- **Content license for published contributions:** CC BY 4.0 by default (anyone may reuse them with credit, including in printed editions), with a more restrictive choice per item.
- **Naming:** a printed book's content is an **edition**. A **release** is a snapshot of it, which has an **edition version**; its print settings are saved as **checkpoints**. A published compilation is a **publication**. An edition's releases page is labeled *Releases* (2026-11-29, §8; before that, *Publications*). *Publishing* a publication makes it public (domain-model §1.4); *publishing* a release makes it final and locks it, and makes nothing public (2026-11-27, §8). Replaced then: a release and an edition version being the same thing, and edition builds (by checkpoints).
- **Content is versioned, appearance isn't** (2026-11-26, revised 2026-11-27, §8): a release keeps everything printed; its print settings are saved in checkpoints, and can be changed while it's a draft; the license check against intended use and delivery countries, on each full PDF build, is deferred (2026-11-27, §4); releases are deleted with their edition and compilation. Replaced on 2026-11-27: numbering releases when they're made (R1) and published builds beneath them (R1E2), and edition builds with the intended use and delivery countries set on each (where those are set waits for the license checks).
