// cspell:ignore licence spinbutton millimetres
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  arriveFromOwnAddress,
  expectEditionLayout,
  openNewCompilation,
  shot,
  signUp,
} from "./support.ts";

arriveFromOwnAddress();

/** A compilation and an edition of it, made through the API; its first release's editor. */
async function firstRelease(page: Page): Promise<string> {
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("Printed Words");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("Print");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-kjv");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/print$/, { timeout: 15_000 });
  const added = await page.request.post("/api/editions", {
    data: { compilation: "print", title: "Family Bible", page: { width: 152, height: 229 } },
  });
  expect(added.ok()).toBe(true);
  const { edition, release } = await added.json();
  return `/bible-printing/${edition.id}/releases/${release.id}`;
}

/** The preview's page images, once the preview is made. */
const pageImage = (page: Page, n: number) => page.getByRole("img", { name: `Page ${n}` });

test("book-designer.md §8: an account in inches sees the page's margins in inches", async ({
  page,
}) => {
  // Making the edition copies the compilation's whole text: over 30 seconds while the other
  // workers build PDFs.
  test.setTimeout(120_000);
  await signUp(page);
  await page.goto("/account");
  await page
    .getByRole("group", { name: "Unit of measurement" })
    .getByRole("radio", { name: "Inches (in)" })
    .check();
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/api/account") && r.request().method() === "PUT",
  );
  // Saving reloads the page: wait for that, or the next navigation can be cut off by it.
  await Promise.all([
    page.waitForEvent("load"),
    page.getByRole("button", { name: "Save" }).click(),
  ]);
  expect((await saved).ok()).toBe(true);
  await page.goto(await firstRelease(page));
  const area = await openTool(page, "Design", "Page");
  // The margins and the space between columns in inches, as the page's size is: a margin of
  // a few millimeters is a fraction of an inch.
  for (const name of ["Top", "Bottom", "Inside", "Outside", "Space between columns"]) {
    const field = area.getByRole("spinbutton", { name: `${name} (in)` });
    await expect(field).toBeVisible();
    const inches = Number(await field.inputValue());
    expect(inches).toBeGreaterThan(0);
    expect(inches).toBeLessThan(2);
  }
  await expect(area.getByRole("spinbutton", { name: "Top (mm)" })).toHaveCount(0);
  await page.screenshot(shot("build-editor-margins-inches"));
  await closeTool(area);
});

