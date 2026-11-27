# @scripturetips/pdf-worker

The PDF worker (book-designer.md §8, §9): takes jobs from three BullMQ queues on Valkey (`pdf-full`, `pdf-preview`, `pdf-boost`), one at a time on each, so a boost preview never waits behind a whole Bible. It reads the job's `book.json` from the file store and renders it with Typst (packages/book templates). The API (apps/api `CheckpointsService`) queues the jobs and reads their state from the queues.

- **A full build** (a checkpoint, `pdf-builds/{checkpoint}/`): `print.pdf` (the interior with bleed and the inner margin widened for binding), `read.pdf` (the same pages for reading on a screen: no bleed, the inner and outer margins evened, bookmarks for the books) and `cover.pdf`, with the Typst sources beside them.
- **A preview** (`previews/{book}.{boost|full}.{left|right}/` under the checkpoint): PNG page images at 110 ppi of one book, the whole book or, in boost mode, its first two pages; `first=left` starts it on a left page. A preview's inner margin is the settings' own, not widened for the page count: only the full build knows the count.

- **Its own container** (`infra/docker/pdf-worker`): Node, Typst, poppler-utils (page count) and the fonts (Gentium, Ezra SIL, downloaded and checked against the hashes in docs/license-evidence), never in the API's or web app's. In development it runs the workspace's code (`./dev up` starts it, restarted on change); production packaging comes with hosting.
- Environment: `VALKEY_URL`, `FONT_PATH` (default `/fonts`), the file store's `STORAGE_*`.
- **The interior is set in passes** (`render.ts`): the inner margin widens with the page count, and a wider margin can add pages, so after the first pass the book is set again with the margin its page count asks for, until that stops changing (it moves in 0.5 mm steps) or three passes. A whole Bible is two or three passes of about two and a half minutes. The margin used is reported (`innerMargin`) and kept with the build.
- Fonts come only from `FONT_PATH` (`--ignore-system-fonts`).
- A job is tried once; a failure is reported with Typst's message. A full build's result carries the renderer and version (`typst --version`), and a spine of 0 for a coil or saddle-stitched binding.
- **Tests** (`build.test.ts`) render a real book with Typst (and check the PDFs' real page sizes with `pdfinfo`) and the fonts the toolbox image carries. Run: `./toolbox pnpm --filter @scripturetips/pdf-worker test`
