# Changelog

What changed in ScriptureTips, newest first, in terms of what people can do. Format after [Keep a Changelog](https://keepachangelog.com/). The browser extension and the website plugin each have their own version (`apps/extension/package.json`, `apps/widget/package.json`); their help is on scripture.tips, versioned the same way.

The platform's version is its git tag, `vMAJOR.MINOR.PATCH`. Tagging builds the API, web and site images under that tag, and production pins it (`infra/deploy/README.md`, Releases). Entries from before v0.0.1 are dated instead.

## [Unreleased]

## [1.10.0] - 2026-12-13

A guide to making your own printed Bible.

### Added

- **The guide** (`/guide`): 38 topics in eight groups, from the first idea to a bound book. It starts with what you'll need and how a book is made, then follows the path: make a compilation, make an edition and a release (choose the books, page size and binding, generate the pages, make a copy), design pictures and add picture pages, and print and bind (make the PDFs, the printing order, trim and bleed, binding types). Troubleshooting, a glossary and short explainers (compilations, canons, licenses, how a book is made, reading a layout, the account menu) sit beside the lessons. *The page designer in detail* covers the designer's three tabs, placing and resizing, and layers and aligning.
- Each lesson has numbered steps, with screenshots taken from the real app and numbered circles that match the steps. Topics link to each other, and the guide is searchable.
- The home page has a banner inviting people to the guide, with an illustration made with Hailuo AI (credited, and noted as AI-generated).
- A compilation's in-place verse editor now links to the verse's own page, where you write your own wording or change its notes.

### Changed

- The guide's search box looks like the app's other fields.

## [1.9.1] - 2026-12-13

### Fixed

- The refresh icon beside the edition's settings is gone: when the book's pages need generating again, the preview is covered by a card with a *Generate pages* button, as the workspace's is.
- Saddle-stitch Arrange: a booklet card now shows only its first three picture pages as thumbnails with a + for any more (a dash when none); opening a booklet shows its own arrangement, like a perfect-bound book's, with its text between the picture leaves.
- A page facing the picture page being designed (page 6, say) offers the same *add pictures* card on hover as it does flipping through.
- Flipping through a saddle-stitched booklet, a blank page offers the same *add pictures* card on hover as a text page does, so pictures can be added after the blank pages at the end of a booklet.

## [1.9.0] - 2026-12-12

Bible printing's release editor, rebuilt around one book per release.

### Added

**The release workspace**

- You choose a book's binding when you make it. Perfect, coil and hardcover books can be changed into one another; saddle stitch is fixed.
- *Arrange pages* is a workspace of cards of one size, evenly spaced: the books of a perfect, coil or hardcover book (or the booklets of a saddle-stitched one), the title and credits pages, and picture pages, books drawn as books, designed pages as thumbnails and blank ones as placeholders. A note explains any empty page, and the picture, text and total page counts sit beside it. A + offers picture pages before each card, between books and inside them; a picture leaf added inside a book splits it into parts, which join again when the leaves are removed. Up to 32 picture leaves can go in one place, and designing works on every page of a long run.
- In perfect, coil and hardcover books, picture leaves can go between two books that share a leaf: the back of the first book's last page is left empty, for a graphic or a quote (it prints on the text's paper, so it may show through), and the pages that change sides have their margins swapped, so no Bible text prints on the picture paper.
- Opening a book flips through it, with undo, redo and the page arrows in the same header as the preview and a back arrow to the workspace. A *Flip through* tool lists the books, or a saddle-stitched book's booklets, to jump to; a picture page opened while flipping is designed beside the page facing it, text included. Reading, designing and viewing sheets turn pages one way, with the same footer under every page, and *Full sheet* holds while turning, with the grid on text pages too.
- Generating the pages again keeps your picture leaves, each moved to follow its verse in the new layout, and tells you which moved (a note you can dismiss).
- A release's PDFs are made when you download them (*Make the PDFs* in the Download tool), not after every build or change. Changing a setting after the pages were generated fades the arrangement and downloads, read-only, with a card in the middle explaining that the pages need to be generated again, until you do or undo the change.
- While the pages are generated, the browser tab's title says so, and then that they're ready.
- A release open on several devices or tabs stays in step: changes appear within seconds, and a save never silently overwrites another's. When both changed the same thing, you're asked which to keep, with a picture of each page or a list of the differences.

**The release editor**

