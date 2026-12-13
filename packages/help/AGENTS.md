# @scripturetips/help

The help pipeline shared by `apps/site` (the `scripture.tips` help) and the web app's guide (`apps/web`, planned: docs/user-guide-plan.md). Moved out of `apps/site/src` so both read topics the same way. Plain TypeScript, no dependencies; Node only for `loadTopicFolder`.

- `topics.ts`: `loadTopicFolder(dir, where)` reads and checks a topics folder (`topics.json` with groups of topics: id, title, summary, keywords; one `{id}.html` fragment each; `images/*.png`). A topic file not listed, or listed and missing, is an error. Also `ID`, `isRecord`, `text` for the callers' own manifests.
- `fragment.ts`: `renderFragment`: `{{setting}}` and `{{#if}}`, `topic:` links, `images/` screenshots (alt text required), heading ids.
- `search.ts`: the search, pure, run in the reader's browser over an index the build writes. Import it from `@scripturetips/help/search` in browser code: the package's main entry reads files with Node.
- `html.ts`: `escapeHtml`, `textOf`, `slug`, `attribute`.

What differs per host (products and versions for the site, the guided path for the guide) stays in the host.
