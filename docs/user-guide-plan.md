# The web app's user guide: options and plan

Status: **draft** (2026-12-12; foundations begun 2026-12-13: `packages/help`, `/guide` routes, `app:` links, three Part 1 topics), revised after the owner's answers: the guide is **part of the web app**, in **New Zealand English only** (other languages possible later, not planned now), **one living guide**, accounts are open in production, the diagrams are drawn by us, and the first project is **Proverbs and Ecclesiastes**. Open questions are in §9.

## 1. What it is for

A guide for someone who knows nothing about print, design or how a Bible is put together, but thinks making one might be fun and rewarding. It starts from there, widens what they understand a step at a time, and leads them through the app to:

- **A.** make a compilation (their own Bible text);
- **B.** make an edition and its first release;
- **C.** design the release and add picture pages;
- **D.** print the PDF and bind it.

It lives in the web app, under its own address (`/guide`), beside the app's other documentation pages: topics in a navigable structure, searchable, screenshots with circles and captions, links into the app that work when the reader is signed in, and it can be read **beside the app** (a docked or floating panel, or a window of its own).

## 2. Technical options

### 2.1 Where the guide lives: in the web app (decided)

The guide is routes of the web app (`apps/web/src/app/guide`), rendered on the server from topic files kept in the repository. Being in the app brings what a separate site could not: the same origin, so it knows whether the reader is signed in, docking it is a plain panel, and a link into the app is an ordinary router link.

