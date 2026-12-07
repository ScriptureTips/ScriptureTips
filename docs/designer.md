# The designer widget (plan)

**Status: planned (project owner's request, 2026-12-06). Phase 1 (the core, §10) built 2026-12-06: `packages/designer`.** Open decisions are in [sources.md](sources.md) §8, item 47.

**Decided (project owner, 2026-12-06):**
- **Our own implementation,** not an existing editor (Polotno, tldraw and Penpot were looked at, and the Fabric.js, Konva and Moveable libraries; a library such as Moveable may still be weighed later for rotation and snapping, as a new dependency).
- **One instance per page,** and **one instance for a spread:** a design that spans two facing pages (a map across both) is one design on one canvas, not two (§5.1).
- **Page designs belong to the release, in versions;** a checkpoint's arrangement places one version, so a page looks exactly as it was left in each checkpoint (§9).
- **The rename happens before 1.8.0 ships** (v1.7.2 is deployed). The development database is simply brought to the new format, with no compatibility code kept for the old names (§9).
- **1.8.0 contains the widget,** with **undo and redo**.
- **Rotation** is the one new layer property for now (§3).
- **Names:** `@scripturetips/designer`, elements `st-designer-*`.
- **Spreads** are only across an even page and the odd page after it (the open pages of a book); one whose pages stop facing is split and the user told; at the fold, the bleed is the allowance for the binding (§5.1).

The page builder built for 1.8.0 (book-designer.md §3.3) is to become a **reusable widget**, built the way the search widget is (`packages/search`): a framework-free engine, web components that draw it, and an embed that places them in containers the host page chooses. It is a lean, layer-based editor (the idea of Photoshop or GIMP, much smaller): it describes a **design**, a list of **layers**, each a typed object with its position, zoom, crop and color, and draws it on the page for the user to change.

The widget only **edits and draws** a design. It never saves one and knows nothing of PDFs, editions, documents or licenses. The host page gives it the design and its pictures, listens for changes, and saves them where it keeps them. For Bible printing, the PDF worker compiles the saved design and its pictures into a printed page when the print is arranged (book-designer.md §6.6), as it does now.

The host: the build editor's picture pages, with the toolbox in the left column, as now. The aim is flexibility: the widget makes no assumption about where its parts sit, so another page could host it later (a profile page designed by its user, with the toolbox floating over it, was the owner's example of what that should allow, not a planned feature).

## 1. What existed before the widget (1.8.0, unreleased)

