# @scripturetips/pdf-worker

The PDF worker (book-designer.md §9): takes builds from the BullMQ queue on Valkey (`pdf-builds`), one at a time, reads each build's `book.json` from the file store, renders the interior and the cover with Typst (packages/book templates), and stores the PDFs and the Typst sources beside it. The API (apps/api `PdfBuildsService`) queues builds and reads their state from the queue.

- **Its own container** (`infra/docker/pdf-worker`): Node, Typst, poppler-utils (page count) and the fonts (Gentium, Ezra SIL, downloaded and checked against the hashes in docs/license-evidence), never in the API's or web app's. In development it runs the workspace's code (`./dev up` starts it, restarted on change); production packaging comes with hosting.
- Environment: `VALKEY_URL`, `FONT_PATH` (default `/fonts`), the file store's `STORAGE_*`.
- **The interior is set in passes** (`render.ts`): the inner margin widens with the page count, and a wider margin can add pages, so after the first pass the book is set again with the margin its page count asks for, until that stops changing (it moves in 0.5 mm steps) or three passes. A whole Bible is two or three passes of about two and a half minutes. The margin used is reported (`innerMargin`) and kept with the build.
- Fonts come only from `FONT_PATH` (`--ignore-system-fonts`).
- A job is tried once; a failure is reported with Typst's message. A job with `stored: true` (a rerun) compiles the Typst sources kept with the build instead of the worker's templates, so a print is reproduced after the templates change. The result carries the renderer and version (`typst --version`), and a spine of 0 for a coil or saddle-stitched binding.
- **Tests** (`build.test.ts`) render a real book with Typst (and check the PDFs' real page sizes with `pdfinfo`) and the fonts the toolbox image carries. Run: `./toolbox pnpm --filter @scripturetips/pdf-worker test`