- Four tools in an accordion on wide screens: *Design*, *Content*, *Arrange* and *Compile*, with the edition's and release's names above them. Renaming, copying and deleting the release are in a cog menu at the top right.
- Undo and redo (buttons over the preview, and Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y) step through your changes to the settings and the page being designed, in the order made, and say what they'll change when you hover ("Undo: top margin 15 mm"). They appear once there's something to undo.
- Quick mode previews each change at once; the changes can still be undone.
- The page and font settings, binding (with a saddle-stitched book's sheets per booklet) and paper thickness show a summary of what's set until you open them, with the margins drawn on an open book.
- *Books*, *Annotations* and *Translator's notes* have headings with what's printed under them (books, chapters, words). They list all your collections and every translation's notes: ticking one adds it to the release. The Old and New Testaments are open to begin with, and the editor remembers which sections you open on each device.
- The preview keeps the last pages on show while the next one is made, and a stale preview can still be paged through, faded, until you regenerate it.
- Sheet paper can be chosen for any binding, under the page size, with where on the sheet the pages print (a side, a corner or the center): a coil, perfect or case bound book's Print PDF is laid out on that paper, and a saddle-stitched book's booklet sheets use the same choice, the back of each sheet mirrored so both sides line up. X and Y compensation fields, in mm, points or inches, move what is printed to calibrate for your printer.
- Word counts count a reference such as "John 3:16" as one word, also as translator's notes write them ("1 Enoch 1:9", "Ezra iv. 7").

**The page designer**

- A *Border* element: plain lines (line, double, dashed, dotted, rounded) or ornamental frames (certificate, classic corners, beaded, Greek key), or none, with its color, thickness and a background color that can be see-through. Put one behind text over a photo to make it readable. It prints as it shows on screen.
- Choose several elements with Ctrl and a click (on the page or in *Layers*), then drag them, move them with the arrow keys or delete them together.
- An *Align* tab: line the chosen elements up by their edges or centers, or spread them evenly, edge to edge or touching, across or down; or give them the same width or height. *Relative to* the whole page, the print area inside the margins, or the first or last chosen.
- A grid of dashed lines at a size you choose in mm, pt or in, counted in from the bleed's edges, and snapping to it and to the other elements' edges and middles.
- *Trim off* shows the page at its trim size, closing up the bleed to show how two facing pages meet; *Full sheet* shows where it prints on the chosen sheet of paper. Previous page and Next page turn through the book.
- Its own color picker, the same on phone and desktop, with ready colors, a shade square, a hue slider and a color code.
- On a tablet or phone the toolbox is a bar under the header that opens over the page, with undo and redo in it.

**Pictures**

- The picture chooser opens on a card for each place to choose from (your documents, maps, illustrations), then lists its documents. A field finds pictures by words in their title, caption, credit or file name, through all of a collection. A picture's *Document* item opens it at once (a multi-page document still offers its pages first).

### Changed

- A release has one set of settings and one set of generated pages, replaced when you generate them again. The Images tool is gone: add and open picture pages from *Arrange pages*. *Export PDF* is now *Compile*.
- In the page designer, a chosen element's menu button is inside its top right corner, and its menu opens beside it, below the element or above it when its top is in the lower half of the page. Clicking the chosen element again, or outside the designer, unselects it, and it can be dragged wherever it is, even under others. Resizing a picture by its corners keeps its proportions (hold Ctrl to stretch); the *Size and position* bar puts the position above the size, with a chain to keep them in proportion.
- On a touch screen, dragging over something on a picture page scrolls; tap it first to move it. The buttons under the designer are named: Trim, Sheet, Snap and Grid.
- The *Subheading* element is gone: a heading does the same, at any size and style.

### Removed

- Checkpoints and the History tool: *Make a copy* keeps a version of a release, its settings and picture pages included.
- Versions of picture page designs, with comparing them and copying a design in from another release: each picture page's design is its own.

### Fixed

- A saddle-stitched book's booklet sheets with bleed on printed each page 3 mm too high, cutting off the top of the page.
- In the page designer, the grid lines up with the edges of the printed area, inside the page's margins, and runs on to the paper's edge; elements snap to it. A border box gets a white background when you choose white for it.
- *Arrange pages* says a book's first page starts at its first verse (Ruth 1:1), not at the chapter its page ends in (Ruth 2:1). Pages generated before keep the old verse until they're generated again.

## [1.8.1] - 2026-12-07

### Changed

- Much smaller Bible-printing PDFs with pictures: each picture is cut down to the part its page shows, at 300 ppi in the print PDF and 150 ppi in the reading PDF, so a large map zoomed in on no longer carries all its pixels.

## [1.8.0] - 2026-12-07

### Added

- Design picture pages in Bible printing: any number of pictures and text boxes on a page, dragged into place and resized, and turned to any angle (they print turned). Undo and redo step back and forward through a page's changes. Pages designed in earlier versions print as they did.
- Templates to start a page from, in the page designer's *Elements* tab: a card for each, with a picture of its layout.
- The page designer's tools are in two tabs: *Elements*, tiles for adding a picture, a heading, a subheading or a caption, and *Layers*, where each layer is dragged by its handle to put it in front of or behind the others, or deleted with its trash button (Undo puts it back).
- Pictures on the page: dragging one moves it within its frame, Shift and a drag move the frame on the page, and Shift and the mouse wheel zoom it, 5% a click (1% with Ctrl+Shift). A button in the middle of a chosen picture opens a menu for its size and position, its fit (cover or contain) and its document and page, and dragging that button moves the frame.
- Text on the page is typed in place: double-click or double-tap it (or press Enter on it), and click away or press Escape when done. A pencil in the middle of a chosen text opens a menu for its font size and alignment, its style (bold, italic) and color, and its size and position.
- R turns the chosen picture or text 5° clockwise and Shift+R anticlockwise, 1° with Ctrl.
- A design can spread across two facing pages, such as a map across an opening of the book, printed continuous across the fold.
- A design used on several pages, or in several checkpoints, is kept in versions: changing one page never changes another until you choose to use that version on the others.
- Pictures to start with: ScriptureTips' own collections of watercolor Bible illustrations and Bible maps, under *Documents* and when choosing a picture for a page. A page with one of the maps prints its credit.

### Changed

- While a page is being designed, the build editor's heading reads *Page editor*, and *Arrange pages* in the toolbar goes back to the arrangement.
- Remote PDF workers need updating to this version, to print the new page designs.

## [1.7.2] - 2026-12-05

### Fixed

- A remote PDF worker is given 10 GB of memory by default, up from 6 GB, enough to generate the pages of a whole Bible with its notes. A Typst run killed for lack of memory now says so in the worker's log.

## [1.7.1] - 2026-12-05

### Added

- *Content* in the build editor: tick the books, annotations and translator's notes a release prints, under the Old Testament, New Testament and Additional writings, each collection, and each translation, book by book. A heading's tick takes all of its own. The ticks are saved with the print settings, so they show after *Regenerate preview*, and a Bible can leave out books or notes in one release and keep them in another. Import one of your annotation collections, or another translation's notes where its license allows, into a draft release. Annotations aren't printed yet.
- *Notes on this page* in the build editor's *Content*: the translator's notes and annotations on the chapters the preview's pages show, each with a tick to print it or leave it out. It follows the preview as you turn its pages, so you can choose note by note what each page prints.
- Sort the books a release prints: in *Content*, drag a book by its handle into the order you want within its section (Old Testament, New Testament or Additional writings). The full PDF prints them in that order.
- *Make a copy* in a release's editor: a new release of the same edition, named, with the same text and every saved setting, to print it another way (smaller, with fewer notes) while the original stays as it is. A published release can be copied too.
- A printed Bible prints the annotations and links ticked in *Content*, with the translator's notes at the foot of the page and lettered with them: each after the words it was made on, or at the end of its verse. A link prints the passage it links to, then its note.

### Changed

- The build editor's *Build PDF* is now *Generate pages*, with a help icon explaining why the pages are generated and what comes after: arranging them, downloading and publishing.
- Bible printing lists your releases under each edition's name, and a release opens straight into its editor. A new edition asks for its paper size and is made with its first release, a copy of your compilation at that moment, which opens in the build editor. The edition's own pages (Reader, Annotations, Translator's Notes, Releases and Settings) and its description are gone: rename the edition and the release, or delete the release, from the release's editor. Deleting an edition's last release deletes the edition.
- A published release opens in a locked editor, with its PDFs to download and *Make a copy*, and can be deleted, with its PDFs, after a warning.
- Deleting a compilation keeps its editions and their releases, which hold their own copy of its text.
- Translator's notes in a printed Bible run on one after another under each column, wrapping like a paragraph, instead of taking a line each, which leaves far less white space. They sit at the foot of the page, on a book's last page too, with any spare room above them, and a book's last page now has its two columns balanced when it has notes too (unless it has fewer than ten lines). A full PDF build takes one layout pass fewer, so it's quicker, and a whole Bible no longer fails to settle. Remote PDF workers need updating to take full builds.

- The build editor's page number and running head are chosen in the *Page* tool, under the margins, instead of a *Page numbers* tool of their own.

### Fixed

- Importing a translation's notes into a release whose text is partly from that translation (LEB in Genesis only, say) adds its notes to the other books, instead of leaving them on the books it's the text of.
- The build editor's page margins and the space between columns are shown in inches when your account prefers inches, as the page size already was.

## [1.7.0] - 2026-12-03

### Added

- *Page numbers* in the build editor's Design tools: put the page number at the top or bottom, in the centre or the outer corner, and the running head at the top, in the centre or the outer corner. A full build now sets the text without page numbers and stamps them on afterwards, ready for picture leaves to be inserted between pages; remote PDF workers need updating to take full builds. The page that opens a book no longer has a running head above its title. A book's last page ends with its two columns of equal height, unless it has footnotes, which the balancing can't make room for; the columns may differ by a line or two.
- *Preferences* in the account settings: choose millimeters or inches as your unit of measurement. The build editor's guides and ruler use it until you pick a unit for them.
- Saddle-stitched Bibles: the interior is padded with blank pages to a multiple of 4, and a full build also makes a *Booklets* PDF: the pages two to a side, in printing order, a booklet at a time, centered on the sheet paper chosen with crop and fold marks, for printing on both sides, folding and stapling. *Sheets per booklet* and *Sheet paper* are chosen beside the binding. Remote PDF workers need updating to take full builds.
- *Documents* in the account menu: upload PDF, PNG and JPEG files (pictures, maps and pages to add to a printed Bible) into document collections, made and named as annotation collections are. Each document shows a thumbnail and its type, size, page count, page size (such as A4, or each size when its pages differ) and upload date, and an image how large it prints at 300 dpi; open it to give it a title, a caption, its rights and a credit line, or to download it. Documents can be copied, linked or moved between collections by dragging their handle. Each file can be up to 50 MB, and each account has 1 GB of storage.
- *Export PDF* in the build editor now has *Arrange pages* and *Download*. Arrange a built Bible: split a saddle-stitched book into booklets (a slider for each booklet's sheets), insert leaves of pictures between its pages on the paper you choose, and design each picture page: pick a document from *Documents*, choose how it fits (the whole document, or covering the area), whether it goes to the page edge or inside the margins, and add a caption. Each booklet can be flipped through, two pages at a time, before the PDFs are made. Picture pages have no page number or running head and are counted in the page numbers after them. Binding, paper thickness and booklet sheets are changed on the built book without a new preview; moving between a perfect or case binding and a coil or saddle stitch needs a new build and asks first.

### Fixed

- Waiting on a preview or a build no longer fails now and then with "Something went wrong" when the PDF worker finishes at the moment it's checked.
- In the website plugin and the browser extension, a New Testament reference in a translation that has only the Old Testament (the JPS) says it isn't in that translation, instead of failing.

## [1.6.0] - 2026-11-29

### Added

- The build editor's *Export PDF* tool, now beside *History* rather than under *Publishing* (where it was *Downloads*), lists the cover, print and reading PDFs with their sizes, each with its own download button, above *Publish*.
- The build editor's preview has a zoom in its footer: *Two pages* across the pane, *One page* across it, or *Actual size* as printed; zoomed in, the pages can be dragged sideways. *Guides* beside it shows rulers outside the pages, on all four sides; hovering or long-pressing it (or the *Ruler* button) picks millimeters, inches or points. The zoom, page view, guides and ruler are remembered on the device, as quick mode is. A movable ruler can be dragged over the pages to measure; a tap or right-click opens its menu to rotate it or set its length, and once clicked it takes keyboard shortcuts (R to rotate, Ctrl+L to lengthen). Its menu can calibrate the screen against a real ruler, so *Actual size* measures true on that device.
- Bible printing on screens narrower than 1152px: the edition pages are one column, with the breadcrumbs at the top and the edition's menu across the page; the annotation, translator's note and release cards fill the width; and the build editor's tools open from a menu in the preview's header, each in its own window. Under 640px the preview's header is two rows.
- The app emails the webmaster a critical alert when no PDF worker at all has asked for work in 15 minutes (`ALERT_EMAIL`, `WORKER_SILENCE_MINUTES`), and again when one is back. One worker offline while others still take jobs isn't alerted on.

### Changed
- The build editor's pages lie on a grey desk with a fine edge, so the paper's edges show, and with bleed a dashed line marks where each page is trimmed.
- *Bible printing* explains what your editions are, and how to open one or make another, above their cards.
- Form buttons are centered, on pages as in dialogs, and the account page's *Save* is no longer stretched across the page.
- An edition's *Releases* page explains what a release is.
- *Compilations* starts a new one from a **+** card at the end of the list, as editions and releases do.
- A list's add button (*+ New collection*) sits at the list's bottom right.
- Text boxes of several lines in forms use the same typeface as one-line fields.
- An edition's *Annotations*, *Translator's Notes* and *Releases* cards are wider, the same width as *Choose compilation*'s.
- *Choose compilation* shows each compilation's books, chapters and words by section in a table.
- *Choose compilation* opens in a modal over *Bible printing*, from *Get started* or the **+** card, instead of on a page of its own.
- *Bible printing*, before your first edition, centers its welcome, with *Get started* as a card.
- The build editor's *Boost mode* is now called *Quick mode*.
- An edition's *Publications* page is now called *Releases*, in the editor's menu and its breadcrumbs, and it's at the top of the menu.
- The edition editor's menu looks like a menu: a panel with a row for each page and the current one highlighted. Renaming and deleting an edition moved from the cog to a *Settings* page in that menu.
- An edition can have a description of up to 500 characters, on its *Settings* page, to remind you what it's for. It isn't printed or shown to anyone else.
- *New release* is a **+** card after the draft releases, like the new edition card, and asks for the release's name, which no other release of the edition may have, and its paper size. The name heads the release's card, to tell your releases apart.

### Fixed
- On a narrow screen, starting *Build PDF* closes the tool's window, which hid the build's progress.
- An edition's *Annotations* and *Translator's Notes* cards, and their counts in its menu, show how many chapters the notes are in.
- An edition's *Annotations* and *Translator's Notes* cards are chosen with a round check at their top right, and a chosen card is highlighted.
- Help tips (the **?** beside a setting) near the right edge of the window no longer run off it, and on a phone opening one no longer zooms the page.

## [1.5.1] - 2026-11-29

### Fixed
- *Build PDF* and previews of a whole Bible no longer bring the site down. The API assembled the whole Bible in its own process before queuing a build, and ran out of memory. *Build PDF* now answers at once: a separate service (`api-jobs`) writes the book's description one Bible book at a time, using about a quarter of the memory, and hands it to the remote workers. A preview now reads only the book it shows. Licenses are no longer checked again when a release is printed: they're checked when the release is made.
- A remote PDF worker no longer writes a proxy's whole error page into its log (Cloudflare's shows the worker's own IP address): only its title.

## [1.5.0] - 2026-11-28

### Added
- Full PDF builds are processed offsite by remote workers, which ask the site for work over HTTPS: several can share the work, and they can be started on demand. A build waits as *Queued* until a worker takes it. The site registers each worker and gives it a token, which can be revoked (`infra/deploy/README.md`, Remote PDF workers). Workers upload in chunks (`WORKER_UPLOAD_CHUNK_MB`, 32 MiB by default) so each request stays under a CDN's size limit.

## [1.4.1] - 2026-11-28

### Added
- Test accounts for trying the site: the API image seeds an account for each email address given, with compilations and about a year of study (hundreds of annotations and links in collections, dated through the past year), and tears them down again with everything added to them since. It touches only accounts it made (`infra/deploy/README.md`, Test accounts).

## [1.4.0] - 2026-11-28

### Added
- *Bible printing*, in the account menu (it needs a handle): a welcome with *Get started*, then your editions as cards. *Choose compilation* shows each of your compilations with its composition and the size of each section; *Select* names a new edition of it. An edition's editor has a *Reader* (its text as it prints, a chapter at a time, with its notes), *Annotations* and *Translator's Notes* (tick the collections and translations it includes; a translation whose license doesn't allow its notes is greyed), *Publications*, and a cog to rename or delete it.
- Releases of an edition: *New release* keeps a copy of the edition's text, translator's notes and chosen collections, which later changes don't touch, and opens its build editor. There you set the page size (common sizes or your own), margins, font, text size, line spacing, binding, paper thickness, color pages and bleed, and preview any book as facing pages, its first page on the left or right; boost mode previews a book's first two pages almost at once. Each set of settings you preview is kept in *History*, to restore or delete. *Build PDF* builds the whole book in the background, then shows its page count, spine and inside margin, and gives the cover, print and reading PDFs to download. Once you've downloaded the print or reading PDF, *Publish* names the release, asks you to declare it lawful and true, and locks it with the next version number (#1, #2 …); nothing is made public. Draft releases can be deleted from *Publications*. Links and annotations aren't printed in the PDF yet.
- PDF books open each chapter with its number as a drop cap two lines tall, with the first lines of text set beside it.
- A thick book's inner margin widens with its page count, so it opens flat; a coil or saddle-stitched book keeps its margin. Each build shows the margin it used.
- A book can print past the trim (3 mm bleed). It's off by default: before, every PDF was set with a bleed.
- The LEB's 〚 〛 marks print as ⟦ ⟧, which the book's font has.

### Changed
- The production deployment runs the PDF worker (`infra/deploy/compose.app.yaml`, its own image), limited to 2 CPUs and 1 GB by default. Previews fit in that easily; a whole Bible's full build needs about 5 GB, so under the default limit it fails (cleanly, without retrying).
- Every page but the home page shows breadcrumbs at its top left (*Home*, the pages above, the page you're on). They replace a verse's *Back to …* link.
- In a compilation's reading area, *Read*, *Compare* and *Edit* sit at the left, and *Study* at the right.
- Reading a compilation, the translation being read is shown by its full name and abbreviation, and chosen from that underlined link (with a down arrow) under the blue chapter bar at the right, instead of a button beside *Study*.
- A compilation's page has a ☰ menu at the end of its section tabs, with *Compilation settings* and *Delete*, which was a button beside *Publish* and *Build PDF*. The title and abbreviation are changed in *Compilation settings*, no longer by clicking them on the page.
- On the annotations page, a collection is renamed where its name stands (the pencil beside it; Enter saves, Escape cancels) and deleted with the trash icon at the end of its row. *+ Add* sits at the right, under the list, and *+ New collection* is centered under the collections.

### Removed
- *Build PDF* is no longer on a compilation's page. PDFs are built from an edition's releases, on *Bible printing*; a build's book description and Typst sources aren't offered for download there for now.

### Fixed
- Adding an annotation or a link on the annotations page no longer asks you to make a compilation first. They belong to no compilation: words selected in a translation need none, and the passage to link to is picked from that translation.

## [1.3.3] - 2026-11-25

No changes people would notice: the end-to-end tests reload their reference data when another branch migrated it.

## [1.3.2] - 2026-11-25

### Added
- Every sign-in email says what to do if you didn't ask for it: a link that stops us emailing your address again (and a one-click unsubscribe for mail programs that offer one). We keep a one-way fingerprint of the address to honour it, never the address itself, and you can change your mind on the same page. Once someone has signed in with a code, that link stops working and says to close the account instead.
- The time and IP address of each request for a sign-in code are kept for 90 days to trace abuse. The privacy policy now says what sign-in collects and where email goes.

### Fixed
- Sign-in no longer fails behind a shared cache: the bot-check puzzle, account and sign-in answers are sent as `no-store`, and the sign-in form asks for a new puzzle after a failed request.

## [1.3.1] - 2026-11-24

### Changed
- The production deployment (`infra/deploy/compose.app.yaml`) opens accounts: sign-in codes are emailed over SMTP (Amazon SES), with Valkey and Garage added to the stack.

### Fixed
- The study window keeps its size and place when the browser window is made smaller and then larger again. Before, it stayed shrunk to fit the smaller window.
- After saving a verse's wording or your own rendering, the confirmation ("Saved as a correction." and the like) stays on screen. Before, it vanished as soon as the page updated.

## [1.3.0] - 2026-11-22

### Added
- Opening a compilation from your list starts the study window expanded, centered on the screen, at a size that suits it (four sizes, by screen width, up to 1000 × 600).
- The study window's footer has three checkboxes: *Word types*, *Translator's notes* and *Your notes*. Hover each for what the colors mean, the translations with notes on screen, or your note collections, each with its own checkbox to show or hide it. Your choices are remembered.
- In study mode, translator's notes are marked in the compare and edit views too, and each note says which translation it's from.
- Your notes (your scripture links) are marked in the text with letters (A, B …), and listed under the passage (or under the table in compare and edit), grouped by collection, then by translation. Translator's notes are listed apart.
- A note's letter in a list takes you to the start of its verse, which flashes sky blue; a mark takes you to its note in the list. References in notes show the ScriptureTips passage tooltip.
- In study mode, the notes of translations that aren't on the page can be shown too: the footer lists every translation with notes on the chapter (off until you tick them). In read mode their marks go at the end of each verse; in compare and edit, under a line below the verse in your compilation's column. They're listed with the other notes.
- A compilation's base translation can be a compare column, to see the compilation beside the translation it started from.
- Annotations: in study mode, select words and choose *Annotate* in the tooltip to write your own note on them. They're marked, listed and highlighted like your links.
- An *Annotations* page in the account menu lists your links and annotations by collection. Each collection opens to a scrolling list, one line per item, and what you just did is confirmed in a toast at the foot of the window. Rename or delete a collection in its box, and make one with **+ New collection**, which takes a description too: the preface for the translation it's printed or published with (up to 2,000 characters).
- On the *Annotations* page, add an annotation or link with an open collection's **+ Add** (choose a translation and a passage, select the words, then add a comment, a link or both). Open one to edit its text, or a link's note and target. Drag its handle onto another collection (or press the handle, then choose the collection) to copy, link or move it there: a link puts the same item in both, a move takes it out of the collection it was in, and a copy is one of its own to reword. Its trash icon takes it out of that collection: it stays in the others, and is deleted (once you confirm) only from its last one.
- Press an item's translation abbreviation to see its verse in full and move or copy it to another translation (or your compilation's own wording), on the words you select there. A link not pinned to words shows an abbreviation too: open it to pin the link to words in any translation.
- The passages on the *Annotations* page show the ScriptureTips passage tooltip, in the translation the annotation is in. A link's window starts with its verse in full, finds a new target as you type (pick a suggestion to fill it in), and explains with a **?** where its note is used. Its target search matches your words in every translation and shows each verse in the translation the link is in, so you can find a verse by the wording you know.
- The study window's *Your notes* lists your collections, each shown or hidden on its own.

### Changed
- A link made in a compilation's own text is pinned to the compilation, even where the verse is taken unchanged from a translation, so it no longer shows in that translation's column.

### Fixed
- The website plugin's passage tooltip can be used on links inside a modal dialog (it was behind the dialog).
- Note tooltips stay beside their mark across the reading columns and in the comparison table, without the paragraph's indent.
- Jumping to a note or its mark no longer hides it behind the reading head.

## [1.2.0] - 2026-11-21

### Added
- The website plugin (version 1.1) can put a search on any page: an empty `<div class="st-search"></div>` gets a field for passages, words and Strong's numbers, with suggestions as you type, results that scroll on, and a picked passage read in place. The field and the results can sit apart, and a page can give its own callback for what picking does. The search code loads only on pages that use it, and the help has a new Search section with live demos. A picked passage opens a reader in place: the blue bar with the previous and next chapter, a book picker, a translation picker, and *Read in context* and *Read the whole chapter*. A search can run as you type (`data-search-on-type`). A small "Powered by ScriptureTips" credit sits at the foot of a search. A search's long lists can load on scroll (the default), with a *Show more* button, or stop at the page size (`data-more`).
- The reader has a search field beside Translation: a plain field with a magnifying glass. It grows over the Translation menu when you click it, with a Search button, and its suggestions (passages, and verses found by their words) open in the reader.
- A note mark in the verse text shows the note in a tooltip when you hover or focus it (on a phone, tap it). The list of notes under the passage stays.
- The passage tooltip of the website plugin and the browser extension marks translator's notes too: a note's mark in the verse shows the note on hover, focus or tap, and you can move onto it to select its text.
- The plugin's help has live demos of the passage tooltip (references, translation menu and pin, notes, leaving parts out, your own links, text added later), beside the search demos.

- A small "Powered by ScriptureTips" credit sits at the foot of the passage tooltip of the website plugin and the browser extension, as it does under a search.

### Fixed
- The passage tooltip of the website plugin is styled on pages whose content security policy blocks inline styles (`style-src 'self'`), such as the scripture.tips help: it adopts its styles as a constructable stylesheet instead of adding a `<style>` element.
- The passage tooltip no longer closes while you use its translation list: the browser's list opens outside the tooltip, so picking a translation looked like the pointer leaving. The tooltip now stays open until the pointer comes back onto it and leaves again.

## [1.1.0] - 2026-11-20

### Changed
- The reader's books are a dropdown from the book's name in the blue chapter bar (the sections as tabs inside it). The passage is edited in the bar (the pencil beside the book and chapter), and the Translation dropdown sits under the bar, to the right, named by the translation's abbreviation. A part of a chapter has "Read in context" and "Read the whole chapter" links under it.
- The reader shows several translations at once: the passage is stacked under each one's name, with its own credit. Translation is a list you tick (one always stays on, and the address keeps your choice in `?with=`); signed in you can show up to 40, and a guest up to 6.
- The Translation list shows your compilations and favorites, and the other translations under a heading that opens and closes (the choice is remembered in the browser; closing it turns those translations off). Checkboxes in its footer select or deselect a whole group. A long name is clipped to one line and opens out when hovered.
- The home page search always covers every translation: the translation list is gone. A passage opens in your first favorite translation, and a verse found by its words opens in the translation it was found in. The field and button are narrower on a wide screen.
- The translation list, a translation's books and its passages can be kept by browsers and caches (they were not cacheable before).

### Added
- The previous and next chapter arrows in the reader's bar say which chapter they go to when hovered, and a spinner shows (and the text dims) while another chapter or other translations load.
- Search keeps every word of a "quoted phrase" ("money is the root of all evil"), and leaves out only "the", "a", "of" and "and" from a plain search; small words like "before" count.
- The search results scroll on without end: the next verses load as you reach the bottom of the list, on the home page and in the study window.
- Search lists a verse once, not once for every translation that has it, so a limited list reaches more verses.
- Search keeps small words you type ("shoot before") and lists the verses where your words sit closest together first.
- Search finds a verse by words spread across translations (one translation has one word, another has the other), shows each translation's words, and lists near matches after the full ones, saying which word is missing.
- Study mode works in a compilation's Read tab too: the words are marked, and selecting them opens the same tooltip (what they are, dictionary, search, links).

## [1.0.0] - 2026-11-15

The first production release: the websites (`scripturetips.com` and `scripture.tips`) are live from here on, because the browser extension depends on them.

### Changed
- A long passage in a tooltip scrolls inside it: the reference, translation menu, pin and *Read more* stay in view (extension and website plugin).
- *Read more* in a passage's tooltip goes to the chosen outside reading site (not always the ScriptureTips reader), with the site's name beside it.
- The link generator's page (where it opens in a tab) has the same brand and layout as the settings page: the artwork behind a panel, the logo beside the heading, and the artwork's credits.
- The extension's settings show the sites it is turned off on as cards (a heading each, edited by clicking it, a red × that asks first), always in alphabetical order, instead of a text box with one site per line. A whole address typed in is cut down to its site.
- The extension's settings start with **Defaults** (where links go, the translation, and the link generator's format), then the sites turned off. The outside reading sites are edited in a window opened by the pencil beside "Where links go". The ScriptureTips address is under **Advanced settings**, closed until opened.
- The extension's settings show the outside reading sites as cards in full-width rows: the name as the title (only as wide as its words, and growing as you type) with a short translation menu beside it, the address below, and a red round × to remove it, which asks in a dialog first (Remove or Cancel; Esc or a click outside cancels). The cards can be put in order by dragging their handles (or with the arrow keys). Names and addresses are edited where they stand, by clicking or tapping them.
- The browser extension's toolbar popup shows the logo beside its heading, turns the extension on or off for the current site with a slide switch beside the site's name (green and right is on, red and left is off) instead of a checkbox, and leads to the link generator and the settings with two square 80px buttons. The link generator now opens as a window on the page you're on, which you can drag by its title bar and resize by its corner (it remembers where you left it), instead of a new tab; on pages the extension can't open it on, it still opens in a tab. In HTML, the links it makes open in a new tab. "Links go to" has its own line, with a cog beside it that opens the settings.

### Added
- Any number of passage tooltips can be pinned on a page (extension and website plugin): while some are pinned, other references open their own tooltip, and only one tooltip that isn't pinned is ever open.
- The extension has a round ? beside some fields (where links go and the ScriptureTips address in the settings, and the format in the link generator) that explains them in a dialog.
- The browser extension's toolbar popup has a footer with magnifying glasses to make the text of the passage tooltips larger or smaller (85% to 200%). The page's own text and the popup itself are unchanged, and the size is kept per browser. Help: "Making the text larger or smaller".

### Fixed
- Passage tooltips no longer pick up a website's styles: their text is a fixed 15 pixels in the tooltip's own font stack, and no page rule can restyle, hide or move them. In the browser extension, not even a site's `--st-*` theme variables apply; the website plugin still honors them.
- Searching for a range of verses, such as John 3:16-17, now previews every verse of the range, not only the first.
- Picking a passage in the home page's search goes straight to the reader, without first loading the passage into the search field.
- "Jude 1", "2 John 1" and the other one-chapter books (Obadiah, Philemon, 3 John) now show the whole book, not only verse 1. Verse 1 is "Jude 1:1".

## [0.0.1] - 2026-11-14

The first tagged version: the extension release.

### Added
- The `scripture.tips` site (`apps/site`): home, downloads, credits, privacy, terms and contact pages, and searchable help for the browser extension and the website plugin, with screenshots. Help addresses are versioned: `/about/{product}/{version}/{topic}/` stays accurate for that version, and `/about/{product}/{topic}/` is the current one.
- The website plugin is served at `/widget/scripturetips.js` and now has version 1.0.0.
- A production image for the site (`infra/docker/site`) and a `site` service in `infra/deploy/compose.data.yaml`.
- `./dev site` rebuilds the site's pages.
- `scripts/reference-dump.sh` builds the reference data dump (translations and original-language data) that production's database is restored from.
- A Woodpecker pipeline (`.woodpecker/`): the checks for every push and pull request to `main`, and on a `v*` tag, once they pass, the API, web and site images pushed to the container registry under that tag.

### Fixed
- The reader and the home page's translation picker were empty on scripturetips.com: the web image didn't pass the API's address to its server, which then looked for the API on its own loopback. The address is now set in the image, and is also the code's default.
- The JPS 1917 conversion test no longer crashes where the source texts are absent; it skips as intended.

### Changed
- The plugin's links open the site named by `ST_SITE` instead of the server the script was loaded from.

## 2026-11-11

### Added
- Release setup for the extension: a reader-only `scripturetips.com` (about, contact, privacy and terms pages), the `scripture.tips` data server, production images and Compose files, and the extension's split addresses.
- The dev stack is served through Caddy, with Let's Encrypt certificates through acme-dns.

## 2026-11-09 to 2026-11-10

### Added
- Browser extension 2.0, rebuilt on the shared `scripture-links` core: passage tooltips, links marked with the logo, a settings page with the artwork, logo and credits.
- The passage tooltip can be pinned open while you write elsewhere on the page.
- The API's `data` role for `scripture.tips`.

## 2026-11-08

### Added
- The website plugin: passage popups with a translation choice per link.
- *Link* in the study tooltip: private passage-to-passage links with the selected words quoted, highlighted on hover, and clickable.
- The search widget's default pick shows the passage.

### Fixed
- The tooltip closing after *Link* on phones; link highlights on Firefox for Android.

## 2026-10-31 to 2026-11-01

### Added
- Study mode: select words to see what they are, how they're used and their dictionary entries, in a floating window that can minimize to a bar.
- The original-language data (Hebrew and Greek words, Strong's numbers, morphology, lexicons, proper names), credited as its licenses require.
- The core search widget, on the home page and in the study window, with a search API for references, verse text and original-language words.
- Favorite translations with drag-and-drop ordering; a redesigned profile page and a user menu.
- Compilations as cards, started from a dialog; a 404 page.
- Buttons for the verses around a passage and for the whole chapter.

### Fixed
- The home search field no longer appears late.

## 2026-10-29 to 2026-10-30

### Added
- Compilations: layered translation choices by section, book, chapter or passage, single-verse choices, corrections and adaptations, own renderings with authorship evidence, and translator's notes.
- Publishing a compilation as numbered, hash-chained versions at `/p/{handle}/{slug}`, after an automated license check and consent, with the attributions licenses require.
- PDF builds of a compilation, rendered by a Typst worker.
- The compilation editor: read, compare and edit modes, in-place wording changes, a phone layout.

### Changed
- Dates are shown in the reader's own time zone; the system keeps UTC.

## 2026-10-28

### Added
- The reader, with translator's notes, a landing page and credits; book list in canon order with previous and next chapter links.
- Accounts with one-time email codes (no passwords), and canon profiles (Protestant, Catholic, Orthodox) chosen on the account page.
- The NestJS API for translations and passages, the PostgreSQL schema, and imports of the BSB, JPS, NET, RV and LEB texts.

### Security
- Next.js, nodemailer and NestJS upgraded for security advisories.

[Unreleased]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.9.1...HEAD
[1.9.1]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.8.1...v1.9.0
[1.8.1]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.7.2...v1.8.0
[1.7.2]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.7.1...v1.7.2
[1.7.1]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.5.1...v1.6.0
[1.5.1]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.4.1...v1.5.0
[1.4.1]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.3.3...v1.4.0
[1.3.3]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.3.2...v1.3.3
[1.3.2]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/ScriptureTips/ScriptureTips/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/ScriptureTips/ScriptureTips/compare/v0.0.1...v1.0.0
[0.0.1]: https://github.com/ScriptureTips/ScriptureTips/releases/tag/v0.0.1
