# The designer widget (plan)

**Status: planned (project owner's request, 2026-12-06). Phase 1 (the core, §10) built 2026-12-06: `packages/designer`.** Open decisions are in [sources.md](sources.md) §8, item 47.

**Decided (project owner, 2026-12-06):**
- **Our own implementation,** not an existing editor (Polotno, tldraw and Penpot were looked at, and the Fabric.js, Konva and Moveable libraries; a library such as Moveable may still be weighed later for rotation and snapping, as a new dependency).
- **One instance per page,** and **one instance for a spread:** a design that spans two facing pages (a map across both) is one design on one canvas, not two (§5.1).
- **A page's design is kept with the page,** in the release's arrangement (§9).
- **The rename happens before 1.8.0 ships** (v1.7.2 is deployed). The development database is simply brought to the new format, with no compatibility code kept for the old names (§9).
- **1.8.0 contains the widget,** with **undo and redo**.
- **Rotation** is the one new layer property for now (§3).
- **Names:** `@scripturetips/designer`, elements `st-designer-*`.
- **Spreads** are only across an even page and the odd page after it (the open pages of a book); one whose pages stop facing is split and the user told; at the fold, the bleed is the allowance for the binding (§5.1).

The page builder built for 1.8.0 (book-designer.md §3.3) is to become a **reusable widget**, built the way the search widget is (`packages/search`): a framework-free engine, web components that draw it, and an embed that places them in containers the host page chooses. It is a lean, layer-based editor (the idea of Photoshop or GIMP, much smaller): it describes a **design**, a list of **layers**, each a typed object with its position, zoom, crop and color, and draws it on the page for the user to change.

The widget only **edits and draws** a design. It never saves one and knows nothing of PDFs, editions, documents or licenses. The host page gives it the design and its pictures, listens for changes, and saves them where it keeps them. For Bible printing, the PDF worker compiles the saved design and its pictures into a printed page when the print is arranged (book-designer.md §6.6), as it does now.

The host: the build editor's picture pages, with the toolbox in the left column, as now. The aim is flexibility: the widget makes no assumption about where its parts sit, so another page could host it later (a profile page designed by its user, with the toolbox floating over it, was the owner's example of what that should allow, not a planned feature).

## 1. What existed before the widget (1.8.0, unreleased)