test("book-designer.md §8: a release is previewed, built, downloaded and published", async ({
  page,
}) => {
  // Previews and a full build by the worker, of a whole Bible (about 5 minutes). One worker
  // builds one book at a time, so only the desktop project goes on to build one.
  const builds = test.info().project.name === "desktop";
  // The phone is under 72rem: its tools are a menu, each opening in a modal.
  const narrow = test.info().project.name === "phone";
  // The picture page at the end of the build makes the PDFs a second time.
  test.setTimeout(builds ? 1_020_000 : 300_000);
  await signUp(page);
  const editor = await firstRelease(page);

  // A new edition's first release, in its build editor.
  await page.goto(editor);
  const trail = page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("listitem");
  await expect(trail).toHaveText(["Home", "Bible printing", "Family Bible"]);
  await expectEditionLayout(page);
  // It has no name of its own yet.
  await expect(page.locator(".edition-subtitle")).toHaveCount(0);
  const tools = page.getByRole("toolbar", { name: "Tools", exact: true });
  if (narrow) {
    // Under 72rem the tools are a burger menu in the preview's header, two levels deep.
    await expect(tools).toBeHidden();
    await page.getByRole("button", { name: "Tools", exact: true }).click();
    const menu = page.locator(".tools-menu-panel");
    await expect(menu.getByRole("group")).toHaveCount(3);
    await expect(menu.getByRole("button")).toHaveText([
      "Books",
      "Annotations",
      "Translator's notes",
      "Notes on this page",
      "Page",
      "Font",
      "History",
      "Arrange pages",
      "Image",
      "Download",
    ]);
    await page.screenshot(shot("build-editor-tools-menu"));
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  } else {
    // *Content* first, then *Design*, *History* and *Export PDF*.
    await expect(tools.getByRole("button")).toHaveCount(4);
    // *Design* is open first, with its own tools: page (with the page numbers) and font.
    await expect(tools.getByRole("button", { name: "Design" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(
      page.getByRole("toolbar", { name: "Design tools" }).getByRole("button"),
    ).toHaveCount(2);
    await expect(page.getByRole("heading", { name: "Page", level: 2, exact: true })).toBeVisible();
  }
  // The page size is at the top of *Page*: a common size fills in the width and
  // height; they're typed in only for a custom size.
  let area = await openTool(page, "Design", "Page");
  if (!narrow)
    await expect(page.getByRole("heading", { name: "Page", level: 2, exact: true })).toBeVisible();
  const sizes = area.getByRole("combobox", { name: "Page size" });
  const width = area.getByRole("spinbutton", { name: "Width (mm)" });
  await expect(sizes).toHaveValue("152x229");
  await expect(width).not.toBeEditable();
  await sizes.selectOption("custom");
  await expect(width).toBeEditable();
  await sizes.selectOption("152x229");
  await expect(width).not.toBeEditable();
  await expect(width).toHaveValue("152");
  if (narrow) await page.screenshot(shot("build-editor-tool-modal"));
  await closeTool(area);

  // The first book's preview comes on its own, its first page on the right of a blank one.
  await expect(pageImage(page, 1)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("button", { name: "Genesis" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Previous page" })).toBeDisabled();
  // The preview's header: under 40rem (the phone) two rows, the tools menu, the page turns and the
  // page view, then the book with its page count and quick mode; wider, one row.
  const middle = async (l: ReturnType<typeof page.locator>) => {
    const b = await l.boundingBox();
    if (!b) throw new Error("not shown");
    return b.y + b.height / 2;
  };
  const turnsAt = await middle(page.getByRole("button", { name: "Previous page" }));
  const bookAt = await middle(page.getByRole("button", { name: "Genesis" }));
  if (narrow) {
    const toolsAt = await middle(page.getByRole("button", { name: "Tools", exact: true }));
    expect(Math.abs(toolsAt - turnsAt)).toBeLessThan(4);
    expect(bookAt).toBeGreaterThan(turnsAt + 10);
  } else expect(Math.abs(bookAt - turnsAt)).toBeLessThan(6);

  // Another book, from the book menu.
  await page.getByRole("button", { name: "Genesis" }).click();
  await page.getByRole("tab", { name: "Old Testament" }).click();
  await page.getByRole("tabpanel").getByRole("button", { name: "Ruth", exact: true }).click();
  await expect(page.getByRole("button", { name: "Ruth" })).toBeVisible();
  await expect(pageImage(page, 1)).toBeVisible({ timeout: 120_000 });
  await expect(page.locator(".page-count")).toHaveText(/^\d+ pages$/);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(pageImage(page, 2)).toBeVisible();
  await expect(pageImage(page, 3)).toBeVisible();
  await page.screenshot(shot("build-editor"));

  // Quick mode, explained by its help icon: the book's first two pages only, and the arrows off.
  await page.getByRole("button", { name: "About quick mode" }).hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("first two pages");
  // It's on top, also where it reaches over the preview beside it.
  const box = await tip.boundingBox();
  expect(
    await page.evaluate(
      ([x, y]) => !!document.elementFromPoint(x, y)?.closest('[role="tooltip"]'),
      [(box?.x ?? 0) + (box?.width ?? 0) - 4, (box?.y ?? 0) + (box?.height ?? 0) / 2],
    ),
  ).toBe(true);
  await page.screenshot(shot("build-editor-boost-help"));
  await page.mouse.move(0, 0);
  await page.getByRole("checkbox", { name: "Quick", exact: true }).check();
  await expect(page.locator(".page-count")).toHaveText("2 pages");
  await expect(pageImage(page, 1)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();
  await page.screenshot(shot("build-editor-boost"));

  // The footer's zoom: both pages across the pane at first; one page, or as printed, scroll sideways.
  const zoom = page.getByRole("group", { name: "Zoom" });
  const scroller = page.locator(".preview-scroll");
  const overflows = () => scroller.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  await expect(zoom.getByRole("button", { name: "Two pages" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await overflows()).toBe(false);
  await zoom.getByRole("button", { name: "One page" }).click();
  await expect.poll(overflows).toBe(true);
  await page.screenshot(shot("build-editor-zoom-page"));
  // As printed: a 152 mm page (plus bleed) in CSS millimeters, 96 pixels to the inch.
  await zoom.getByRole("button", { name: "Actual size" }).click();
  const pageWidth = await pageImage(page, 1).evaluate((el) => el.getBoundingClientRect().width);
  expect(pageWidth).toBeGreaterThan((152 / 25.4) * 96 - 1);
  await zoom.getByRole("button", { name: "Two pages" }).click();
  await expect.poll(overflows).toBe(false);
  // *Guides* turns on and off: two rulers above the pages, two below, and one down each side.
  // Hovered (or long-pressed), it shows its units; choosing one turns the guides on.
  const rulers = page.locator(".preview-sheet .ruler");
  const guides = page.getByRole("button", { name: "Guides", exact: true });
  await expect(rulers).toHaveCount(0);
  await guides.click();
  await expect(guides).toHaveAttribute("aria-pressed", "true");
  await expect(rulers).toHaveCount(6);
  await guides.click();
  await expect(rulers).toHaveCount(0);
  const units = page.getByRole("menu", { name: "Guides units" });
  for (const unit of ["inches", "points", "millimetres"]) {
    // A mouse hovers; the phone's keyboard opens it with the up arrow.
    if (narrow) await guides.press("ArrowUp");
    else await guides.hover();
    await units.getByRole("menuitemradio", { name: unit }).click();
    await expect(rulers).toHaveCount(6);
    await expect(guides).toHaveAttribute("title", `Guides: ${unit}`);
    await page.screenshot(shot(`build-editor-guides-${unit}`));
    if (!narrow) await page.mouse.move(0, 0);
  }

  // The view is remembered on this device: zoom, guides and their unit come back after a reload.
  const zoomTo = (name: string) =>
    page.getByRole("group", { name: "Zoom" }).getByRole("button", { name });
  await zoomTo("One page").click();
  await page.reload();
  await expect(pageImage(page, 1)).toBeVisible({ timeout: 60_000 });
  await expect(zoomTo("One page")).toHaveAttribute("aria-pressed", "true");
  await expect(rulers).toHaveCount(6);
  await expect(guides).toHaveAttribute("title", "Guides: millimetres");
  await zoomTo("Two pages").click();
  await guides.click();
  await expect(rulers).toHaveCount(0);

  // The movable ruler: its button turns it on and off; it's dragged over the pages.
  const movable = page.locator(".movable-ruler");
  const grip = page.getByRole("button", { name: "Movable ruler", exact: true });
  const rulerBox = async () => {
    const b = await movable.boundingBox();
    if (!b) throw new Error("no movable ruler");
    return b;
  };
  const rulerToggle = page.getByRole("button", { name: "Ruler", exact: true });
  await rulerToggle.click();
  await expect(rulerToggle).toHaveAttribute("aria-pressed", "true");
  await grip.scrollIntoViewIfNeeded();
  const before = await rulerBox();
  expect(before.width).toBeGreaterThan(before.height);
  // It stays on the sheet, which is short on a phone: drag toward the side with room.
  const sheet = await page
    .locator(".movable-ruler")
    .locator("xpath=ancestor::*[contains(@class,'preview-sheet')][1]")
    .boundingBox();
  if (!sheet) throw new Error("no preview sheet");
  const centerX = before.x + before.width / 2;
  const centerY = before.y + before.height / 2;
  const dx = centerX + 30 < sheet.x + sheet.width - 5 ? 30 : -30;
  const dy = centerY + 20 < sheet.y + sheet.height - 5 ? 20 : -20;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + dx, centerY + dy, { steps: 4 });
  await page.mouse.up();
  const after = await rulerBox();
  // A drag leaves it without the outline; a click focuses it.
  await expect(grip).not.toBeFocused();
  expect(Math.abs(after.x - before.x - dx)).toBeLessThan(2);
  expect(Math.abs(after.y - before.y - dy)).toBeLessThan(2);
  // A click focuses it; then R turns it a quarter, Shift+R back, Ctrl+L makes it longer.
  await grip.click();
  await expect(grip).toBeFocused();
  await page.keyboard.press("r");
  expect((await rulerBox()).height).toBeGreaterThan((await rulerBox()).width);
  await page.keyboard.press("Shift+R");
  expect((await rulerBox()).width).toBeGreaterThan((await rulerBox()).height);
  const shorter = (await rulerBox()).width;
  await page.keyboard.press("Control+l");
  await expect.poll(async () => (await rulerBox()).width).toBeGreaterThan(shorter);
  // A right-click opens its menu: its turn and length typed in, and Close.
  await grip.click({ button: "right" });
  const menu = page.getByRole("dialog", { name: "Movable ruler" });
  await menu.getByRole("spinbutton", { name: "Rotate" }).fill("90");
  expect((await rulerBox()).height).toBeGreaterThan((await rulerBox()).width);
  await menu.getByRole("spinbutton", { name: "Length" }).fill("100");
  // The slider snaps to whole inches, here 25 mm: 100 mm sits on it.
  await expect(menu.getByRole("slider", { name: "Length" })).toHaveValue("100");
  await expect(menu.getByRole("slider", { name: "Length" })).toHaveAttribute("step", "25");
  await expect(menu.getByRole("slider", { name: "Rotate" })).toHaveAttribute("step", "5");
  // The buttons beside the labels: to the next 45° each way, and an inch (25 mm) each way.
  await menu.getByRole("button", { name: "Rotate clockwise" }).click();
  await expect(menu.getByRole("spinbutton", { name: "Rotate" })).toHaveValue("135");
  await menu.getByRole("button", { name: "Rotate anticlockwise" }).click();
  await menu.getByRole("button", { name: "Rotate anticlockwise" }).click();
  await expect(menu.getByRole("spinbutton", { name: "Rotate" })).toHaveValue("45");
  await menu.getByRole("button", { name: "Longer" }).click();
  await expect(menu.getByRole("spinbutton", { name: "Length" })).toHaveValue("125");
  await menu.getByRole("button", { name: "Shorter" }).click();
  await expect(menu.getByRole("spinbutton", { name: "Length" })).toHaveValue("100");
  await page.screenshot(shot("build-editor-movable-ruler"));
  // Calibrating: a 100 mm ruler, drawn larger as the scale goes up; remembered for Actual size.
  await menu.getByText("Calibrate for this screen").click();
  const calibrateRuler = menu.locator(".calibrate-ruler");
  const at100 = (await calibrateRuler.boundingBox())?.width ?? 0;
  expect(Math.abs(at100 - (100 / 25.4) * 96)).toBeLessThan(2);
  await menu.getByRole("spinbutton", { name: "Scale" }).fill("110");
  await expect
    .poll(async () => (await calibrateRuler.boundingBox())?.width ?? 0)
    .toBeGreaterThan(at100 * 1.09);
  await page.screenshot(shot("build-editor-calibrate"));
  // *Close* closes the menu; the ruler stays until its button turns it off.
  await menu.getByRole("button", { name: "Close" }).click();
  await expect(menu).toBeHidden();
  await expect(movable).toHaveCount(1);
  // Opened by a right-click, it leaves the ruler without the outline.
  await expect(grip).not.toBeFocused();
  // The calibration scales *Actual size*: the page drawn a tenth larger.
  await zoomTo("Actual size").click();
  await expect
    .poll(() => pageImage(page, 1).evaluate((el) => el.getBoundingClientRect().width))
    .toBeGreaterThan(pageWidth * 1.09);
  await page.screenshot(shot("build-editor-calibrated"));
  // The ruler (its turn and length) and the calibration are remembered on this device.
  await page.reload();
  await expect(pageImage(page, 1)).toBeVisible({ timeout: 60_000 });
  await expect(zoomTo("Actual size")).toHaveAttribute("aria-pressed", "true");
  await zoomTo("Two pages").click();
  await expect(movable).toHaveCount(1);
  await grip.scrollIntoViewIfNeeded();
  await grip.click({ button: "right" });
  await expect(menu.getByRole("spinbutton", { name: "Rotate" })).toHaveValue("45");
  await expect(menu.getByRole("spinbutton", { name: "Length" })).toHaveValue("100");
  await menu.getByText("Calibrate for this screen").click();
  await expect(menu.getByRole("spinbutton", { name: "Scale" })).toHaveValue("110");
  await menu.getByRole("spinbutton", { name: "Scale" }).fill("100");
  await menu.getByRole("button", { name: "Close" }).click();
  await rulerToggle.click();
  await expect(movable).toHaveCount(0);
  await expect(rulerToggle).toHaveAttribute("aria-pressed", "false");

  // The text size and line spacing go up and down by a tenth of a point.
  area = await openTool(page, "Design", "Font");
  for (const name of ["Text size (points)", "Line spacing (points)"]) {
    const field = area.getByRole("spinbutton", { name });
    const before = Number(await field.inputValue());
    await field.press("ArrowUp");
    await expect(field).toHaveValue(String(Math.round((before + 0.1) * 10) / 10));
    await field.press("ArrowDown");
    await expect(field).toHaveValue(String(before));
  }
  await closeTool(area);

  // book-designer.md §6.6: the page number goes in one of four places, the running head in one of
  // two, never the same: putting the number at the top centre moves the head to the outer corner.
  // They're in *Page*, under the margins; *Page numbers* is no tool of its own.
  area = await openTool(page, "Design", "Page");
  await expect(area.getByRole("heading", { name: "Page numbers" })).toBeVisible();
  const numbersAt = area.getByRole("combobox", { name: "Page number" });
  const headAt = area.getByRole("combobox", { name: "Running head" });
  await expect(numbersAt.getByRole("option")).toHaveText([
    "Top, outer corner",
    "Top, centre",
    "Bottom, centre",
    "Bottom, outer corner",
  ]);
  await expect(headAt.getByRole("option")).toHaveText(["Top, centre"]);
  await numbersAt.selectOption({ label: "Top, centre" });
  await expect(headAt).toHaveValue("top-outer");
  await expect(headAt.getByRole("option")).toHaveText(["Top, outer corner"]);
  await page.screenshot(shot("build-editor-page-numbers"));
  await numbersAt.selectOption({ label: "Top, outer corner" });
  await headAt.selectOption({ label: "Top, centre" });
  await closeTool(area);

  // *Content* (book-designer.md §8): the books under their sections, each ticked, with a tick
  // for all of a section beside its name, which opens to its books. Ticks are settings: they show
  // after *Regenerate preview*.
  area = await openTool(page, "Content", "Books");
  const ot = area.getByRole("checkbox", { name: "All of Old Testament" });
  await expect(ot).toBeChecked();
  await area.getByRole("button", { name: "Show Old Testament" }).click();
  const genesis = area.getByRole("checkbox", { name: "Genesis" });
  await expect(genesis).toBeChecked();
  await genesis.uncheck();
  await expect(ot).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Regenerate preview" })).toBeVisible();
  await page.screenshot(shot("build-editor-content-books"));
  await genesis.check();
  await expect(ot).toBeChecked();
  await expect(page.getByRole("button", { name: "Regenerate preview" })).toBeHidden();
  await closeTool(area);
  // *Translator's notes*: each translation's, by book.
  area = await openTool(page, "Content", "Translator's notes");
  await expect(area.getByText(/Ticked items are printed/)).toBeVisible();
  await page.screenshot(shot("build-editor-content-notes"));
  await closeTool(area);

  // A change isn't applied by itself: *Regenerate preview* saves it as a checkpoint.
  area = await openTool(page, "Design", "Page");
  await area.getByRole("spinbutton", { name: "Top (mm)" }).fill("20");
  await closeTool(area);
  const regenerate = page.getByRole("button", { name: "Regenerate preview" });
  await expect(regenerate).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Quick", exact: true })).toBeDisabled();
  await page.screenshot(shot("build-editor-stale"));
  // *Export PDF*, a tool of its own after *History*, has *Arrange pages* with *Generate pages*, which
  // waits meanwhile.
  area = await openTool(page, "Export PDF", "Arrange pages", "Arrange pages", "Export tools");
  await expect(area.getByRole("button", { name: "Generate pages" })).toBeDisabled();
  await expect(
    area.getByText("Generating the pages of the whole book takes a few minutes."),
  ).toBeVisible();
  await closeTool(area);
  await regenerate.click();
  await expect(regenerate).toBeHidden();
  await expect(pageImage(page, 1)).toBeVisible({ timeout: 60_000 });

  // *History*: both checkpoints, the one in the preview marked; the other can be deleted.
  area = await openTool(page, null, "History");
  const points = area.locator(".checkpoints button");
  await expect(points).toHaveCount(2);
  await expect(points.first()).toHaveAttribute("aria-current", "true");
  await points.first().click();
  // The checkpoint's details: over the History modal on a phone.
  let details = page.getByRole("dialog").filter({ hasText: "Restore" });
  await expect(details.getByRole("button", { name: "Delete" })).toBeDisabled();
  await expect(details).toContainText("20 mm");
  await page.screenshot(shot("build-editor-checkpoint"));
  await details.getByRole("button", { name: "Close" }).click();
  await points.last().click();
  details = page.getByRole("dialog").filter({ hasText: "Restore" });
  await details.getByRole("button", { name: "Delete" }).click();
  const sure = page.getByRole("alertdialog", { name: "Delete this checkpoint?" });
  await sure.getByRole("button", { name: "Delete" }).click();
  await expect(points).toHaveCount(1);
  await closeTool(area);
  if (!builds) return;

  // *Generate pages* asks first, then the editor waits for the whole book.
  await openTool(page, "Export PDF", "Arrange pages", "Arrange pages", "Export tools");
  await page.getByRole("button", { name: "Generate pages" }).click();
  const ask = page.getByRole("dialog", { name: "Generate pages" });
  await expect(ask).toContainText("several minutes");
  await page.screenshot(shot("build-editor-build"));
  await ask.getByRole("button", { name: "Generate pages" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Generating your pages" })).toBeVisible();
  // No modal is left over the waiting spinner.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // It carries on when the page is left.
  await page.goto(editor);
  // The tools wait, disabled, until the whole book is built: once the editor has found the
  // build (they're enabled for a moment as it loads), until it's done.
  const generating = page.getByRole("status").filter({ hasText: "Generating your pages" });
  await expect(generating).toBeVisible();
  await expect(generating).toBeHidden({ timeout: 600_000 });
  // Built: *Export PDF* has *Arrange pages* and *Download*, which holds the PDFs.
  await openTool(page, "Export PDF", "Download", "Download", "Export tools");
  const results = page.locator(".build-results dd").first();
  await expect(page.locator(".build-results")).toBeVisible({ timeout: 600_000 });
  await expect(results).toHaveText(/^\d+$/);
  await expect(page.locator(".build-results")).toContainText("Inside margin as printed");
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await page.screenshot(shot("build-editor-built"));

  // A picture page is designed with elements, then taken out again before publishing.
  await designPicturePage(page);

  // The three PDFs are listed with their sizes, each with a download icon, *Publish* under them.
  // Downloading the print PDF lets it be published (the cover alone doesn't).
  const files = page.getByRole("list", { name: "Download PDF" });
  await expect(files.getByRole("listitem")).toHaveCount(3);
  await expect(files.getByRole("listitem")).toHaveText([
    // Each row's link is named for screen readers too, after its size.
    /^Cover \(\d+(\.\d)? [KM]B\)/,
    /^Print \(\d+(\.\d)? [KM]B\)/,
    /^Read \(\d+(\.\d)? [KM]B\)/,
  ]);
  await expect(page.getByRole("button", { name: "Download PDF" })).toHaveCount(0);
  const download = page.waitForEvent("download");
  await files.getByRole("link", { name: "Download the Print PDF" }).click();
  expect((await download).suggestedFilename()).toMatch(/-draft-print\.pdf$/);
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  await expect(publish).toBeEnabled({ timeout: 15_000 });

  // The declaration: *Publish* stays off until it's named and the box is ticked.
  await publish.click();
  const form = page.getByRole("dialog", { name: "Publish release" });
  const go = form.getByRole("button", { name: "Publish" });
  await expect(go).toBeDisabled();
  await form.getByRole("textbox", { name: "Publication name" }).fill("Christmas 2026");
  await expect(go).toBeDisabled();
  await form.getByRole("checkbox", { name: /lawful and true/ }).check();
  await page.screenshot(shot("build-editor-publish"));
  await go.click();

  // Published: its editor is locked, with its version and name, and its PDFs to download.
  await expect(page).toHaveURL(new RegExp(`${editor}$`));
  const published = page.locator(".published-release");
  await expect(published.getByRole("heading", { level: 2 })).toHaveText("#1 · Christmas 2026");
  await expect(published).toContainText(/\d+ pages/);
  await expect(tools).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rename" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Make a copy" })).toBeVisible();
  await page.screenshot(shot("published-release"));
  await published.getByRole("button", { name: "Download PDF" }).click();
  await expect(page.getByRole("dialog", { name: "Download PDF" }).getByRole("link")).toHaveText([
    "Cover",
    "Print",
    "Read",
  ]);
  await page
    .getByRole("dialog", { name: "Download PDF" })
    .getByRole("button", { name: "Close" })
    .click();
  // Its card on *Bible printing* says so.
  await page.goto("/bible-printing");
  await expect(page.locator(".release-card")).toContainText("#1 · Christmas 2026");

  // A published release is deleted with its PDFs, after saying so; the edition goes with it.
  await page.goto(editor);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Delete release" }).click();
  const deleting = page.getByRole("alertdialog", { name: "Delete this release?" });
  await expect(deleting).toContainText("It's published: its PDFs will be deleted too");
  await expect(deleting).toContainText("the edition goes with it");
  await page.screenshot(shot("published-release-delete"));
  await deleting.getByRole("button", { name: "Cancel" }).click();
});

/**
 * book-designer.md §3.3, designer.md §4, §9: on a built book, a leaf of pictures is added and its
 * first page designed in the designer widget from a template, with text added, changed, dragged,
 * nudged, deleted, and the delete undone and redone. The insert's second page is made a spread with its third (designer.md §5.1), and one page
 * again. Then the leaves are removed and the PDFs made again. For the wide layout.
 */
async function designPicturePage(page: Page): Promise<void> {
  await openTool(page, "Export PDF", "Arrange pages", "Arrange pages", "Export tools");
  await page.getByRole("button", { name: "Add pictures" }).click();
  const adding = page.getByRole("dialog", { name: "Add pictures" });
  // Two leaves: their second and third pages face, for a spread.
  await adding.getByRole("combobox", { name: /^Leaves/ }).selectOption("2");
  await adding.getByRole("button", { name: "Add", exact: true }).click();
  await expect(adding).toBeHidden();
  await page
    .getByRole("group", { name: "Pages" })
    .getByRole("button", { name: /^Page \d+$/ })
    .first()
    .click();

  const editor = page.locator(".page-editor");
  const canvas = editor.locator("st-designer-canvas");
  const controls = page.locator(".toolbox");
  await expect(canvas).toBeVisible();
  await expect(page.getByRole("heading", { name: "Page editor" })).toBeVisible();
  const saved = () =>
    page.waitForResponse(
      (r) =>
        /\/(arrangement|pages\/[^/]+\/\d+)$/.test(r.url()) &&
        r.request().method() === "PUT" &&
        r.ok(),
    );
  // The templates: a square card for each, under their heading (no *Image* or *Page design* one).
  const templates = controls.getByRole("region", { name: "Templates" });
  await expect(templates.getByRole("button")).toHaveText([
    "Title page",
    "Picture with caption",
    "Full-page picture",
    "Two pictures",
  ]);
  await expect(controls.getByRole("heading", { name: "Image" })).toHaveCount(0);
  let put = saved();
  await templates.getByRole("button", { name: "Title page" }).click();
  await put;
  await expect(canvas.getByRole("button", { name: /^Text \d/ })).toHaveCount(2);

  put = saved();
  await controls.getByRole("button", { name: "Caption", exact: true }).click();
  await put;
  // Typed in place (designer.md §7): pressed twice, it opens; Escape closes it, saved.
  // A quarter of the way across: clear of its pencil, at its middle (which takes a double click
  // too), and of the handles on its corners.
  const added = canvas.getByRole("button", { name: /^Text \d: Caption$/ });
  const addedBox = await added.boundingBox();
  if (!addedBox) throw new Error("no caption");
  await added.dblclick({ position: { x: addedBox.width / 4, y: addedBox.height / 2 } });
  const typing = canvas.getByRole("textbox", { name: "Text" });
  await expect(typing).toBeFocused();
  put = saved();
  await typing.fill("A map of the journeys");
  await typing.press("Escape");
  await put;
  await expect(typing).toHaveCount(0);
  // Its font size and alignment, from its pencil's menu.
  await canvas
    .getByRole("button", { name: /^Text options: Text \d: A map of the journeys/ })
    .click();
  await canvas.getByRole("menuitem", { name: "Font size and alignment" }).click();
  put = saved();
  await canvas
    .getByRole("group", { name: "Font size and alignment" })
    .getByRole("button", { name: "Left" })
    .click();
  await put;
  await page.keyboard.press("Escape");
  // Dragged by pointer, and nudged by the keyboard.
  // The layer itself, not its pencil ("Text options: …").
  const caption = canvas.getByRole("button", { name: /^Text \d: A map of the journeys/ });
  await caption.scrollIntoViewIfNeeded();
  const before = await caption.boundingBox();
  if (!before) throw new Error("no caption");
  put = saved();
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2, before.y - 60, { steps: 5 });
  await page.mouse.up();
  await put;
  expect((await caption.boundingBox())?.y).toBeLessThan(before.y);
  put = saved();
  await caption.press("ArrowDown");
  await put;
  await page.screenshot(shot("build-editor-page-design"));
  // A tablet's width, under 72rem: the toolbox is under the page.
  const wide = page.viewportSize();
  await page.setViewportSize({ width: 1000, height: 1300 });
  await expect(editor.locator("st-designer-toolbox")).toBeVisible();
  await page.screenshot(shot("build-editor-page-design-narrow"));
  if (wide) await page.setViewportSize(wide);
  await expect(editor.locator("st-designer-toolbox")).toHaveCount(0);

  // designer.md §7: the layers, front first, reordered by their handles (the keyboard, then a
  // drag), and deleted by their trash buttons at once, with no question: Undo puts them back.
  await controls.getByRole("tab", { name: "Layers" }).click();
  // The templates are in the *Elements* tab: hidden with it.
  await expect(controls.getByRole("region", { name: "Templates" })).toBeHidden();
  const rows = controls.locator(".row .item");
  await expect(rows.first()).toHaveText(/A map of the journeys/);
  put = saved();
  await controls
    .getByRole("button", { name: /^Move Text \d: A map of the journeys/ })
    .press("ArrowDown");
  await put;
  await expect(rows.nth(1)).toHaveText(/A map of the journeys/);
  await expect(controls.locator("st-designer-toolbox").getByRole("status")).toHaveText(
    /A map of the journeys: 2 of 3/,
  );
  const grip = controls.getByRole("button", { name: /^Move Text \d: A map of the journeys/ });
  const from = await grip.boundingBox();
  const top = await rows.first().boundingBox();
  if (!from || !top) throw new Error("no layer rows");
  put = saved();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, top.y - 4, { steps: 6 });
  await page.mouse.up();
  await put;
  await expect(rows.first()).toHaveText(/A map of the journeys/);
  await page.screenshot(shot("build-editor-page-layers"));

  put = saved();
  await controls.getByRole("button", { name: /^Delete Text \d: A map of the journeys/ }).click();
  await put;
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(caption).toHaveCount(0);
  // Undone and redone, each saved.
  put = saved();
  await controls.getByRole("button", { name: "Undo", exact: true }).click();
  await put;
  await expect(caption).toBeVisible();
  put = saved();
  await controls.getByRole("button", { name: "Redo", exact: true }).click();
  await put;
  await expect(caption).toHaveCount(0);
  await page.screenshot(shot("build-editor-page-designs"));

  // The insert's second page, a left-hand one, spread across it and the next.
  // The toolbox's *Arrange pages* closes the page (the editor has no button of its own for it).
  await openTool(page, "Export PDF", "Arrange pages", "Arrange pages", "Export tools");
  await expect(page.getByRole("heading", { name: "Arrange the pages" })).toBeVisible();
  // Once the arrangement has loaded again: the designed first page marked (its ✓ widens it, which
  // moves the pages after it). The leaves are at the front, so their second page is the book's 2nd.
  const insertPages = page.getByRole("group", { name: "Pages" }).getByRole("button");
  await expect(insertPages.first()).toHaveAttribute("data-designed", "");
  await insertPages.getByText("Page 2", { exact: true }).click();
  // The page chosen (its button, hidden now under the page editor).
  await expect(page.locator(".arrange-page").nth(1)).toHaveAttribute("aria-pressed", "true");
  // The page itself, inside the canvas element (which fills the column either way).
  const paper = canvas.locator(".page");
  const single = await paper.boundingBox();
  const spreading = page.waitForResponse(
    (r) => r.url().endsWith("/spread") && r.request().method() === "PUT" && r.ok(),
  );
  await controls.getByRole("button", { name: /^Spread across pages \d+ and \d+$/ }).click();
  await page
    // Not destructive here: the next page has no design of its own.
    .getByRole("dialog", { name: "Spread this design across two pages?" })
    .getByRole("button", { name: /^Spread across/ })
    .click();
  await spreading;
  await expect(controls.getByText(/This design spreads across pages/)).toBeVisible();
  // The canvas is two pages wide now, with the fold between them.
  await expect
    .poll(async () => (await paper.boundingBox())?.width ?? 0)
    .toBeGreaterThan((single?.width ?? 0) * 1.5);
  put = saved();
  await controls.getByRole("button", { name: "Heading", exact: true }).click();
  await put;
  await page.screenshot(shot("build-editor-page-spread"));
  // Emptied, it's still a spread, and the editor stays on it.
  await controls.getByRole("tab", { name: "Layers" }).click();
  put = saved();
  await controls.getByRole("button", { name: /^Delete Text \d/ }).click();
  await put;
  await expect(canvas.getByRole("button", { name: /^Text \d/ })).toHaveCount(0);
  await expect(controls.getByText(/This design spreads across pages/)).toBeVisible();
  await expect(controls.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
  const onePageAgain = page.waitForResponse(
    (r) => r.url().endsWith("/spread") && r.request().method() === "PUT" && r.ok(),
  );
  await controls.getByRole("button", { name: "Make it one page again" }).click();
  await page
    .getByRole("alertdialog", { name: "Make this spread one page again?" })
    .getByRole("button", { name: "Make it one page again" })
    .click();
  await onePageAgain;
  await expect(controls.getByText(/This design spreads across pages/)).toHaveCount(0);

  await openTool(page, "Export PDF", "Arrange pages", "Arrange pages", "Export tools");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  put = saved();
  await page
    .getByRole("alertdialog", { name: "Remove these picture leaves?" })
    .getByRole("button", { name: "Remove" })
    .click();
  await put;
  await openTool(page, "Export PDF", "Arrange pages", "Arrange pages", "Export tools");
  await page.getByRole("button", { name: "Generate pages" }).click();
  // The tools wait, disabled, while the PDFs are made again: tried until they're back.
  await expect(async () => {
    await openTool(page, "Export PDF", "Download", "Download", "Export tools");
  }).toPass({ timeout: 300_000 });
  await expect(page.getByRole("list", { name: "Download PDF" })).toBeVisible({ timeout: 300_000 });
}

test("designer.md §9: the page designs of the user's releases are listed for copying in", async ({
  page,
}) => {
  await signUp(page);
  const listed = await page.request.get("/api/page-designs");
  expect(listed.ok()).toBe(true);
  expect(await listed.json()).toEqual({ releases: [] });
});

/**
 * Opens a build editor tool and gives where its fields are: on a wide screen its tab (and its
 * group's) in the toolbox; under 72rem (the phone) its item in the *Tools* menu, in a modal.
 */
async function openTool(
  page: Page,
  group: string | null,
  name: string,
  /** The panel's title, when it isn't the tool's name. */
  title = name,
  /** The group's second row, when it isn't named `{group} tools`. */
  toolbar = `${group} tools`,
): Promise<Locator> {
  if (test.info().project.name === "phone") {
    await page.getByRole("button", { name: "Tools", exact: true }).click();
    await page.locator(".tools-menu-panel").getByRole("button", { name, exact: true }).click();
    const modal = page.getByRole("dialog", { name: title, exact: true });
    await expect(modal).toBeVisible();
    return modal;
  }
  const tools = page.getByRole("toolbar", { name: "Tools", exact: true });
  await tools.getByRole("button", { name: group ?? name, exact: true }).click();
  if (group)
    await page
      .getByRole("toolbar", { name: toolbar })
      .getByRole("button", { name, exact: true })
      .click();
  return page.locator(".toolbox");
}

/**
 * Closes a tool opened in a modal with *Done*, or × for *Export PDF*, which has its own buttons
 * instead; a toolbox tab stays as it is.
 */
async function closeTool(area: Locator): Promise<void> {
  if (test.info().project.name !== "phone") return;
  const downloads =
    (await area.getAttribute("aria-label")) === "Export PDF" ||
    (await area.getByRole("heading", { name: "Download", exact: true }).count()) > 0;
  if (downloads) {
    await expect(area.getByRole("button", { name: "Done" })).toHaveCount(0);
    await area.getByRole("button", { name: "Close" }).click();
  } else await area.getByRole("button", { name: "Done" }).click();
  await expect(area).toBeHidden();
}