**Authoring format.** The existing help on `scripture.tips` is HTML fragments with a `topics.json` (title, summary, search keywords), links between topics (`topic:id`), images with required alt text and a build-time search index. The guide uses the **same format**, so there is no new dependency (MDX would need your approval, and brings nothing the fragments don't). The loader, the fragment processing (heading ids, topic links, image sizes), the link checks and the search index are in `apps/site/src` today; the sensible step is to move them into a shared workspace package (`packages/help`) that both `apps/site` and `apps/web` use, rather than copy them. This is a refactor of the site's code, with its tests moving along, done first and on its own.

### 2.2 Reading it beside the app

Three ways, which combine, now all on one origin:

| Way | Works on | Notes |
|---|---|---|
| **a. A dock in the app** (primary) | Every browser, tablets too | A panel in the app's root layout (so it survives page changes) showing a guide page in an embed layout (no app header or footer). Floating (drag, resize) or docked left, right or bottom; the choice and size remembered per device; a bottom sheet on a phone. Same origin, so no frame policy or message passing is needed beyond a plain frame (or the guide rendered into the panel directly). |
| **b. A window of its own** | Desktop | An "Open in a window" button (`window.open`, a named target, reused). The user arranges the two windows. |
| **c. Document Picture-in-Picture** | Chrome and Edge, desktop | A floating window above other applications, later, as an enhancement. Not in Firefox or Safari. |

Linking the two: a guide link into the app (`app:` link, §3) navigates the app's own window (the panel stays open); the app can open the guide at a topic ("Help for this screen": a route names its topic); and the panel reopens where it was. Signed out, a link into the app goes through sign-in and returns to the page asked for (to confirm that sign-in already returns; §9).

### 2.3 Screenshots

The existing `capture` crops to what a topic is about and rings one control. The guide needs more, and the right way is to draw it **in the page before the shot**, not to edit images afterwards, so a shot can always be taken again:

- numbered circles and short captions on several controls, drawn as injected elements (like the current ring);
- the same numbers repeated in the topic's text, and the caption also written as real HTML (`figure`/`figcaption`), so it can be searched, translated and read by a screen reader;
- consistent shot settings: one viewport per kind (desktop, tablet, phone), 2x, a frozen clock, reduced motion, the production host names swapped in (`showPublicHosts`), and no development banners.

Screenshots are committed (as the extension help's are), cropped and optimized by the existing PNG step.

### 2.4 Documentation as tests

A lesson's screenshot script **follows the lesson** against the real app, step by step, from a fresh account (as an end-to-end test does). If the interface changes and a step can't be done, the script fails and says which lesson is stale, instead of the guide quietly describing a screen that is gone. This is the main reason for scripting the shots rather than photographing a hand-made state.

## 3. What the guide needs beyond the site's help pipeline

1. **A guided path**: an ordered sequence of lessons with Previous and Next, "where you are" in a chapter, and a "what you'll do / what you'll have at the end" box. (The extension help is a flat list.)
2. **Topic kinds**: *lesson* (do this now), *explainer* (understand this), *reference* (every control of a tool) and *how do I…*, shown by a small label and searched together.
3. **Embed layout** for the dock and window.
4. **`app:` links**: `<a href="app:/compilations">`, resolved to the app's own addresses. "Try it" links may open a form directly (an optional app change: a query that opens the *New compilation* dialog).
5. **Search that suits beginners**: a synonym list (print, booklet, binding, glue, staple, coil, fold…) in the index keywords, so someone who types "staple" finds *saddle stitch*.
6. **Callout shots** (§2.3) and a figure helper.
7. **Drawings**: diagrams as SVG made for the guide (§5, Chapter D), drawn in the app's palette, shown inline so they stay sharp, with a text description.
8. **Interface text in New Zealand English**, quoting the app's labels exactly (the guide is checked against `messages/en-NZ.json`, so a label the app renamed is found). Guide prose lives in files that name their language (`en-NZ`), so another language could be added beside them later; nothing else is prepared for it now.
9. **One living guide**: no versioned folders. Each topic carries the date it was last checked against the app, and the changelog notes guide changes worth knowing.

## 4. The docs generator stack and seeder

A stack of its own for making the guide's screenshots, like `./e2e`: a separate Compose project (`scripturetips-docs`) on the production images, its own database, and nothing published on the host. Run from the host as `./guide shots [args]` (`./docs` is taken: `docs/` is a folder).

**Built (2026-12-13):** `./guide up | shots | seed | down | logs`, a thin wrapper over `./e2e` (`E2E_SUFFIX=docs`: project `scripturetips-docs`, the same images, its own database and volumes). Its reference data is copied from the e2e stack's when that has it (no 19-minute load). The scripts are `apps/web/guide-shots/*.shots.ts` (Playwright config `apps/web/playwright.docs.config.ts`: desktop, 2x, reduced motion, light, Pacific/Auckland); `shot()` in `guide-shots/support.ts` draws numbered circles on the controls and crops to the lesson's content; pictures go to `apps/web/guide/en-NZ/images`. First lesson: `sign-in`.

- **Seeding.** A `docs` scenario beside the existing personas (`apps/api/src/seed`): a fresh, deterministic account (name, email, collection names and dates fixed), loaded by `./guide seed`. Lessons start from an empty account where the lesson creates things, and from named **checkpoints** where it doesn't (for example "a compilation exists", "a release with its pages generated"), made by the same script's earlier lessons or by the seeder, so one lesson can be re-shot without re-running the rest.
- **Small content, by design.** The worked example prints **Proverbs and Ecclesiastes** as one booklet: a build in a short time, a PDF people can print at home, and a quick first reward. The whole-Bible build is explained, not run. This also keeps the docs stack light (it never runs the whole-Bible compiles).
- **Reference data.** The stack needs the public-domain translations and the library's pictures. Whether it shares the e2e stack's reference-data volume or loads a small subset of its own is open (§9).
- **Committed.** The scripts, the scenario and the generated images all go in the repository; the guide can be re-made at any time by running the stack again.

## 5. The full scope, and how it is categorized

### Part 1: Start here (no app yet)

| Topic | Kind |
|---|---|
| What you'll make, and who this guide is for | explainer |
| The journey in four steps (compile, edition and release, design, print and bind) | explainer |
| What you need: time, a printer, paper, binding tools, a rough cost; what you do not need | explainer |
| Words you'll meet (compilation, translation, edition, release, binding, bleed, trim…) | glossary |

### Part 2: Understand (gently, before touching the app)

| Topic | Kind |
|---|---|
| Where Bible texts come from: original languages, translations, and why they differ | explainer |
| What a compilation is, and why you might make your own | explainer |
| Canons and "Additional writings" (which books, and why they vary) | explainer |
| Licenses: what you may use, print and share | explainer |
| How a printed book is made: pages, sheets, folding, signatures, trim and bleed | explainer, with drawn diagrams |
| **Printing order and reading order** (the owner, 2026-12-12): why the pages on a sheet look out of order until it is folded (the last page beside the first, page 2 beside the one before last), and how the app shows both: the flip-through reads as the finished book does, the *Sheet* view shows each side as it prints. A detailed tutorial with a drawn walk-through (a sheet, folded once, folded again, stitched) and screenshots of the same page in both views | explainer, a lesson, drawn diagrams |
| Binding: saddle stitch, coil, perfect and case bound, and how to choose | explainer |
| Reading a Bible's layout: type, margins, columns, verse numbers | explainer |

### Part 3: Make your Bible (the guided path, one lesson per step)

| Chapter | Lessons |
|---|---|
| **A. Make a compilation** | Sign in; the canon you choose; start a compilation and pick a base translation; read, compare and edit modes; change one verse; layer a rule for a book, chapter or passage; your own rendering and its authorship; translator's notes; check the result; publishing it and the license check (optional, last) |
| **B. Make an edition and a release** | What an edition and a release are; start an edition from your compilation; the release editor's four tools at a glance; choose the books (Content); choose binding and paper size; generate the pages and what to expect; Make a copy |
| **C. Design and add pictures** | The font and page settings (and what each does to the book); margins drawn on an open book; the picture library and your own documents (uploading); picture pages in the workspace; the page designer: pictures, headings, captions, borders; align, grid and snap; spreads across a fold; templates; check with Trim off and Full sheet; the facing page; undo and redo; working on two devices |
| **D. Print and bind** | Making the PDFs; reading the print PDF and the reading PDF; printing at home or at a print shop; sheet paper and printer compensation; folding, cutting and collating; binding for each type, step by step; what can go wrong; looking after the book |

Chapter D is largely **outside the app**, so its images are **drawings made for the guide** (folding, collating, each binding, a trim and bleed diagram). If something is truly better as a photograph, I'll say so and you can have one generated; those are listed as they come up (§9).

### Part 4: Beyond printing (tasks and reference)

| Area | Topics |
|---|---|
| Reading and study | The reader and its books and chapters; the study window and marked words; search; the selection tooltip; links between passages; annotations and collections (adding, editing, copying, moving onto other wordings) |
| Documents | Collections of PDFs and pictures; uploads; thumbnails; the default library (and credits) |
| Compilations in depth | Layered rules; single verses; corrections and adaptations; versions; the read-only public page `/p/{handle}/{slug}` |
| The release editor, tool by tool | Design (Font, Page, Paper); Content (Books, Annotations, Translator's notes, Notes on this page); Arrange (the workspace, flipping through, picture leaves between books); Compile (Download, Publish); settings summaries |
| Account | Signing in (the emailed code), the canon, email options, deleting the account |
| Troubleshooting and FAQ | "My pages moved", "the preview is out of date", "the PDF is huge", "the printer cuts off my edge"… |
| Keyboard shortcuts | Undo and redo, the designer's keys |
| About | Credits, licenses, the no-money pledge, contact |

The browser extension and the website plugin already have their own help on `scripture.tips`; the guide links to it and does not repeat it.

## 6. How a lesson reads

Every lesson in the guided path has the same shape, so a beginner learns the rhythm:

1. **What you'll do** in one sentence, and how long it takes.
2. **Why** it matters, in a short paragraph in plain words, with no unexplained term (a first use links to the glossary).
3. **Steps**, numbered, each with its screenshot (circles numbered to match the step, caption underneath) and the interface's real labels in bold.
4. **Try it** link into the app (`app:` link) where the step can be done there.
5. **You should see**: what the screen looks like when it worked, and what to do if it didn't.
6. **What just happened**: the idea behind it, one level deeper, and a link to the explainer or reference.
7. **Next**: the following lesson.

## 7. Delivery order

1. **Foundations**: move the help pipeline into `packages/help` (site unchanged for its readers); the `/guide` routes with a guided path and search; the dock with three stub topics; `app:` links; callout shots; the `./docs` stack and the `docs` scenario with one scripted lesson end to end.
2. **Chapter A and Part 1 and 2's essentials**, so a reader can start and make a compilation.
3. **Chapters B and C**.
4. **Chapter D**, with its drawings.
5. **Part 4**, area by area, starting with what people ask most.
6. **Polish**: contextual "Help for this screen" in the app, the synonym list tuned from real searches, tablet and phone passes.

Each step ships on its own; nothing waits for the whole guide. A link to the guide is added to the app's account menu and footer when its first chapter is real.

## 8. Testing and upkeep

- The site's tests already check broken links, missing images, missing alt text, headings and caching: they are extended to the guide, and to the stability of topic ids (never renamed or reused; `app:` links and in-app help name them).
- The lesson scripts are the documentation tests (§2.4); `./docs shots` runs them. They are not part of `pnpm verify` (they need the docs stack); a changed screen shows up when they are next run.
- A rule is added to AGENTS.md as for the extension: **a feature that changes what a lesson says is not done until the lesson and its screenshots are updated** (testing.md §7).
- The guide pages need no sign-in, and set no cookies of their own and make no third-party requests; no analytics, no ads, nothing monetized (vision §1.1). The guide names kinds of things (a print shop, a binding method, a type of glue) and never a vendor with a link that could look like sponsorship.

## 9. Decisions

Decided by the owner (2026-12-12):

- The guide is **part of the web app**, at `/guide`, with a *Guide* entry in the account menu and footer.
- **New Zealand English only**; other languages are possible later and not planned now.
- **One living guide**, not versioned.
- The help pipeline moves into a shared workspace package, `packages/help`, used by `apps/site` and `apps/web`, as the first step.
- The extension's and plugin's help stays on `scripture.tips`; the guide and the web app's own pages (about, terms, privacy) link to it, and it to them.
- Accounts are open in production (a deployment setting), so the guide's links into the app are for everyone.
- The diagrams are **drawn for the guide**; a photograph is asked for only where a drawing can't do the job, and the owner has one generated (paid, so with no license restrictions).
- The first project is **Proverbs and Ecclesiastes** as one booklet.

Still to do when the work starts:

1. Check whether sign-in returns a signed-out reader to the page they asked for (a link into the app); a small change if not.
2. Confirm the booklet's real page count when the docs stack first builds the two books (a saddle-stitched book has a limit on its sheets per booklet), and show the page size and paper that fit.