- **The format:** `ElementsDesign` in `packages/book/src/page.ts`: `{ elements: (ImageElement | TextElement)[] }`, back to front. Boxes are fractions of the trimmed page; an image has `document`, `documentPage`, `fit`, `zoom` and `focus`; text has `text`, `size` (pt), `align`, `bold`, `italic` and `color`. `checkElementsDesign` validates it (the API's arrangement routes use it), and `drawnPicture` is the picture's geometry, which stamp.typ repeats in Typst. The same file holds the base templates, `scaleText` and `pictureDpi`.
- **The editor:** React in `apps/web/src/editions/`: `PageEditor` (state: the stored design, a draft while dragging or typing, the selection; it commits on release, on selection change and on *Back*), `PageCanvas` (the page with drag and corner-resize, arrow keys and Delete), `PageControls` (adding, the layer list, each element's fields, the low-dpi warning), `PageElements` (drawing, also used by the flip view, and the map credit), `pageDesign.ts` (box geometry and helpers), `SavedPages`, `DocumentPicker` and `useDocuments`. The controls are put into the toolbox's *Image* panel through a React portal.
- **Storage:** a picture page's design is kept in its insert in the **release's arrangement** (`edition_release.arrangement`), keyed by the insert's page.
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
  readonly stretch?: number; // drawn this many times wider than its shape (optional property)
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

interface BorderLayer extends LayerBase {
  readonly type: "border";
  readonly style: BorderStyle; // BORDER_STYLES, below
  readonly color: string; // "#rrggbb"
  readonly weight: number; // pt, 0.25 to 12: the line, and the scale of its ornaments
  readonly background: string | null; // "#rrggbb" inside it, or none
  readonly opacity: number; // the background's, 0 to 1
}
```

- **Renames from 1.8.0:** `elements` → `layers`, `kind` → `type`, `document` → `asset`, `documentPage` → `assetPage`. `asset` is opaque to the widget: here it's a document's ID, elsewhere it could be anything the host resolves.
- **`version`:** a design from a later version is refused by an older checker, never half-read.
- **Rotation (for 1.8.0):** `rotation` on every layer, in degrees clockwise about the box's center, from 0 up to 360 (to a hundredth), 0 dropped by the checker. The box is the layer's unrotated frame; a picture is cropped to its frame before the frame is turned. Typst's `rotate` draws it in print (`stamp.typ`, built: a picture's frame is cropped, then turned, and a turned frame isn't carried out to the bleed).
- **Borders (the owner's request, 2026-12-07):** a frame of lines or ornaments just inside the box, over a background that may be see-through, or none: a background alone behind text over a photo, a certificate's frame round a dedication, a key's box. `style` is one of `none` (the background alone), the plain `line`, `double`, `dashed`, `dotted` and `rounded`, and the fancy `certificate` (a heavy rule, and a fine one with notched corners and a diamond in each), `corners` (a fine line with a bracket and curl at each corner), `beaded` and `greek` (a Greek key between two rails). `line` is both his *thin* and *thick* lines: its thickness is a setting. One drawing serves screen and print: `borderSvg` (border.ts) makes an SVG the box's size in the canvas's units, a point being `PT_MM` mm on a canvas in mm; the canvas shows it as an image, and the PDF worker puts the same SVG in stamp.json for `stamp.typ` to draw (`image(bytes(svg), format: "svg")`), turned like any layer. Its colors are checked hex, so the SVG holds nothing of the user's but numbers and colors. The thickness is held down where the box is too small for the style. Like text sizes, thicknesses follow the page when a design moves to another trim (`scaleText`, packages/book). A border moves when dragged (no panning) and resizes freely (its chain unlocked).
- **Later properties** (opacity of other layers, a shape layer): not now. Each is optional, absent meaning off, so earlier designs stay valid, and **none is enabled for a host until that host can print it** (§6).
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
| `undo()`, `redo()` | Steps through the committed history (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y while the canvas or toolbox has the focus, and toolbox buttons; or the host's own, with `history: "host"`). Each is a commit. |
| `add(type, init?)` | A new layer at the front, selected. |
| `update(id, patch, { draft? })` | Changes a layer; with `draft` it's only previewed. |
| `updateAll([[id, patch], …], { draft? })` | Changes several layers as one step (the chosen ones moved together). |
| `remove(id)` | Asks first through the `confirmRemove` option (the elements pass `confirmDialog`, `danger: true`, per the project's rule; the core imports nothing), then removes the layer. |
| `removeAll(ids)` | Removes several layers as one step, asking about each; none if one is refused. |
| `reorder(id, to)`, `select(id \| null)`, `toggle(id)` | Moves a layer to place `to` (0 the back); selects one alone (committing a draft first); adds one to those chosen, or takes it out (Ctrl and a press). The state's `selection` lists every chosen layer, in the order chosen, and `selected` is the one chosen alone (null for none or several). |
| `flush()` | Commits any draft. Called on selection change, by the host before it navigates away (closing the page), and on `destroy`. |
| `cancelDraft()` | Drops a draft (a drag given up with Escape). |
| `pickAsset(id)` | Asks the host's `pickAsset` (§7) and puts what it returns in the frame. |
| `showError(text)` | A message the host wants shown in the toolbox. |
| `destroy()` | Flushes, ends the instance and forgets it. |

**Events** (each `on…` returns its unsubscribe; `on(name, fn)` and `subscribe(fn)` as in search; a subscriber that throws doesn't stop the others):

| Event | When | Payload |
|---|---|---|
| `change` | Every change, drafts included: for live previews elsewhere | the design shown |
| `commit` | A finished change: **the one the host saves** | the design, checked, and the one before it (`previous`), which `describeChange(previous, design)` names for a host's own undo and redo |
| `select` | The selection changes | `layer`, the one chosen alone or null; `layers`, every one chosen |
| `error` | Something failed (an asset didn't load, a design was refused by the checker) | what and why |

The elements pass them on as DOM events (`st-designer-change`, `st-designer-commit`, `st-designer-select`, `st-designer-error`; bubbling, composed), so plain markup can listen without the API.

**The save contract:** the widget commits; the host saves, debouncing as it likes. If the host's save is refused, it calls `setDesign(lastSaved)` and `showError(reason)`. A commit identical to the last one isn't emitted.

**Undo and redo:** the engine keeps the committed designs of this session (at most 100), the selection with each. A draft is never a step: a drag is one step, as is typing into a field until it's left. Undo after a refused save goes back from the reverted design. The history ends with the instance; it isn't saved. **Who gives the user undo and redo is the host's choice** (the owner's contract, 2026-12-08), its `history`: `widget` (the default), the toolbox's buttons and Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y on the canvas and toolbox; or `host`, when the widget has neither, and the host shows the history's state (`canUndo`, `canRedo` by `subscribe`), calls `undo()` and `redo()`, and handles the keys itself (`historyKey`, exported by the core), so it can extend undo to its own changes. Bible printing's build editor does, with its own changes to the settings in the same history (book-designer.md §8, *Undo and redo*): its undo and redo at the right of its tools, and the keys anywhere in it but where text is typed or in a dialog.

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

- **The grid** (the owner's design, 2026-12-08): a host shows it with `setGrid(instance, cell)`, `cell` in the canvas's unit, and hides it with null. Faint dotted red lines under the guides, the print area's margin guide a solid blue line over them so it stands out (the owner, 2026-12-10), never saved, counted from the edges of each print area, inside the margin guides, and running on out through the margins at the same spacing to the paper's and the bleed's edges (the owner's corrections, 2026-12-08; a spread's two pages each their own, meeting at the fold; from the bleed's edges, or the canvas's, only when the host draws no margins); inside the area, counted in from both sides toward the middle, so the piece left over is in the middle: with an odd number of whole cells, that's a cell and the remainder together (154 mm in 10 mm cells: seven a side and 14 mm in the middle). **Snapping** (the owner's design, 2026-12-08), turned on by the host with `setSnap(instance, on)`: a layer dragged (or several, by the box round them) puts its nearest edge or middle on a line when it comes within 6 px on the screen, across and down apart; a corner being resized puts the edges it moves on one. The lines are the page's edges, the grid's lines, the print areas' and the bleed's edges while the grid shows, and every other layer's edges and middle. A turned layer moves by the box round it as drawn, and isn't snapped while it's resized. Bible printing sets both in a footer under the canvas, as the preview's: a grid toggle whose units (mm, pt, in) open on hover or a long press, a snap toggle (a magnet) on its left, and the grid's size in its unit while it's on (10 mm, 0.25 in or 36 pt to start), remembered on the device.
- **The chosen layer's button is just inside its top right corner (the owner, 2026-12-10), no longer at its middle:** shown while the layer is chosen alone (not on hover), its menu and bars a flyout under it, moved to stay in the window (the *Fit* choices beside the menu, or inside it where there's no room, as on a phone); both follow a frame that hangs off the page. Dragging it still moves a picture within its frame. Where the next item's older text says middle, hover or under the layer, this replaces it.
- `<st-designer-canvas>`: the page and its layers, the selection and its handles, guides and overlays. **Dragging a picture moves it with its frame on the page; Shift and a drag move the picture within its frame** (the owner's swap, 2026-12-10; the other way round before); **Shift and the wheel zoom the picture**, 5% a click of the wheel (1% with Ctrl+Shift), and the wheel alone scrolls the page as ever (the owner's decisions, 2026-12-06). **A chosen picture has a button at its middle**, shown while the mouse is over the picture (and, so it works without a mouse, while the keyboard is on it and after a touch). Dragging the button moves the picture within its frame, which is how a finger does it. Pressing it opens a small menu under it (the owner's design, 2026-12-06): *Size and position* opens a bar of the four fields, in the host's unit, by the layer; *Fit* opens a submenu, *Cover* (filling the frame, cropped: `fill`) or *Contain* (the whole picture inside: `fit`), which sets it at once; *Document* opens a bar by the layer with the document's name, which for a PDF of several pages names its page and drops down a list of every page, and a pencil that opens the host's document picker. Each stays open until a press elsewhere or Escape. **The menu and its bars go under the layer, or over it where its top is below the middle of the page, and the button is hidden while they're open** (the owner's design, 2026-12-07; the side, 2026-12-08), so they don't cover the layer being changed. **Resizing keeps a picture's proportions** (the owner's design, 2026-12-07): its corners scale width and height alike, and Ctrl held while dragging stretches it; a text resizes freely, and Ctrl keeps its proportions. The *Size and position* bar has its position (*Left*, *Top*) above its size (*Width*, *Height*), and between width and height a chain button, linked while the proportions are kept (changing one changes the other alike) and broken while they aren't; it sets what a corner does too, and is remembered for the layer while the page is open, not saved in the design. **R turns the chosen layer** 5° clockwise, Shift+R anticlockwise, Ctrl+R 1° and Ctrl+Shift+R 1° back (the owner's decision, 2026-12-06). **A text is typed in place** (the owner's design, 2026-12-07): pressed twice (a double click or tap, on it or its pencil), or Enter on the chosen text, opens a box over it, in its place, turn and type, all of it chosen to type over; leaving it or Escape closes it, and what was typed is one undo step. **A chosen text has a pencil at its middle**, shown and dragged as a picture's button is; its menu has *Font size and alignment* (a bar: the size, and four buttons for left, center, right and justified), *Style and color* (bold and italic buttons, the color) and *Size and position*, each a bar by the layer. A text moves with a drag, Shift or not, and has no zoom. **The *Align* tab** (the owner's design, 2026-12-08), beside *Elements* and *Layers*, and needing at least one layer chosen: what they line up with (the page, the first chosen or the last chosen: that one stays put), whether they move as a group (one block, keeping their places to each other) or individually, then buttons lining up their left edges, centers or right edges, their top edges, centers or bottom edges, and spreading them across or down, always in the order they lie on the page, not the order chosen (the owner, 2026-12-10, as other software does, replacing the order chosen of 2026-12-08): evenly with equal space at the ends too, or from edge to edge with equal gaps (across what they line up with when that's the page; relative to the first or last chosen, by where they are: the outermost two stay and those between are spaced equally, and where one reaches from the first edge to the last, it stays and the others are spread inside its length), or touching: each one's end edge at the next one's start. As a group, touching keeps their sizes: the first or last chosen stays where it is, those lying before it ending at it and those after starting from its end (relative to the page, the first as they lie stays); individually, it makes them an equal share of the page, or of the first or last chosen, and fills it with them, their other side changing as *Shape* says (the owner's design, 2026-12-08: choose a frame, Ctrl+click what goes in it). Then *Same size* (the owner's design, 2026-12-08): the same width or the same height as the page or the first or last chosen, keeping each layer's proportions, stretching it or cropping it (*Keep proportions* | *Stretch* | *Crop*), each keeping its top left corner: *Crop* changes the frame alone, a picture keeping its shape inside it; *Stretch* stretches a picture with its frame (`stretch` on the image layer, an optional property: the picture drawn that many times wider than its own shape, which fit, zoom and focus then work on; Bible printing allows it, and the worker's crop and stamp.typ draw it). Text and borders are cropped either way. Each is one step to undo; a turned layer lines up by the box round it as drawn, and is sized by its own box; spreading and sizing have no group or individual. **Choosing** (the owner's design, 2026-12-07): a click on the chosen layer, or anywhere outside the designer, puts it down; a drag inside the chosen layer's outline moves it even where other layers cover it; Ctrl and a click (on the page or in the layer list) chooses several, which are moved, nudged and deleted together, with no menus, corners or turning until one is chosen alone. The toolbox has nothing for a layer but the host's notes on it (no text, name, hint, size, alignment, style, color, fit, document, page, place, zoom, part shown or rotation). The build editor's *Image* panel has no heading of its own, nor a *Page design* heading, so the designer's tabs start it. While a page is open the main column's heading is *Page editor* (*Arrange the pages* otherwise), and the toolbox's *Arrange pages* closes the page (the editor has no *Back to arranging* button or page number of its own). (Tried first and dropped: panels floating at the picture's top and foot, which fell outside a turned picture and couldn't be reached; and a modal with tabs, too obtrusive.)
- `<st-designer-toolbox>`: two tabs, with undo and redo as icons at the far right of the tab bar (unless the host keeps the history: see *Undo and redo* below): *Elements*, a square tile with an icon for each element to add (a picture, the host's text presets), and *Layers*, the layers front first, each dragged by its handle to change which is in front (or moved with the arrow keys on the handle) and deleted by its trash button. Below the tabs, only the host's notes on the selected layer (its fields are on the canvas). **Deleting a layer asks nothing** (the owner's decision, 2026-12-06): Undo puts it back, so it's the exception to AGENTS.md's *Destructive actions*; the Delete key on the canvas does the same. A host's templates aren't the widget's: they sit in the slot, and choosing one is `apply`, which Undo takes back too. It fills the container it's in (the left column's *Image* panel). A floating panel is not planned: it's what the container-agnostic design would allow a future host to add. Slots let the host add its own sections: the `elements` slot, in the *Elements* tab below the tiles, shown only with that tab (Bible printing's templates), and the default slot, below the tabs, shown with either.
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

**Flyout toolbox** (the owner, 2026-12-11): with the `flyout` attribute the toolbox is only its tabs, a bar; its panels open over the page on tapping a tab (again to close) or hovering it with a mouse, and close on tapping elsewhere, Escape, the mouse leaving, or choosing something to add. Bible printing uses it under 72rem, under the page editor's header, as a second toolbar across the width: *Layers* first of its tabs, undo and redo at its right.

## 8. Printing (Bible printing only)

Unchanged in principle: stamp.typ draws the saved design when the print is arranged. The renderer (`apps/pdf-worker/src/render.ts`) maps each `asset` to its file in the work directory, and stamp.typ reads `layers`/`type`. Its geometry stays a copy of the core's `drawnPicture`, which a test should hold them to: one page compiled, its picture's position measured against `drawnPicture`'s. Each new property enabled for Bible pages needs its Typst counterpart and such a test first.

## 9. Storage

**A picture page's design is kept with the page, in the release's arrangement** (the owner's decision, 2026-12-10, book-designer.md §8): its insert's `designs`, keyed by the page's place in the insert (from 0), each the designer's `Design` (§3). A spread's design is kept on its first page, marked as one (§5.1). A page without a design is blank. The design is saved, counted and made into PDFs with the arrangement, its text sized for the release's page, and it belongs to that page alone. Generating the pages again carries it, with its leaf, to the leaf's verse; *Make a copy* carries the arrangement, and so the designs, into the copy. A published release is locked: nothing in it changes.

The host loads a page's design into the widget and saves each commit (§4) to it; the widget's undo is the build editor's (§7).

(From 1.8.0 until 2026-12-10, designs were entities of the release, in versions placed by each checkpoint's arrangement, with comparing versions, *Use the latest* and copying a design in from another release. All of it was removed by the owner's decision.)

**The build editor's *Images* tool** lists the release's picture leaves: a bordered card holds a leaf's front and back, blank where there's nothing, and a spread shows its half on each side it covers; the second leaf a saddle stitch's folded sheet brings is captioned *Other half of the sheet*. Choosing a side opens it in the page editor. While the pages need generating again (book-designer.md §8), the list and the page editor are read-only and faded.

**Turning and facing pages (the owner's design, 2026-12-10):** the page editor's *Previous page* and *Next page* turn through the picture pages in the book's order (`pictureStops`: a leaf's front, a right-hand page, then its back; a spread is one stop), and the picture page facing the one being designed in the open book is drawn beside it, read-only, at the canvas's scale and as far from it as printed (both inner bleeds, as across a spread's fold, §5.1), whatever insert it's in; choosing it designs it instead. It's for designing a leaf's two sides one after the other, and lining up the designs of two facing pages; one picture across both is a spread (§5.1). Not on a phone, where the pages would be too small. The paper's trimmed edge is a clear gray line (the owner, 2026-12-10), apart from the red bleed line outside it and the blue margins inside; pages touching are two equal halves, a dashed line where they meet. **Page views** (the owner, 2026-12-10): two toggle buttons joined in the footer, one on at most. With neither, the page is shown with its bleed. **Trim off** shows it at its trim size, closing up the bleed to show how pages meet: the facing page moves up against the one being designed, and on a spread, whose canvas keeps its fold, a view of its two trimmed pages edge to edge is drawn under the canvas. **Full sheet** draws the paper chosen in the *Page* tool with the page where it prints on it (position and side; the printer compensation left out, being there to make the printed sheet come out so), the canvas working there; a saddle stitch's sheet side holds the page beside it there, which isn't the facing page except at a booklet's middle (a picture page drawn and opened by choosing it, a text page by its number), and a spread's sheets are drawn under its canvas. Pages are at their trim size, without bleed or crop marks. It can't be chosen with no sheet paper. Remembered on the device.

**The empty back before picture leaves (2026-12-11, book-designer.md §8, *The workspace*):** the page left empty where a picture leaf parts two books that shared a leaf is designed with the same widget. Its design is kept with the insert (`LeafInsert.back`), is never a spread, and is printed with the text, on the text's paper.

## 10. Phases

Each phase leaves the build editor working, with `pnpm verify` passing. All are 1.8.0.

1. **Core.** `packages/designer` with the format (rotation included), checker, geometry, engine with undo and redo, and registry, with unit tests (moved from `page.test.ts` and `pageDesign.test.ts`, and new ones for the engine: commit vs draft, flush, `setDesign` without commit, `apply`, undo and redo, events). `packages/book`, the API and the PDF worker import the format from it. The React editor keeps working on the renamed format.
2. **Page designs in the release, in versions:** built for 1.8.0; removed on 2026-12-10, each page's design kept with it in the arrangement (§9).
3. **Elements.** Canvas, docked toolbox, view, with the host callbacks. A demo page in the web app for development only.
4. **The build editor as the first host.** `PageEditor` becomes a host of the elements: canvas in the main column, toolbox in the left column's *Image* panel, under the page below 72rem; the templates in the toolbox's slot; the flip view uses `<st-designer-view>`. `PageCanvas`, `PageControls`, `PageElements` and the portal go. Playwright tests for designing a page (none exist today, `bible-printing.spec.ts` and `releases.spec.ts` are the nearest) and screenshots. **Built** (2026-12-06): the portal stays, to put the toolbox in the *Image* panel; Bible printing's host is `apps/web/src/editions/designerHost.ts`; `releases.spec.ts` designs a page, undoes and redoes; a turned layer's outline and corners turn with it, and its corners resize it along its own sides (`resizeTurned`).
5. **Spreads** (§5.1): marking a design as spanning, the canvas and guides, stamp.typ drawing the halves, the warnings. **Built** (2026-12-06), as §5.1 says.
6. **Rotation in print** (stamp.typ), with its test. Other properties later. **Built** (2026-12-06): `PAGE_LIMITS` allows `rotation`; the worker's build test prints a turned text and picture and checks the turn is clockwise about the box's center.

Another host (such as the owner's profile-page example) would be its own project: where its pictures come from, where its design is kept, and, for anything others see, review before it's public (vision §4.2).

Docs as it's built: this file, `packages/designer/AGENTS.md`, book-designer.md §3.3, apps/web and apps/api AGENTS.md, the root AGENTS.md's status, and the CHANGELOG (the user sees no change until new properties arrive).