- **The format:** `ElementsDesign` in `packages/book/src/page.ts`: `{ elements: (ImageElement | TextElement)[] }`, back to front. Boxes are fractions of the trimmed page; an image has `document`, `documentPage`, `fit`, `zoom` and `focus`; text has `text`, `size` (pt), `align`, `bold`, `italic` and `color`. `checkElementsDesign` validates it (the API's arrangement and saved-page routes use it), and `drawnPicture` is the picture's geometry, which stamp.typ repeats in Typst. The same file holds the base templates, `scaleText` and `pictureDpi`.
- **The editor:** React in `apps/web/src/editions/`: `PageEditor` (state: the stored design, a draft while dragging or typing, the selection; it commits on release, on selection change and on *Back*), `PageCanvas` (the page with drag and corner-resize, arrow keys and Delete), `PageControls` (adding, the layer list, each element's fields, the low-dpi warning), `PageElements` (drawing, also used by the flip view, and the map credit), `pageDesign.ts` (box geometry and helpers), `SavedPages`, `DocumentPicker` and `useDocuments`. The controls are put into the toolbox's *Image* panel through a React portal.
- **Storage:** a picture page's design is kept in its insert in the **checkpoint's arrangement** (`release_checkpoint.arrangement`), keyed by the insert's page. Saved pages are rows of `saved_page`. Both hold `ElementsDesign`.
- **Released already (v1.7.2):** only the single-document `PageDesign` (book-designer.md §6.6). `ElementsDesign` and `saved_page` are on no tag, so **their format can change freely until 1.8.0 ships**. After that it needs a migration of stored data.

## 2. Package

A new workspace package, **`packages/designer`** (`@scripturetips/designer`), shaped like `packages/search`:

| Entry | What it holds | Who imports it |
|---|---|---|
| `.` (core) | The design format and its types, the checker, the geometry (`drawnPicture`, box moves and resizes), the engine, the registry. **No DOM and no imports**, so it runs anywhere. | The API (to validate), `packages/book` and the PDF worker (to print), the web app, the elements |
| `./elements` | The Lit web components. Needs a browser. | Client code, loaded on demand as the search elements are (`import("@scripturetips/search/elements")` in `HomeSearch`) |
| `./embed` | `mountDesigner(options)`: puts the elements into the containers given, wires the host's callbacks, and returns a handle. | Any page of ours |

- **Lit** for the elements, as in search (already pinned there, so no new package). The core has no dependency, so a test or the PDF worker uses it alone, and the public API doesn't depend on Lit.
- **Not bundled into `apps/widget`** (the website plugin for other sites) for now: it's for our own pages. Bundling it for other sites later would bring the scripture.tips help requirement (AGENTS.md, *Help for the extension and plugins*).
- Dependency rules: `packages/book` may import the designer's core; the designer imports nothing of ours.

What moves where from `page.ts`:

- **To the designer's core:** the types, limits, checker, `drawnPicture`, and `pageDesign.ts`'s box geometry (`tidyBox`, `moveBox`, `resizeBox`, `reordered`, new IDs).
- **Stays in `packages/book`** (Bible printing's own): the base templates, `scaleText` for another trim size, `pictureDpi` and the 300 dpi rule, and the conversion of a single-document `PageDesign` into layers (`asElements`).

## 3. The design format

The 1.8.0 format renamed to say what it is, and with room to grow:

```ts
interface Design {
  readonly version: 1;
  readonly layers: readonly Layer[]; // back to front
}

interface LayerBase {
  readonly id: string; // unique in the design
  readonly type: string;
  readonly box: Box; // fractions of the canvas: x, w of its width; y, h of its height
}

interface ImageLayer extends LayerBase {
  readonly type: "image";
  readonly asset: string | null; // the host's reference; null for an empty frame
  readonly assetPage: number; // a PDF's page, from 1
  readonly fit: "fill" | "fit";
  readonly zoom: number;
  readonly focus: { readonly x: number; readonly y: number }; // the crop
}

interface TextLayer extends LayerBase {
  readonly type: "text";
  readonly text: string;
  readonly size: number; // pt on a canvas measured in mm (§5)
  readonly align: "left" | "center" | "right" | "justify";
  readonly bold: boolean;
  readonly italic: boolean;
  readonly color: string; // "#rrggbb"
}
```

- **Renames from 1.8.0:** `elements` → `layers`, `kind` → `type`, `document` → `asset`, `documentPage` → `assetPage`. `asset` is opaque to the widget: here it's a document's ID, elsewhere it could be anything the host resolves.
- **`version`:** a design from a later version is refused by an older checker, never half-read.
- **Rotation (for 1.8.0):** `rotation` on every layer, in degrees clockwise about the box's center, from 0 up to 360 (to a hundredth), 0 dropped by the checker. The box is the layer's unrotated frame; a picture is cropped to its frame before the frame is turned. Typst's `rotate` draws it in print (`stamp.typ`, built: a picture's frame is cropped, then turned, and a turned frame isn't carried out to the bleed).
- **Later properties** (border, opacity, a background color, a shape layer): not now. Each is optional, absent meaning off, so earlier designs stay valid, and **none is enabled for a host until that host can print it** (§6).
- **The checker** takes the host's limits (the most layers, the longest text, which layer types and properties are allowed, an asset-reference pattern), so the API checks exactly what that host's widget allows. Bible printing's limits (`PAGE_LIMITS`, packages/book) are today's: 30 layers, 2,000 characters, document IDs, and rotation (stamp.typ draws it: built).

## 4. The engine and its API

Like `SearchEngine`: a named **instance** in a registry on `globalThis` (`getDesigner(name)`, and `ScriptureTipsDesigner` on the page), so elements with the same `instance` attribute draw one design wherever they sit, even from separate bundles. That's what lets the canvas be in the main column and the toolbox in the left column (or under the page below 72rem), with no React portal.

**State:** the design as committed, a draft while a change is under way (a drag, typing, a slider), the selected layer, the canvas (§5), the host's limits and features, and errors to show.

**Commands:**

| Command | Does |
|---|---|
| `setDesign(design)` | The host loads a design (opening a page). **Emits no `commit`** and starts the undo history afresh. |
| `revert(design)` | The host puts back what it last saved, after a save was refused: no commit; the history is kept, less the steps leading back to it, so undo goes on from there. |
| `apply(design)` | The host replaces the design as the user's own change (a base template, or a page design copied in): a commit, and it can be undone. |
| `undo()`, `redo()` | Steps through the committed history (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y while the canvas or toolbox has the focus, and toolbox buttons). Each is a commit. |
| `add(type, init?)` | A new layer at the front, selected. |
| `update(id, patch, { draft? })` | Changes a layer; with `draft` it's only previewed. |
| `remove(id)` | Asks first through the `confirmRemove` option (the elements pass `confirmDialog`, `danger: true`, per the project's rule; the core imports nothing), then removes the layer. |
| `reorder(id, to)`, `select(id \| null)` | Moves a layer to place `to` (0 the back); selects one (committing a draft first). |
| `flush()` | Commits any draft. Called on selection change, by the host before it navigates away (closing the page), and on `destroy`. |
| `cancelDraft()` | Drops a draft (a drag given up with Escape). |
| `pickAsset(id)` | Asks the host's `pickAsset` (§7) and puts what it returns in the frame. |
| `showError(text)` | A message the host wants shown in the toolbox. |
| `destroy()` | Flushes, ends the instance and forgets it. |

**Events** (each `on…` returns its unsubscribe; `on(name, fn)` and `subscribe(fn)` as in search; a subscriber that throws doesn't stop the others):

| Event | When | Payload |
|---|---|---|
| `change` | Every change, drafts included: for live previews elsewhere | the design shown |
| `commit` | A finished change: **the one the host saves** | the design, checked |
| `select` | The selection changes | the layer, or null |
| `error` | Something failed (an asset didn't load, a design was refused by the checker) | what and why |

The elements pass them on as DOM events (`st-designer-change`, `st-designer-commit`, `st-designer-select`, `st-designer-error`; bubbling, composed), so plain markup can listen without the API.

**The save contract:** the widget commits; the host saves, debouncing as it likes. If the host's save is refused, it calls `setDesign(lastSaved)` and `showError(reason)`. A commit identical to the last one isn't emitted.

**Undo and redo:** the engine keeps the committed designs of this session (at most 100), the selection with each. A draft is never a step: a drag is one step, as is typing into a field until it's left. Undo after a refused save goes back from the reverted design. The history ends with the instance; it isn't saved.

## 5. The canvas and units

The host gives the canvas: its **shape** (`width`, `height`) and **unit**.

- **`mm` (print):** text sizes are points, measured against the canvas's width in mm, so a page drawn at any screen size shows text at the size it prints. Arrow keys move 1 mm (10 with Shift), as now. The host gives the user's display unit (mm or inches, the account's preference) for the fields.
- **`px` (screen pages, such as a profile):** the same, in CSS pixels at the canvas's nominal width. The page is drawn scaled to fit its container, and text scales with it.
- **Guides** (§7) are drawn over the canvas and never saved: Bible printing's margins, bleed and inside edge.

### 5.1 Spreads

A spread is **one design on one canvas** covering two facing pages, the open pages of the book: **an even page (left-hand) and the odd page after it**, never the other way. The widget needs nothing special for it: the host gives a canvas of the spread's shape, with guides at the fold zone and each page's margins, and layers may cross the fold.

**The fold (the owner's rule):** the bleed is the allowance for the binding. The left-hand page prints the design out to its inner bleed edge, and the right-hand page's inner bleed edge begins with the next column of pixels. So the canvas is the two trimmed pages with both inner bleeds between them, `2 × width + 2 × bleed` wide (plus the outer bleeds as on any page), and the band of `2 × bleed` at the middle is the fold zone, drawn as a guide: what lies in it prints in the two pages' inner bleeds, and is what the binding takes. Nothing of the design is lost or repeated at the fold: the two halves are continuous across it.

What the host (Bible printing) does:

- **Placing it.** A spread design takes two picture pages that face: an even page and the odd page after it. Within an insert those are the back of one leaf and the front of the next, so the insert has at least two leaves; the arrangement refuses a spread on pages that don't face.
- **Storing it.** One page design (§9) marked as spanning two pages, its boxes fractions of the spread's canvas. The arrangement places it on the even page; the odd page is taken by it.
- **Printing it.** stamp.typ draws the design on both pages, each showing its part: the left-hand page from the outer bleed to its inner bleed edge, the right-hand page from its inner bleed edge to the outer bleed. The reading PDF (no bleed) shows each page's trimmed part, in order.
- **When the pages stop facing** (a rebuild moved the insert so the spread falls on an odd page and the even one after): it is **split**, each page printing its half where it now falls, and the user is told that this isn't what they designed and that they'll want to adjust it, as the planned page-placement messages do (book-designer.md §7).
- **The flip view** shows a spread whole across its two pages.

**As built (2026-12-06):** the editor offers *Spread across pages N and N+1* on a left-hand picture page whose insert's next page faces it, and *Make it one page again* on a spread, each asking first (the second, and the first when the next page has its own design, as destructive). Making a spread converts the page's design (`toSpread`: its boxes kept where they were on the left-hand page; `toPage` back: what lay only on the fold or the right-hand page is removed) into a new spread design, and the editor opens again on the spread's canvas, since its undo history was of the other. Choosing the page a spread takes opens the spread. The templates, made for one page, aren't offered on a spread. A library picture's credit is printed once, at the foot of the right-hand page. The arrangement's insert card warns when a spread's pages no longer face. In print, `stamp.typ` places the canvas across each page (`canvas-of`): the left-hand page from the sheet's edge, the right-hand page shifted by the page width and both inner bleeds; in the reading PDF, without bleed, each page shows its trimmed part. The flip view draws the spread whole behind each page, its part in view (`DesignView` with a `half`).

## 6. What the widget does and what the host does

Everything in today's editor, assigned:

| Concern | Widget | Host (Bible printing) |
|---|---|---|
| Drawing layers, selecting, drag, resize, arrow keys, Delete | ✓ | |
| The layer list, add buttons, each layer's fields | ✓ | |
| A picture's place, size, fit and document, from its button's menu | ✓ | gives the words, the picker |
| Words | `Strings` (en-NZ), each replaceable | passes next-intl's strings |
| Draft vs commit, flushing | ✓ | calls `flush()` before the page closes |
| Saving the design | | ✓ (the release's page design, §9) |
| Fetching a picture to show, its pixel size | | ✓ `resolveAsset` (thumbnails, a PDF page's image, which may be "waiting") |
| Choosing a picture | | ✓ `pickAsset` (today's `DocumentPicker`, documents and the library) |
| A layer's name in the list (the document's title) | | ✓ `describeAsset` |
| The 300 dpi warning | shows notes on a layer | ✓ `notes(layer)` computes it (`pictureDpi`) |
| The map credit drawn at the page's foot | draws overlays | ✓ `overlays(design)` (the credit, from the library document) |
| Margins, bleed, which side is inside | draws guides | ✓ `guides` from the format and page number |
| Opening a single-document `PageDesign` as layers | | ✓ (`asElements`, packages/book) |
| Base templates | | ✓ in the toolbox beside the widget's parts, under *Templates*, a square card for each with an icon drawn from it (`PageTemplates.tsx`); using one is `apply` |
| The flip view's page | `<st-designer-view>` (read-only) | ✓ places it |
| Printing | | ✓ stamp.typ reads the same format through the core |
| Which layer types and properties are on | obeys | ✓ `features`: only what stamp.typ prints |

## 7. Elements and the embed

**Elements** (each takes `instance`):

- `<st-designer-canvas>`: the page and its layers, the selection and its handles, guides and overlays. **Dragging a picture moves it within its frame; Shift and a drag move the frame on the page; Shift and the wheel zoom the picture**, 5% a click of the wheel (1% with Ctrl+Shift), and the wheel alone scrolls the page as ever (the owner's decisions, 2026-12-06). **A chosen picture has a button at its middle**, shown while the mouse is over the picture (and, so it works without a mouse, while the keyboard is on it and after a touch). Dragging the button moves the frame too, which is how a finger moves it. Pressing it opens a small menu under it (the owner's design, 2026-12-06): *Size and position* opens a bar of the four fields, in the host's unit, centered over the button; *Fit* opens a submenu, *Cover* (filling the frame, cropped: `fill`) or *Contain* (the whole picture inside: `fit`), which sets it at once; *Document* opens a bar centered over the button with the document's name, which for a PDF of several pages names its page and drops down a list of every page, and a pencil that opens the host's document picker. Each stays open until a press elsewhere or Escape. **Resizing keeps a picture's proportions** (the owner's design, 2026-12-07): its corners scale width and height alike, and Ctrl held while dragging stretches it; a text resizes freely, and Ctrl keeps its proportions. The *Size and position* bar has its position (*Left*, *Top*) above its size (*Width*, *Height*), and between width and height a chain button, linked while the proportions are kept (changing one changes the other alike) and broken while they aren't; it sets what a corner does too, and is remembered for the layer while the page is open, not saved in the design. **R turns the chosen layer** 5° clockwise, Shift+R anticlockwise, Ctrl+R 1° and Ctrl+Shift+R 1° back (the owner's decision, 2026-12-06). **A text is typed in place** (the owner's design, 2026-12-07): pressed twice (a double click or tap, on it or its pencil), or Enter on the chosen text, opens a box over it, in its place, turn and type, all of it chosen to type over; leaving it or Escape closes it, and what was typed is one undo step. **A chosen text has a pencil at its middle**, shown and dragged as a picture's button is; its menu has *Font size and alignment* (a bar: the size, and four buttons for left, center, right and justified), *Style and color* (bold and italic buttons, the color) and *Size and position*, each a bar centered over the pencil. A text moves with a drag, Shift or not, and has no zoom. The toolbox has nothing for a layer but the host's notes on it (no text, name, hint, size, alignment, style, color, fit, document, page, place, zoom, part shown or rotation). The build editor's *Image* panel has no heading of its own, nor a *Page design* heading, so the designer's tabs start it. While a page is open the main column's heading is *Page editor* (*Arrange the pages* otherwise), and the toolbox's *Arrange pages* closes the page (the editor has no *Back to arranging* button or page number of its own). (Tried first and dropped: panels floating at the picture's top and foot, which fell outside a turned picture and couldn't be reached; and a modal with tabs, too obtrusive.)
- `<st-designer-toolbox>`: two tabs, with undo and redo as icons at the far right of the tab bar: *Elements*, a square tile with an icon for each element to add (a picture, the host's text presets), and *Layers*, the layers front first, each dragged by its handle to change which is in front (or moved with the arrow keys on the handle) and deleted by its trash button. Below the tabs, only the host's notes on the selected layer (its fields are on the canvas). **Deleting a layer asks nothing** (the owner's decision, 2026-12-06): Undo puts it back, so it's the exception to AGENTS.md's *Destructive actions*; the Delete key on the canvas does the same. A host's templates aren't the widget's: they sit in the slot, and choosing one is `apply`, which Undo takes back too. It fills the container it's in (the left column's *Image* panel). A floating panel is not planned: it's what the container-agnostic design would allow a future host to add. Slots let the host add its own sections: the `elements` slot, in the *Elements* tab below the tiles, shown only with that tab (Bible printing's templates), and the default slot, below the tabs, shown with either.
- `<st-designer-view>`: a design drawn, read-only, for a preview or the flip view.
- `<st-designer>`: canvas and docked toolbox together, for a host that doesn't separate them.

**Embed:**

```ts
const handle = mountDesigner({
  canvas: "#page",            // or element: "#designer" for both in one container
  toolbox: "#tools",          // its own container
  name: "picture-page",
  design, canvasSize: { width: 148, height: 210, unit: "mm" },
  displayUnit: "mm",
  features: { layers: ["image", "text"], properties: [] },
  limits: { layers: 30, text: 2000, asset: /^[0-9a-f-]{36}$/ },
  strings,
  resolveAsset, pickAsset, describeAsset, notes, overlays, guides,
  onCommit: (design) => save(design),
});
handle.engine.setDesign(other);
handle.destroy();
```

Styling as in search: shadow DOM, the shared `--st-*` properties and `--st-designer-*` variants that fall back to our app's `--deep`, `--ink`, `--muted`, `--rule` and `--paper`, and `part`s. Keyboard use and labels carry over from `PageCanvas` and `PageControls`.

**React:** the web app uses the elements in a thin client component (`DesignerHost` or similar) that loads `@scripturetips/designer/elements` on demand and passes the callbacks, as `HomeSearch` does with the search.

## 8. Printing (Bible printing only)

Unchanged in principle: stamp.typ draws the saved design when the print is arranged. The renderer (`apps/pdf-worker/src/render.ts`) maps each `asset` to its file in the work directory, and stamp.typ reads `layers`/`type`. Its geometry stays a copy of the core's `drawnPicture`, which a test should hold them to: one page compiled, its picture's position measured against `drawnPicture`'s. Each new property enabled for Bible pages needs its Typst counterpart and such a test first.

## 9. Storage

**Page designs belong to the release, in versions (the owner, 2026-12-06).** A checkpoint keeps exactly what it was left as (book-designer.md §8: its settings and arrangement match its previews and PDFs, and *Restore* brings them back), while the release manages its designs as one set: a design is placed by version, and versions are only made when they're needed.

**Tables:**

- `page_design`: the release, whether it spans two pages (§5.1), when it was made. Its identity: what the user lists, places, copies and deletes.
- `page_design_version`: the design, its content (a `Design`, §3), when it was last changed. The design's **latest** version is the one changed last.
- The **checkpoint's arrangement** refers, for each picture page, to a **version** (by ID), and keeps the page's number and whether it's printed. Checkpoints themselves are unchanged: each keeps its settings and arrangement, and publishing deletes PDFs only.

**Editing (copy on write).** The user edits a picture page in one checkpoint; the host saves each commit (§4) to the version that page uses:

- When **no other page uses that version** (in this checkpoint or another), it's changed in place.
- When **others use it**, the first commit makes a **new version** for this page alone, which the page's reference moves to; the next commits change that new version in place. The other pages keep the version they had, so every other checkpoint stays as it was left.
- A version changed in place moves the checkpoint's arrangement on (its revision counts up), so its PDFs go out of date as after any change to the arrangement.

**Keeping versions in step.** A page whose version isn't its design's latest says so in the editor ("This page has a newer version, changed in …"), with *Use the latest*. After an edit, the editor offers *Use this version on the other pages that have this design* (listing them, by checkpoint and page). Either asks first, since it changes other checkpoints' arrangements and puts their PDFs out of date.

**Placing a design** (from the release's list of designs) uses its latest version. **Not offered in the editor now:** by the owner's decision (2026-12-07) the build editor no longer shows the release's page designs (placing one, deleting one) or *Copy from another release*; the API's routes for them stay.

**Cleaning up.** A version that no page uses and isn't its design's latest is deleted (when a reference moves off it, a checkpoint is deleted, or the oldest checkpoint is dropped past 50). The latest version is always kept, so a design no page uses (an **orphan**) stays in the release, to be placed again. The release's designs are listed for the user to place, and to delete.

**Deleting a design** asks first, saying which pages use it (by checkpoint and page) and that they will become blank; then the design and all its versions go, and those references are taken out of the arrangements, whose PDFs go out of date. A published release is locked: nothing in it is changed or deleted.

**Copying.**
- **Copying in:** the API lists the designs of each of the user's releases (with each release's edition and name, each design's latest version), so one can be found and **copied into** the release being edited: a new design there, with one version, the latest's content. Independent from then on.
- ***Make a copy*** of a release copies each of its designs as its latest version, placed nowhere: the copy's checkpoints have no arrangements (they're built again, releases.service `copy`), so there's nothing to point to them. (As built, 2026-12-06.)

**Publishing** keeps the release's designs and versions, orphans included, with its checkpoints, so a copy of the publication can carry on with them.

**Saved pages go.** The user's separate library of saved pages (`saved_page`, `/api/saved-pages`, `SavedPages`; built for 1.8.0, never released) is replaced by copying in from any release. The base templates stay.

**The widget is unaffected:** the host loads a page's version into it and saves its commits as above. The widget's undo history is the editing session's: undoing past the moment a new version was made just changes the new version back; it never moves the page back to the shared one.

**The rename** (§3) and the move to `page_design` happen before 1.8.0 ships (v1.7.2 is deployed, with only the single-document `PageDesign`). The development database is brought to the new shape directly (its 1.8.0 picture-page designs and saved pages reset or rewritten, whichever is quicker), and the code has no compatibility for the 1.8.0 drafts' names. The released single-document designs in production are converted by the migration into page designs of their release (one version each, shared where checkpoints carried identical designs for the same page) and references in the arrangements, so that from 1.8.0 there is one kind of design. **As built (2026-12-06):** migration 0042 keeps a released single-document design's content as it is in its version (`SingleDesign`, still valid version content): turning it into layers needs the page's side of the book and the printed inside margin, which SQL can't work out, so the editor converts it when the page is next changed. Each version records the trim `width` its text sizes are for; it's sized for the checkpoint's page when returned and queued. Blank designs (no document, or no layers) aren't kept: their pages place nothing.

## 10. Phases

Each phase leaves the build editor working, with `pnpm verify` passing. All are 1.8.0.

1. **Core.** `packages/designer` with the format (rotation included), checker, geometry, engine with undo and redo, and registry, with unit tests (moved from `page.test.ts` and `pageDesign.test.ts`, and new ones for the engine: commit vs draft, flush, `setDesign` without commit, `apply`, undo and redo, events). `packages/book`, the API and the PDF worker import the format from it. The React editor keeps working on the renamed format.
2. **Page designs in the release, in versions** (§9): the `page_design` and `page_design_version` tables and their routes (the release's designs; the user's releases' designs, for copying in; create, save a page's version with copy on write, use the latest or spread a version to the other pages, copy in, delete with its clean-up), arrangements referring to versions, the clean-up of unused versions, *Make a copy* copying them, the migration (production's single-document designs converted), and saved pages removed. API tests for each rule: an edit never changes another checkpoint, *Restore* gives back the page as it was, orphans survive, deletes clean up.
3. **Elements.** Canvas, docked toolbox, view, with the host callbacks. A demo page in the web app for development only.
4. **The build editor as the first host.** `PageEditor` becomes a host of the elements: canvas in the main column, toolbox in the left column's *Image* panel, under the page below 72rem; the templates and *Copy from another release* in the toolbox's slot; the flip view uses `<st-designer-view>`. `PageCanvas`, `PageControls`, `PageElements` and the portal go. Playwright tests for designing a page (none exist today, `bible-printing.spec.ts` and `releases.spec.ts` are the nearest) and screenshots. **Built** (2026-12-06): the portal stays, to put the toolbox in the *Image* panel; Bible printing's host is `apps/web/src/editions/designerHost.ts`; `releases.spec.ts` designs a page, undoes and redoes, and checks copying in; a turned layer's outline and corners turn with it, and its corners resize it along its own sides (`resizeTurned`).
5. **Spreads** (§5.1): marking a design as spanning, the canvas and guides, stamp.typ drawing the halves, the warnings. **Built** (2026-12-06), as §5.1 says.
6. **Rotation in print** (stamp.typ), with its test. Other properties later. **Built** (2026-12-06): `PAGE_LIMITS` allows `rotation`; the worker's build test prints a turned text and picture and checks the turn is clockwise about the box's center.

Another host (such as the owner's profile-page example) would be its own project: where its pictures come from, where its design is kept, and, for anything others see, review before it's public (vision §4.2).

Docs as it's built: this file, `packages/designer/AGENTS.md`, book-designer.md §3.3, apps/web and apps/api AGENTS.md, the root AGENTS.md's status, and the CHANGELOG (the user sees no change until new properties arrive).
