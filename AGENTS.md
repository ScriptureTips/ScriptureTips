# ScriptureTips: agent instructions

ScriptureTips is a personal scripture study tool. Users curate **compilations** (their preferred translation, combining verses from several translations and their own wording), study the original languages, link passages, and print or share their work. The social features are an extension that comes later.

**ScriptureTips must never be monetized in any form** (no sales, subscriptions, advertising, sponsorship or donations). Monetizing would forfeit the right to use the NET and other free, non-commercial texts. See [docs/vision.md](docs/vision.md) §1.1. Never propose or build anything that brings money into the platform.

The project is being rebuilt from scratch as this monorepo. The legacy repos alongside it (`../ScriptureTips-*`, `../tex-bible`) are for reference only. See [docs/vision.md](docs/vision.md) §9.

## Status

The monorepo is scaffolded. Built so far: the toolbox, `pnpm verify`, the web app in [`apps/web`](apps/web/AGENTS.md) (landing page, reader view with canon labels, book list and chapter links, credits, sign-in and account page with the canon choice, the compilation editor with its read, compare and edit modes, and Bible printing: the user's editions, listed as their releases, each edition made with its first release, a copy of its compilation, and other releases copies of one (*Make a copy*), each with a build editor whose *Content* tool chooses the books, annotations and translator's notes it prints, and whose settings, previews and one full PDF build (generated again after a change, its picture pages carried to their verses) lead to publishing the release, locked from then on), the PDF worker in [`apps/pdf-worker`](apps/pdf-worker/AGENTS.md) (Typst in its own container: previews and quick previews from two queues beside the app, and, as a remote worker on any machine, full builds taken from the app over HTTPS with a token the app registers), the API in [`apps/api`](apps/api/AGENTS.md) (translations, passages, accounts with sign-in by one-time email code, and compilations: layered rules by section, book, chapter or passage, single verses, corrections and adaptations, own renderings with authorship evidence, translator's notes, and publishing them as numbered versions read at `/p/{handle}/{slug}`, after an automated license check and consent, with the attributions licenses require; and editions and releases, each with its settings and one build, with previews queued for the worker and full PDF builds prepared, a Bible book at a time, by the `api-jobs` service (`apps/api/src/prepare`) for the remote workers, whose PDFs, page images, `book.json` and Typst sources are kept in the file store), the core packages [`packages/passage`](packages/passage/AGENTS.md), [`packages/versification`](packages/versification/AGENTS.md) (mapping tables generated from TVTMS) and [`packages/reference`](packages/reference/AGENTS.md) (the reference parser), [`packages/canon`](packages/canon/AGENTS.md) (canon profiles: Protestant, Catholic, Orthodox), [`packages/countries`](packages/countries/AGENTS.md) (the list of 250 country codes, from Unicode CLDR, with their names), [`packages/licenses`](packages/licenses/AGENTS.md) (translation license rules as data), [`packages/book`](packages/book/AGENTS.md) (the neutral book description and its Typst templates, and the plan for arranging the print after the build: booklets, picture leaves, page numbers stamped last, book-designer.md §6.6, partly built), [`packages/help`](packages/help/AGENTS.md) (the help pipeline shared by the `scripture.tips` site and the web app's planned guide: topic folders, fragments, search), [`packages/dialogs`](packages/dialogs/AGENTS.md) (shared alert and confirm dialogs, no dependencies; the extension's settings use them), [`packages/designer`](packages/designer/AGENTS.md) (the designer widget's core, docs/designer.md: the layered design format and its checker with each host's limits, the geometry, an engine with undo and redo, and a registry, with no DOM and no imports; and its Lit elements (`<st-designer-canvas>`, `<st-designer-toolbox>`, `<st-designer-view>`, `<st-designer>`) and embed, with Bible printing's picture pages as their first host), [`packages/storage`](packages/storage/AGENTS.md) (the S3-compatible file store, Garage in development), [`packages/db`](packages/db/AGENTS.md) (PostgreSQL schema for scripture text, accounts and compilations, migrations, test databases), the translation import and loader in [`tools/scripture-import`](tools/scripture-import/AGENTS.md), the core search widget in [`packages/search`](packages/search/AGENTS.md) (an engine and Lit web components, with the search API in `apps/api`), the original-language data import in [`tools/original-import`](tools/original-import/AGENTS.md) (the Hebrew and Greek words with Strong's numbers and morphology, four lexicons, proper names, and how each translation's Strong's tags align with them), and the source-text converters in [`tools/source-conversion`](tools/source-conversion/AGENTS.md) (JPS 1917, the LEB, and the TVTMS versification import), and scripture links (the study tooltip's *Link*: private passage-to-passage links, created and listed through `/api/links`, from either end) and annotations (the study tooltip's *Annotate*: the user's own text on selected words, `/api/annotations`), with collections and the annotations page (`/annotations`: collections that open to their items, adding, editing, copying or linking into another collection, moving or copying onto words chosen in another wording, `/api/collections`) in the API and web app, picture pages (a release's picture-page designs, kept in its arrangement, docs/designer.md §9), documents (the account menu's *Documents*, `/documents`: document collections of uploaded PDF, PNG and JPEG files, the book designer's assets, streamed to the file store, with thumbnails and page counts from the PDF worker's `pdf-document` queue, copied, linked and moved as annotations are; `/api/documents`, `/api/document-collections`; placed in editions on picture pages) and ScriptureTips' library of default pictures (documents with no owner, read by everyone: watercolor illustrations and maps, loaded from `../source-texts` by `./dev library`, domain-model §8.1), the website plugin (`packages/scripture-links`, the shared core; and, since widget 1.1, a search: `ScriptureTips.search`, `<div class="st-search">`, from `packages/search/src/embed.ts`, loaded as a separate `scripturetips-search.js`: finding references in a CSS selector, linking them, the passage tooltip; `apps/widget`, its one-script build with `ScriptureTips.run(selector, options)`; the public `/api/widget` it reads), the browser extension in [`apps/extension`](apps/extension/AGENTS.md) (the rewrite of v1.0.3: page scanning with passage tooltips, the link generator, outside reading sites, turning it off per site, settings carried over from v1.0.3; Chrome and Firefox builds), the deployments for the extension release (the API's `data` role for `scripture.tips` and `ACCOUNTS=closed` for a reader-only `scripturetips.com`, with about, contact, privacy and terms pages; production images in `infra/docker/api` and `infra/docker/web`, Compose files in [`infra/deploy`](infra/deploy/README.md)), the `scripture.tips` site in [`apps/site`](apps/site/AGENTS.md) (home, help for the extension and the website plugin with screenshots, searchable and versioned, downloads, credits, privacy, terms, contact, and the plugin's script; static, read-only, served by Caddy beside the data API), and the PDF engine trial in [`tools/pdf-trial`](tools/pdf-trial/AGENTS.md) (Typst vs LuaLaTeX; results in [docs/pdf-engine-trial.md](docs/pdf-engine-trial.md)). The rest of the stack below is decided but not yet built. Update this file as parts become real.

**Production:** from v1.0.0 (2026-11-15) the websites (`scripturetips.com`, `scripture.tips`) are live and the browser extension depends on them. Treat the API, its data and the sites as running in production: migrations must keep existing data, and changes to the data server's routes (`/widget/`, `/api/widget`) must stay compatible with the released extension and the website plugin.

## Development environment

**Nothing is installed on the host except Docker.** Node, pnpm and every tool run in the toolbox container (`infra/docker/toolbox/`). Never install development software on the host (no `nvm install`, global npm packages or apt packages). If a tool is missing, add it to the toolbox image.

Run every project command through the wrapper, from the repo root:

```bash
./toolbox pnpm install
./toolbox pnpm verify
./toolbox pnpm --filter @scripturetips/passage test
```

The repo is mounted at `/workspace` and commands run as your own user ID, so files stay owned by you. pnpm only installs package versions that have been out for a while (its minimum release age policy). Don't add exceptions to get around it; use an older version instead.

## Docs map

| Doc | Read it when working on |
|---|---|
| [docs/vision.md](docs/vision.md) | Features, principles, tech stack (§7), conventions (§8), delivery order (§10) |
| [docs/domain-model.md](docs/domain-model.md) | Entities, visibility, publishing, versification, data rules |
| [apps/site/AGENTS.md](apps/site/AGENTS.md) | The `scripture.tips` site: help for the extension and plugin, its versioned addresses, caching |
| [docs/testing.md](docs/testing.md) | Test layers, commands, definition of done |
| [.claude/skills/modals](.claude/skills/modals/SKILL.md) | Any modal, dialog, confirm or prompt, and its buttons' styles and layout |
| [.claude/skills/forms](.claude/skills/forms/SKILL.md) | Any form or field in the web app, on a page or in a modal |
| [docs/book-designer.md](docs/book-designer.md) | Editions and print/PDF output. **Before changing editions, releases or PDF builds, read §8**, which has the owner's explanation of how they fit together, its revisions (one build per release, 2026-12-10) and the build editor (not all of it built) |
| [docs/designer.md](docs/designer.md) | The designer widget (core built, elements planned): layered page designs, engine, elements, host callbacks |
| [docs/study-mode.md](docs/study-mode.md) | Study mode: the study window, marked words, search, selection tooltip, links |
| [docs/branding.md](docs/branding.md) | Logo, palette, artwork and its rights, type |
| [docs/licenses.md](docs/licenses.md), [docs/sources.md](docs/sources.md) | Translation and data licensing, ingestion |
| [docs/license-evidence/](docs/license-evidence/) | Captured license terms and file hashes per source |

## Stack (decided)

All TypeScript (6.x: dependency-cruiser and other tools don't support TypeScript 7 yet), Node 24 LTS. pnpm workspaces + Turborepo. NestJS (Fastify) API, Next.js web, PostgreSQL + Drizzle, Valkey + BullMQ, Better Auth, next-intl, Vitest + Playwright, Biome. Docker Compose for development and hosting. Full table: vision.md §7.

## Commands (see testing.md §2)

Run each through `./toolbox`.

- `pnpm verify`: Biome lint and format check, dependency boundaries, spelling, then type-check and tests for the packages affected by the change. **Built.**
- `pnpm verify:full`: the same for every package. **Built.** End-to-end, accessibility, PDF and extension tests are added as those parts are built.
- `pnpm format`: apply Biome formatting, import sorting and safe fixes.
- `./dev up [--lan]` / `./dev down` / `./dev logs` / `./dev migrate` / `./dev site` (rebuilds the `scripture.tips` pages; `up` builds them too) / `./dev launch [--app=web|data|mail] [--print]` and `./dev config.launchers` (open either site or Mailpit in the browser, and list them as JSON for LanProjectsControlPanel's launch buttons): start, stop and follow the local stack, and apply pending database migrations to it (the stack is served through Caddy as https://dev.scripturetips.com and https://dev.scripture.tips, the data server; `--lan` serves them to the local network; `--bind=IP` serves them on that one address and `--local-bind=IP` moves the database and API ports to another loopback address, so other projects can use the same ports beside it, as LanProjectsControlPanel runs it; a `--bind` to a loopback address moves them too; `--host=NAME` serves the web app as NAME and the data server as data.NAME over plain HTTP, for a proxy in front that serves HTTPS), run on the host (Docker isn't available inside the toolbox). **Agents always start or restart it with `./dev up --lan`**: the project owner tests on a tablet as well. **Built** with PostgreSQL, Valkey, Mailpit (catches outgoing email: http://127.0.0.1:8025, and on the local network with `--lan`), Garage (the file store), the API, the PDF worker and the web app; the other services are added as they're built. `./dev seed EMAIL…` and `./dev unseed EMAIL… [--confirm]` make test accounts with data (with an edition and a release with picture pages), and tear them down (`apps/api/src/seed`, testing.md §2). **Built.** `./dev library` loads the default pictures into the running stack (`apps/api/src/library`). **Built.** **Run the full Playwright suite with `./e2e run`** (on the host, like `./dev`): a stack of its own beside the development one (`compose.e2e.yaml`: the production images, its own database and services, fresh each run, nothing published on the host), the tests in parallel, 7 to 10 minutes. `./e2e test [playwright args]` reruns tests on it as it is, `./e2e down` stops it, and `./e2e seed` loads its reference data from `../source-texts` (the first run does it, about 19 minutes; again after the source texts change). A test or two can still run against the development stack while working on them (`./toolbox sh -c 'cd apps/web && npx playwright test e2e/…'`, one worker there). See testing.md §11.

**A second checkout** (`../ScriptureTips2`, the owner's, on another branch) runs a stack of its own: its git-ignored `.env` sets `COMPOSE_PROJECT_NAME=scripturetips2`, which names its containers, network, volumes and images (`scripturetips2-*`) and its e2e stack (`scripturetips2-e2e`). LanProjectsControlPanel serves it as `st2` (`./dev up --bind=127.0.0.5 --host=st2.localhost`): https://st2.localhost and https://data.st2.localhost, on this machine only. Its data started as a copy of this checkout's on 2026-12-06. Never run `./dev` or `./e2e` commands in the other checkout's folder.

**CI and releases:** Woodpecker (`.woodpecker/`, self-hosted) runs `pnpm verify:full` through `scripts/ci/check.sh` for pushes and pull requests to `main`; tagging `v*` builds and pushes the API, web and site images to the container registry (`infra/deploy/README.md`, Releases). Never push or deploy `latest`.

**Claude Code hooks** (`.claude/settings.json`, scripts in `scripts/claude-hooks/`): every edited file is formatted with Biome, and `pnpm verify` runs before the agent finishes a turn that changed code. A failure is sent back to the agent to fix.

Markdown isn't formatted by Biome yet (it's excluded in `biome.json`), and cspell doesn't check `docs/` yet.

## Search and ScriptureTips data in the widget

**Anything new that searches, or shows, ScriptureTips data (search, passages, tooltips, results, reading) is built in the shared packages (`packages/search`, `packages/scripture-links`) so the widget and the browser extension inherit it, and the app's templates use it** where practical. A feature that exists only in one app's own components is the exception, and the reason goes in that app's AGENTS.md. Third-party sites reach the data through the public `/api/widget` routes only (open to any origin, no cookies, only translations that may be shown there), never `/api/search`. Later those routes take a developer token (vision §7.2).

## Help for the extension and plugins

**Every new or changed feature of the browser extension, the website plugin or `packages/scripture-links` must be documented in the `scripture.tips` help, with screenshots, in the same change** ([apps/site/AGENTS.md](apps/site/AGENTS.md): the topic, the screenshot script, the version folder). It is part of the definition of done below.

## Language

<!-- cspell:ignore colour organise -->

- **UI strings:** New Zealand English ("colour", "organise"). The default locale is `en-NZ`.
- **The `scripture.tips` site (`apps/site`):** US English (`en-US`), the owner's exception for that site.
- **Code, CSS, comments, docs and commit messages:** US English (`color`, `organize`).
- **"Additional writings"** is the only name for the third section of books, those outside the user's canon (vision.md §3.4), beside the Old and New Testaments: in the interface, docs, comments and wireframes. Never call it "Other scriptures", "Other writings" or "Other"; by the owner's decision the website plugin's book picker keeps *Other* as it is. Mentioning the **Apocrypha** to show what the section holds is good guidance: keep it (domain-model.md, *CanonBook*). (vision.md's "Other scriptures" decision is about something else: other traditions' scriptures.)

## Destructive actions

**Every destructive action asks first.** Deleting, removing, discarding or overwriting anything the user made (a card, a leaf, a collection, a file, a setting that can't be got back) goes through `confirmDialog({ …, danger: true })` (modals skill), with the consequence in the message. Never build one that acts on a single click, even when it looks small or can be re-added. Changes that force the user's work to be redone (a rebuild) ask too. **The one exception** (the owner's decision, 2026-12-06): deleting a layer in the designer widget (docs/designer.md §7) acts at once, since its Undo puts it back.

## Git

- The project owner runs the git workflow. Agents stage, unstage or commit only when the owner says to, and never push (that needs credentials: give the command instead).
- When a task is done, suggest a commit message with a conventional prefix (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:` …).
- Never carry anything over from the legacy repos' secrets (JWT keys, `.env` files). Treat those keys as compromised.

## Dependencies

Ask before adding any package that isn't already approved. Approved so far: Vitest, Playwright, Biome, the stack listed in vision.md §7, and for accounts: ALTCHA (`altcha`, `altcha-lib`), nodemailer, ioredis and Mailpit; for PDF builds: BullMQ, Garage (the S3-compatible store) and `@aws-sdk/client-s3`. Testing extras waiting for approval are listed in testing.md §9.

## Licensing and sources

- Translation license terms are a first-class domain module (domain-model.md §7). Never hard-code assumptions about a text's permissions.
- **Evidence policy:** whenever a text or data set is obtained, record its terms in `docs/license-evidence/{name}/` with a `SOURCE.md`. Capture the rendered license and download pages as PDF (screen mode), the raw HTML and HTTP headers, any license files in the download, and the file URL, size, date and SHA-256. Never overwrite a capture. Always look at the captured pages.
- The source files live outside git in `../source-texts/`. Their hashes are in `docs/license-evidence/source-files.json` and `SHA256SUMS`. Verify with `sha256sum -c`.
- **Unresolved items go in one place:** [sources.md](docs/sources.md) §8 ("Still open"). That covers open questions, decisions, and captures or downloads that couldn't be completed (blocked sites, dead links). Other docs record only facts and point to the §8 item; don't scatter "try again later" notes through them.
- **When a site blocks automated access, stop and tell the project owner** before working around it. They can open it in their Chrome for the browser tools to read.
- Use only public-domain or openly licensed original-language data. Exclusions are listed in sources.md §4 and §6.

## Definition of done (testing.md §7)

1. Tests added or updated for the behavior, named after the spec section where there is one.
2. `pnpm verify` passes.
3. For UI changes: Playwright screenshots of the changed screens, checked.
3a. For extension and plugin features: the help topic and its screenshots on the `scripture.tips` site (apps/site/AGENTS.md).
3b. A line under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md) for any change people would notice (features, fixes, security), in US English. When a version is tagged, the owner moves `[Unreleased]` under a new `[x.y.z] - date` heading (the tag, without the `v`).
4. A short report covering what changed, what was tested, anything skipped or weakened and why, and any open questions.
