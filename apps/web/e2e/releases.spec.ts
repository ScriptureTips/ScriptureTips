// cspell:ignore licence spinbutton millimetres colours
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
async function firstRelease(page: Page, binding = "perfect"): Promise<string> {
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("Printed Words");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("Print");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-kjv");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/print$/, { timeout: 15_000 });
  const added = await page.request.post("/api/editions", {
    data: {
      compilation: "print",
      title: "Family Bible",
      binding,
      page: { width: 152, height: 229 },
    },
  });
  expect(added.ok()).toBe(true);
  const { edition, release } = await added.json();
  return `/bible-printing/${edition.id}/releases/${release.id}`;
}

/** The preview in the main column: the editor opens on the workspace (*Arrange pages*). */
async function showPreview(page: Page): Promise<void> {
  await closeTool(await openTool(page, "Page"));
}

/** The preview's "Making the preview" states, while one is being made. */
const making = (page: Page) => page.getByRole("status", { name: "Making the preview" });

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
  await showPreview(page);
  const area = await openTool(page, "Page");
  await wake(area, "Margins");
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

test("book-designer.md §8: the editor's changes are undone and redone, a new preview clearing none", async ({
  page,
}) => {
  // A phone's tools open in a modal, whose fields keep their own undo.
  test.skip(test.info().project.name === "phone", "the tools are modals on a phone");
  test.setTimeout(120_000);
  await signUp(page);
  await page.goto(await firstRelease(page));
  await showPreview(page);
  const history = page.locator(".build-history");
  const undo = history.getByRole("button", { name: "Undo", exact: true });
  const redo = history.getByRole("button", { name: "Redo", exact: true });
  // Undo and redo are there only when there is something to move (the owner, 2026-12-11).
  await expect(undo).toHaveCount(0);
  let area = await openTool(page, "Page");
  await wake(area, "Margins");
  const top = area.getByRole("spinbutton", { name: "Top (mm)" });
  const was = await top.inputValue();
  // Typed in one go: one step, undone by Ctrl+Z in the field itself.
  await top.fill("");
  await top.pressSequentially("25");
  await expect(undo).toBeEnabled();
  await top.press("Control+z");
  await expect(top).toHaveValue(was);
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect(top).toHaveValue("25");
  // A choice from a list is a step too, undone by the button. (The page number's place: the font
  // list has one font only.)
  area = await openTool(page, "Font");
  await wake(area, "Page numbers");
  const numbersAt = area.getByRole("combobox", { name: "Page number" });
  const numbersWas = await numbersAt.inputValue();
  const other = await numbersAt
    .locator("option")
    .evaluateAll(
      (options, now) => (options as HTMLOptionElement[]).find((o) => o.value !== now)?.value ?? now,
      numbersWas,
    );
  expect(other).not.toBe(numbersWas);
  await numbersAt.selectOption(other);
  await undo.click();
  await expect(numbersAt).toHaveValue(numbersWas);
  area = await openTool(page, "Page");
  await wake(area, "Margins");
  await expect(top).toHaveValue("25");
  // Made into a preview, the steps stay: one stack for the session (the owner, 2026-12-10).
  await page.getByRole("button", { name: "Regenerate preview" }).click();
  await expect(page.getByRole("button", { name: "Regenerate preview" })).toBeHidden();
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(top).toHaveValue(was);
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

  // A new edition's first release, in its build editor: on its workspace, with nothing generated
  // until asked (the owner's design, 2026-12-11).
  await page.goto(editor);
  await expect(page.getByText("It may take a few minutes.")).toBeVisible({ timeout: 60_000 });
  // The accordion opens on *Arrange*, before any other tool has been looked at.
  if (test.info().project.name !== "phone")
    await expect(
      page.locator(".toolbox-accordion").getByRole("button", { name: "Arrange", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");
  await showPreview(page);
  const trail = page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("listitem");
  await expect(trail).toHaveText(["Home", "Bible printing", "Family Bible"]);
  await expectEditionLayout(page);
  // It has no name of its own yet.
  await expect(page.locator(".edition-subtitle")).toHaveCount(0);
  const tools = page.locator(".toolbox-accordion");
  if (narrow) {
    // Under 72rem the tools are a burger menu in the preview's header, two levels deep.
    await expect(tools).toBeHidden();
    await page.getByRole("button", { name: "Tools", exact: true }).click();
    const menu = page.locator(".tools-menu-panel");
    await expect(menu.getByRole("group")).toHaveCount(4);
    await expect(menu.getByRole("button")).toHaveText([
      "Font",
      "Page",
      "Paper",
      "Books",
      "Annotations",
      "Translator's notes",
      "Notes on this page",
      "Arrange",
      "Download",
    ]);
    await page.screenshot(shot("build-editor-tools-menu"));
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  } else {
    // An accordion: a heading for each group, its tools under it. It opens on *Arrange pages*.
    await expect(tools.getByRole("heading", { level: 3 })).toHaveText([
      "Design",
      "Content",
      "Arrange",
      "Compile",
    ]);
  }
  // The page size is at the top of *Page*: a common size fills in the width and
  // height; they're typed in only for a custom size.
  let area = await openTool(page, "Page");
  if (!narrow) await expect(page.getByRole("region", { name: "Page", exact: true })).toBeVisible();
  // book-designer.md §8: each section at rest is a summary of its settings, woken to its fields.
  const sizeSection = area.getByRole("button", { name: "Page size", exact: true });
  await expect(sizeSection).toHaveAttribute("aria-expanded", "false");
  await expect(sizeSection).toHaveAccessibleDescription("6 × 9 in (152 × 229 mm)");
  await expect(
    area.getByRole("button", { name: "Margins", exact: true }),
  ).toHaveAccessibleDescription(/Top \d+ mm, bottom \d+ mm, inside \d+ mm, outside \d+ mm/);
  await expect(area.getByRole("combobox", { name: "Page size" })).toHaveCount(0);
  await page.screenshot(shot("build-editor-at-rest"));
  await wake(area, "Page size");
  const sizes = area.getByRole("combobox", { name: "Page size" });
  await expect(sizes).toBeFocused();
  const width = area.getByRole("spinbutton", { name: "Width (mm)" });
  await expect(sizes).toHaveValue("152x229");
  await expect(width).not.toBeEditable();
  await sizes.selectOption("custom");
  await expect(width).toBeEditable();
  await sizes.selectOption("152x229");
  await expect(width).not.toBeEditable();
  await expect(width).toHaveValue("152");
  // Waking another puts this one to rest again.
  await wake(area, "Margins");
  await expect(sizeSection).toHaveAttribute("aria-expanded", "false");
  await expect(sizes).toHaveCount(0);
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
  // The last pages stay on show while the next preview is made: wait for Ruth's.
  await expect(making(page)).toHaveCount(0, { timeout: 120_000 });
  await expect(pageImage(page, 1)).toBeVisible();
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
  // It reopens on the workspace: the preview is under the tools that show it.
  await showPreview(page);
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
  await showPreview(page);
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
  area = await openTool(page, "Font");
  await wake(area, "Font");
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
  // They're in *Font*, under the type (the owner's place for them, 2026-12-08).
  area = await openTool(page, "Font");
  await expect(
    area.getByRole("button", { name: "Page numbers", exact: true }),
  ).toHaveAccessibleDescription(/Page number: .+ Running head: .+/);
  await wake(area, "Page numbers");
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

  // Quick mode off: from here a change waits for *Regenerate preview* (quick mode makes it at once).
  await page.getByRole("checkbox", { name: "Quick", exact: true }).uncheck();
  await expect(making(page)).toHaveCount(0, { timeout: 120_000 });
  await expect(pageImage(page, 1)).toBeVisible();

  // *Content* (book-designer.md §8): the books under their sections, each ticked, with a tick
  // for all of a section beside its name, which opens to its books. Ticks are settings: they show
  // after *Regenerate preview*.
  area = await openTool(page, "Books");
  // Under it, what's printed: its books, their chapters and words.
  await expect(area.locator(".content-size")).toHaveText(
    /^\d+ books, [\d,]+ chapters, [\d,]+ words$/,
  );
  const ot = area.getByRole("checkbox", { name: "All of Old Testament" });
  await expect(ot).toBeChecked();
  // The Old and New Testaments are open to begin with; closed, a section stays so on this device.
  const showOt = area.getByRole("button", { name: "Show Old Testament" });
  await expect(showOt).toHaveAttribute("aria-expanded", "true");
  await expect(area.getByRole("button", { name: "Show New Testament" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await showOt.click();
  await expect(showOt).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  area = await openTool(page, "Books");
  await expect(showOt).toHaveAttribute("aria-expanded", "false");
  await showOt.click();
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
  // *Translator's notes*: each translation's, by book, headed by their words.
  area = await openTool(page, "Translator's notes");
  await expect(area.locator(".content-size")).toHaveText(/^[\d,]+ words?$/);
  await page.screenshot(shot("build-editor-content-notes"));
  await closeTool(area);

  // A change isn't applied by itself: *Regenerate preview* saves it on the release.
  area = await openTool(page, "Page");
  await wake(area, "Margins");
  await area.getByRole("spinbutton", { name: "Top (mm)" }).fill("20");
  await closeTool(area);
  // The preview's state says so (the owner's design, 2026-12-08).
  const regenerate = page.getByRole("button", { name: "Regenerate preview" });
  await expect(regenerate).toBeVisible();
  await expect(regenerate).toHaveAttribute("title", /needs to be rebuilt/);
  // The pages are faded, but still turned (the owner, 2026-12-08).
  await expect(page.locator(".preview-over.stale")).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: "Quick", exact: true })).toBeDisabled();
  await page.screenshot(shot("build-editor-stale"));
  // *Arrange*, a tool of its own after *Content*, has *Arrange pages*, whose pages are generated
  // from the preview's state once the preview is made (the owner's design, 2026-12-08).
  area = await openTool(page, "Arrange pages");
  await expect(page.getByRole("button", { name: "Generate pages" })).toHaveCount(0);
  await closeTool(area);
  await regenerate.click();
  await expect(regenerate).toBeHidden();
  // Made, with *Arrange pages* still open: no pages to arrange yet, so it offers to generate them.
  await expect(
    page.locator(".build-start").getByRole("button", { name: "Generate pages" }),
  ).toBeVisible();

  // The button to generate them shows on every tool while they're pending (the owner, 2026-12-10).
  area = await openTool(page, "Page");
  const elsewhere = test.info().project.name === "phone" ? area : page.locator(".toolbox-head");
  await expect(elsewhere.getByRole("button", { name: "Generate pages" })).toBeVisible();
  await closeTool(area);
  if (!builds) return;

  // *Generate pages* asks first, then the editor waits for the whole book.
  await generatePages(page);
  const ask = page.getByRole("dialog", { name: "Generate pages" });
  await expect(ask).toContainText("several minutes");
  await expect(ask.getByRole("button", { name: "About generating pages" })).toBeVisible();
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
  // Built: *Compile* has *Download*, which holds the PDFs.
  await openTool(page, "Download");
  // The PDFs are made when they're asked for (the owner, 2026-12-12): with no arrangement saved
  // there's nothing to make, and they're there; otherwise the tool offers to make them.
  const make = page.getByRole("button", { name: "Make the PDFs" });
  await expect(make.or(page.locator(".build-results"))).toBeVisible({ timeout: 600_000 });
  if (await make.isVisible()) await make.click();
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
  await page.getByRole("button", { name: "Release actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Rename" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Make a copy" })).toBeVisible();
  await page.keyboard.press("Escape");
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
  await page.getByRole("button", { name: "Release actions" }).click();
  await page.getByRole("menuitem", { name: "Delete release" }).click();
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
  await openTool(page, "Arrange pages");
  // A perfect-bound book's workspace lists its books with a + between them; choosing one flips
  // through it, with a + on its pages to insert leaves there (the owner's design, 2026-12-11).
  const books = page.getByRole("region", { name: "Books" });
  await expect(books.getByRole("button", { name: /^Add pictures/ }).first()).toBeVisible();
  await page.screenshot(shot("workspace-books"));
  await books
    .getByRole("button", { name: /^Flip through/ })
    .first()
    .click();
  await expect(page.getByRole("button", { name: "Insert leaves here" }).first()).toBeAttached();
  // The header's arrows turn the pages; *Arrange pages* again goes back (the owner, 2026-12-11).
  await expect(page.getByRole("button", { name: "Previous page" })).toBeDisabled();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("button", { name: "Previous page" })).toBeEnabled();
  // *Flip through* is a tool while flipping, listing the books to jump to.
  const jumps = page.getByRole("list", { name: "Books" });
  await jumps.getByRole("button").last().click();
  await expect(jumps.getByRole("button").last()).toHaveAttribute("aria-current", "true");
  await openTool(page, "Arrange pages");
  await expect(jumps).toBeHidden();
  // The + before the first book.
  await books
    .getByRole("button", { name: /^Add pictures before/ })
    .first()
    .click();
  const adding = page.getByRole("dialog", { name: "Add pictures" });
  // Two leaves: their second and third pages face, for a spread.
  await adding.getByRole("spinbutton", { name: /^Leaves/ }).fill("2");
  await adding.getByRole("button", { name: "Add", exact: true }).click();
  await expect(adding).toBeHidden();
  // A picture page is opened from the workspace; *Image*, its design's tool, is there while it is.
  await page.locator(".shelf-page").first().click();
  if (test.info().project.name !== "phone")
    await expect(
      page.locator(".toolbox-accordion").getByRole("region", { name: "Image", exact: true }),
    ).toBeVisible();

  const editor = page.locator(".page-editor");
  const canvas = editor.locator("st-designer-canvas");
  // The design tool's box: its pieces are the designer toolbox's, slotted in.
  const controls = page.getByRole("region", { name: "Image", exact: true });
  // Undo and redo are the build editor's (`history: "host"`), above the page editor.
  const history = page.locator(".build-history");
  await expect(canvas).toBeVisible();
  await expect(page.getByRole("region", { name: "Page editor" })).toBeVisible();
  // Previous and Next turn the book's pages: this leaf's front is its first.
  await expect(page.getByRole("button", { name: "Previous page" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Next page" })).toBeEnabled();
  const saved = () =>
    page.waitForResponse(
      (r) =>
        /\/(arrangement|pages\/[^/]+\/\d+)$/.test(r.url()) &&
        r.request().method() === "PUT" &&
        r.ok(),
    );
  // The templates: a square card for each, under their heading (no *Image* or *Page design* one).
  const templates = page.locator(".page-templates");
  await expect(templates.getByRole("button")).toHaveText([
    "Title page",
    "Picture with caption",
    "Full-page picture",
    "Two pictures",
  ]);
  // The panel is named by its tool, with no heading (the owner's design, 2026-12-08).
  await expect(controls.getByRole("heading", { name: "Image" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Image", exact: true })).toBeVisible();
  let put = saved();
  await templates.getByRole("button", { name: "Title page" }).click();
  await put;
  await expect(canvas.getByRole("button", { name: /^Text \d/ })).toHaveCount(2);

  put = saved();
  await controls.getByRole("button", { name: "Caption", exact: true }).click();
  await put;
  // Typed in place (designer.md §7): pressed twice, it opens; Escape closes it, saved.
  // A quarter of the way across: clear of its pencil, at its middle (which takes a double click
  // too), and of the handles on its corners. Chosen, its outline takes the presses (forced: it's
  // over the layer).
  const added = canvas.getByRole("button", { name: /^Text \d: Caption$/ });
  const addedBox = await added.boundingBox();
  if (!addedBox) throw new Error("no caption");
  await added.dblclick({
    position: { x: addedBox.width / 4, y: addedBox.height / 2 },
    force: true,
  });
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
  // designer.md §7: Ctrl and a press adds another layer to those chosen, and a drag of either
  // moves both, as one step (one save).
  const title = canvas.getByRole("button", { name: /^Text \d/ }).first();
  await title.click({ position: { x: 60, y: 10 }, modifiers: ["ControlOrMeta"], force: true });
  await expect(title).toHaveAttribute("aria-pressed", "true");
  await expect(caption).toHaveAttribute("aria-pressed", "true");
  await expect(canvas.locator(".handle")).toHaveCount(0);
  const both = [await title.boundingBox(), await caption.boundingBox()];
  const grab = both[1];
  if (!both[0] || !grab) throw new Error("no layers");
  put = saved();
  await page.mouse.move(grab.x + grab.width / 4, grab.y + grab.height / 2);
  await page.mouse.down();
  await page.mouse.move(grab.x + grab.width / 4 + 20, grab.y + grab.height / 2 + 30, {
    steps: 5,
  });
  await page.mouse.up();
  await put;
  expect((await title.boundingBox())?.y).toBeGreaterThan(both[0].y + 20);
  expect((await caption.boundingBox())?.y).toBeGreaterThan(grab.y + 20);
  // designer.md §7: the *Align* tab lines them up, as one step (one save).
  await controls.getByRole("tab", { name: "Align" }).click();
  await controls.getByRole("radio", { name: "Individually" }).check();
  put = saved();
  await controls.getByRole("button", { name: "Left edges" }).click();
  await put;
  const lined = [await title.boundingBox(), await caption.boundingBox()];
  expect(Math.abs((lined[0]?.x ?? 0) - (lined[1]?.x ?? 1))).toBeLessThan(2);
  await page.screenshot(shot("build-editor-page-align"));
  await controls.getByRole("tab", { name: "Elements" }).click();
  // Back where they were, and the caption chosen alone again: Undo twice, then a press on it.
  for (let step = 0; step < 2; step++) {
    put = saved();
    await history.getByRole("button", { name: "Undo", exact: true }).click();
    await put;
  }
  await caption.click({ position: { x: 20, y: 10 }, force: true });
  await expect(title).toHaveAttribute("aria-pressed", "false");
  await expect(caption).toHaveAttribute("aria-pressed", "true");
  // The grid (the footer under the page): 10 mm from the bleed's edges, then 20 mm, then off.
  const gridButton = editor.getByRole("button", { name: "Grid" });
  await gridButton.click();
  await expect(canvas.locator('.grid-line[data-axis="x"]').first()).toBeAttached();
  const across = await canvas.locator('.grid-line[data-axis="x"]').count();
  await editor.getByRole("spinbutton", { name: "Grid size" }).fill("20");
  await expect.poll(() => canvas.locator('.grid-line[data-axis="x"]').count()).toBeLessThan(across);
  // Snapping on and off again (a drag snaps to the grid and the other elements while it's on).
  const snap = editor.getByRole("button", { name: "Snap" });
  await snap.click();
  await expect(snap).toHaveAttribute("aria-pressed", "true");
  await page.screenshot(shot("build-editor-page-grid"));
  await snap.click();
  await expect(snap).toHaveAttribute("aria-pressed", "false");
  await gridButton.click();
  await expect(canvas.locator(".grid-line")).toHaveCount(0);
  await page.screenshot(shot("build-editor-page-design"));
  // A tablet's width, under 72rem: the toolbox is under the page.
  const wide = page.viewportSize();
  await page.setViewportSize({ width: 1000, height: 1300 });
  await expect(editor.locator("st-designer-toolbox")).toBeVisible();
  await page.screenshot(shot("build-editor-page-design-narrow"));
  if (wide) await page.setViewportSize(wide);
  await expect(editor.locator("st-designer-toolbox")).toHaveCount(0);

  // designer.md §3: a border, its style and thickness, and a see-through background, from the
  // button at its middle (hovered off its middle, where the button is, and clear of the corners;
  // forced, as its outline is over it).
  put = saved();
  await controls.getByRole("button", { name: "Border", exact: true }).click();
  await put;
  const frame = canvas.getByRole("button", { name: /^Border \d: Line$/ });
  await frame.hover({ position: { x: 40, y: 40 }, force: true });
  await canvas.getByRole("button", { name: /^Border options: Border \d: Line/ }).click();
  await canvas.getByRole("menuitem", { name: "Border style" }).click();
  const styles = canvas.getByRole("group", { name: "Border style" });
  put = saved();
  await styles.getByRole("button", { name: "Certificate" }).click();
  await put;
  await expect(styles.getByRole("button", { name: "Certificate" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  put = saved();
  await styles.getByRole("spinbutton", { name: "Thickness (pt)" }).fill("2");
  await styles.getByRole("spinbutton", { name: "Thickness (pt)" }).press("Enter");
  await put;
  await page.keyboard.press("Escape");
  const certificate = canvas.getByRole("button", { name: /^Border \d: Certificate$/ });
  await certificate.hover({ position: { x: 40, y: 40 }, force: true });
  await canvas.getByRole("button", { name: /^Border options: Border \d: Certificate/ }).click();
  await canvas.getByRole("menuitem", { name: "Colours" }).click();
  const colors = canvas.getByRole("group", { name: "Colours" });
  const none = colors.getByRole("button", { name: "No background" });
  await expect(none).toHaveAttribute("aria-pressed", "true");
  put = saved();
  await none.click();
  await put;
  put = saved();
  await colors.getByRole("spinbutton", { name: "Background opacity (%)" }).fill("60");
  await colors.getByRole("spinbutton", { name: "Background opacity (%)" }).press("Enter");
  await put;
  await page.screenshot(shot("build-editor-page-border"));
  await page.keyboard.press("Escape");
  await controls.getByRole("tab", { name: "Layers" }).click();
  put = saved();
  await controls.getByRole("button", { name: /^Delete Border \d: Certificate/ }).click();
  await put;
  await controls.getByRole("tab", { name: "Elements" }).click();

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
  await history.getByRole("button", { name: "Undo", exact: true }).click();
  await put;
  await expect(caption).toBeVisible();
  put = saved();
  await history.getByRole("button", { name: "Redo", exact: true }).click();
  await put;
  await expect(caption).toHaveCount(0);
  await page.screenshot(shot("build-editor-page-designs"));

  // The insert's second page, a left-hand one, spread across it and the next.
  // The toolbox's *Arrange pages* closes the page (the editor has no button of its own for it).
  await openTool(page, "Arrange pages");
  // The workspace has no title: the tab says what it is (the owner, 2026-12-12).
  await expect(page.locator(".arrange-body")).toBeVisible();
  // Once the arrangement has loaded again: the designed first page marked (its ✓ widens it, which
  // moves the pages after it). The leaves are at the front, so their second page is the book's 2nd.
  const insertPages = page.locator(".shelf-page");
  await expect(insertPages.first()).toHaveAttribute("data-designed", "");
  await insertPages.nth(1).click();
  // The page editor opens on it.
  await expect(page.getByRole("region", { name: "Page editor" })).toBeVisible();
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
  // The bleed closed up: the two pages as they meet, under the canvas.
  const touching = page.getByRole("button", { name: "Trim off" });
  await touching.click();
  await expect(page.getByRole("img", { name: /^How pages \d+ and \d+ meet/ })).toBeVisible();
  await page.screenshot(shot("build-editor-pages-touching"));
  await touching.click();
  await expect(touching).toHaveAttribute("aria-pressed", "false");
  // No sheet paper is chosen, so there's no sheet to show.
  await expect(page.getByRole("button", { name: "Full sheet" })).toBeDisabled();
  // Emptied, it's still a spread, and the editor stays on it.
  await controls.getByRole("tab", { name: "Layers" }).click();
  put = saved();
  await controls.getByRole("button", { name: /^Delete Text \d/ }).click();
  await put;
  await expect(canvas.getByRole("button", { name: /^Text \d/ })).toHaveCount(0);
  await expect(controls.getByText(/This design spreads across pages/)).toBeVisible();
  await expect(history.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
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

  // A build pending (book-designer.md §8, the owner, 2026-12-10): the picture pages, the page
  // editor, the arrangement and the PDFs stay in view, faded and read-only, with the button to
  // generate the pages on every tool; Undo steps back instead.
  const design = await openTool(page, "Page");
  await wake(design, "Margins");
  const margin = design.getByRole("spinbutton", { name: "Top (mm)" });
  const marginWas = await margin.inputValue();
  await margin.fill("21");
  await page.getByRole("button", { name: "Regenerate preview" }).click();
  const generate = page.locator(".toolbox-head").getByRole("button", { name: "Generate pages" });
  await expect(generate).toBeVisible({ timeout: 60_000 });
  await closeTool(design);
  await openTool(page, "Arrange pages");
  // The workspace has it in a card of its own, with the reason (the owner, 2026-12-12).
  const rebuild = page.locator(".arrange-over");
  await expect(rebuild).toContainText("need to be generated again");
  await expect(rebuild.getByRole("button", { name: "Generate pages" })).toBeVisible();
  const pendingList = page.locator(".arrange-body[data-pending]");
  await expect(pendingList).toBeVisible();
  await page.screenshot(shot("build-editor-pending"));
  await openTool(page, "Download");
  await expect(page.locator(".build-actions[data-pending]")).toHaveAttribute("inert", "");
  // Undone, the settings are those the pages were generated with: nothing is pending, read-only.
  // (The PDFs are made again from the Download tool, when they're asked for.)
  await history.getByRole("button", { name: "Undo", exact: true }).click();
  // The undone settings are saved by the preview, on the workspace's other view.
  await showPreview(page);
  await page.getByRole("button", { name: "Regenerate preview" }).click();
  await expect(page.locator("[data-pending]")).toHaveCount(0, { timeout: 60_000 });
  const check = await openTool(page, "Page");
  await wake(check, "Margins");
  await expect(check.getByRole("spinbutton", { name: "Top (mm)" })).toHaveValue(marginWas);
  await closeTool(check);

  await openTool(page, "Arrange pages");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  put = saved();
  await page
    .getByRole("alertdialog", { name: "Remove these picture leaves?" })
    .getByRole("button", { name: "Remove" })
    .click();
  await put;
  // Nothing offers to generate pages for a change to the arrangement (the owner, 2026-12-12): the
  // PDFs are made at the download.
  await expect(page.locator(".arrange-over")).toHaveCount(0);
  await expect(async () => {
    await openTool(page, "Download");
  }).toPass({ timeout: 300_000 });
  await page.getByRole("button", { name: "Make the PDFs" }).click();
  // The tools wait, disabled, while the PDFs are made: tried until they're back.
  await expect(async () => {
    await openTool(page, "Download");
  }).toPass({ timeout: 300_000 });
  await expect(page.getByRole("list", { name: "Download PDF" })).toBeVisible({ timeout: 300_000 });
}

/** Each tool's group in the accordion. */
const GROUP_OF: Record<string, string> = {
  Books: "Content",
  Annotations: "Content",
  "Translator's notes": "Content",
  "Notes on this page": "Content",
  Page: "Design",
  Font: "Design",
  Paper: "Design",
  "Arrange pages": "Arrange",
  "Flip through": "Arrange",
  Image: "Arrange",
  Download: "Compile",
};

/**
 * Opens a build editor tool and gives where its fields are: on a wide screen its item in the
 * toolbox's accordion; under 72rem (the phone) its item in the *Tools* menu, in a modal.
 */
async function openTool(page: Page, name: string, title = name): Promise<Locator> {
  const phone = test.info().project.name === "phone";
  // *Arrange* has no tools under it: pressing it shows the workspace.
  if (name === "Arrange pages") {
    if (phone) await page.getByRole("button", { name: "Tools", exact: true }).click();
    await page
      .locator(phone ? ".tools-menu-panel" : ".toolbox-accordion")
      .getByRole("button", { name: "Arrange", exact: true })
      .click();
    return page.locator(".edition-main");
  }
  if (phone) {
    await page.getByRole("button", { name: "Tools", exact: true }).click();
    await page.locator(".tools-menu-panel").getByRole("button", { name, exact: true }).click();
    const modal = page.getByRole("dialog", { name: title, exact: true });
    await expect(modal).toBeVisible();
    return modal;
  }
  const accordion = page.locator(".toolbox-accordion");
  const group = accordion.getByRole("button", { name: GROUP_OF[name], exact: true });
  // One group is open at a time.
  if ((await group.getAttribute("aria-expanded")) !== "true") await group.click();
  // The tool's own button: a section inside it can be named the same (*Font*).
  const item = accordion
    .locator("button.accordion-tool")
    .and(accordion.getByRole("button", { name, exact: true }));
  // Pressing the open one would close it.
  if ((await item.getAttribute("aria-expanded")) !== "true") await item.click();
  return page.locator(".collapse[data-open] > div > .toolbox");
}

/**
 * Opens *Arrange pages* and presses the preview's state to generate the pages (the owner's design,
 * 2026-12-08): at the right of the toolbox's tabs, or at the top of the tool's modal on a phone.
 */
async function generatePages(page: Page): Promise<void> {
  const area = await openTool(page, "Arrange pages");
  const at = test.info().project.name === "phone" ? page : page.locator(".toolbox-head");
  const generate = at.getByRole("button", { name: "Generate pages" });
  await expect(generate).toHaveAttribute("title", /need to be generated/);
  await generate.click();
}

/**
 * Wakes a settings section from its summary to its fields (`RestingSection`, the owner's
 * convention, 2026-12-08); one already awake stays so.
 */
async function wake(area: Locator, name: string): Promise<void> {
  const section = area.getByRole("button", { name, exact: true });
  if ((await section.getAttribute("aria-expanded")) !== "true") await section.click();
  await expect(section).toHaveAttribute("aria-expanded", "true");
}

/**
 * Closes a tool opened in a modal with *Done*, or × for *Download*, which has its own buttons
 * instead; a toolbox tab stays as it is.
 */
async function closeTool(area: Locator): Promise<void> {
  if (test.info().project.name !== "phone") return;
  // The workspace isn't a modal.
  if ((await area.evaluate((e) => e.tagName)) !== "DIALOG") return;
  const downloads =
    (await area.getAttribute("aria-label")) === "Download" ||
    (await area.getByRole("heading", { name: "Download", exact: true }).count()) > 0;
  if (downloads) {
    await expect(area.getByRole("button", { name: "Done" })).toHaveCount(0);
    await area.getByRole("button", { name: "Close" }).click();
  } else await area.getByRole("button", { name: "Done" }).click();
  await expect(area).toBeHidden();
}

test("book-designer.md §8: the user's collections are listed with the release's, imported when one is ticked", async ({
  page,
}) => {
  test.skip(test.info().project.name === "phone", "the tools are modals on a phone");
  test.setTimeout(120_000);
  await signUp(page);
  const editor = await firstRelease(page);
  const made = await page.request.post("/api/collections", { data: { title: "Trumpets" } });
  expect(made.ok()).toBe(true);
  const collection = (await made.json()).id as string;
  const note = await page.request.post("/api/annotations", {
    data: { source: "Joel.2.1", body: "Blow the trumpet in Zion", collections: [collection] },
  });
  expect(note.ok()).toBe(true);
  await page.goto(editor);
  await showPreview(page);
  const area = await openTool(page, "Annotations");
  await expect(area.locator(".content-size")).toBeAttached();
  await expect(area.locator(".content-size")).toHaveText("0 words");
  // Not in the release yet: listed, unticked, with no *Import* button.
  const all = area.getByRole("checkbox", { name: "All of Trumpets" });
  await expect(all).not.toBeChecked();
  await expect(area.getByRole("button", { name: /Import/ })).toHaveCount(0);
  // Ticked, it's imported and printed: its words are counted.
  await all.click();
  await expect(all).toBeChecked({ timeout: 15_000 });
  await expect(area.locator(".content-size")).toHaveText("5 words");
  await expect(page.getByRole("button", { name: "Regenerate preview" })).toBeVisible();
  // Undone, it stays in the release, ticked off.
  await page.locator(".build-history").getByRole("button", { name: "Undo", exact: true }).click();
  await expect(all).not.toBeChecked();
  await expect(area.locator(".content-size")).toHaveText("0 words");
  const release = editor.split("/").at(-1);
  const content = await (await page.request.get(`/api/releases/${release}/content`)).json();
  expect(content.collections.map((c: { key: string }) => c.key)).toContain(collection);
});

test("book-designer.md §8: the binding, booklets and paper rest as summaries, the sheet paper under the page size", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signUp(page);
  // A saddle stitch is chosen when the release is made, and stays.
  await page.goto(await firstRelease(page, "saddle"));
  let area = await openTool(page, "Paper");
  const binding = area.getByRole("button", { name: "Binding", exact: true });
  await expect(
    area.getByRole("button", { name: "Paper thickness", exact: true }),
  ).toHaveAccessibleDescription(/mm a page/);
  // Its booklets are with its binding.
  await wake(area, "Binding");
  await expect(area.getByRole("combobox", { name: "Binding" })).toBeDisabled();
  await expect(area.getByRole("spinbutton", { name: "Sheets per booklet" })).toBeVisible();
  await binding.click();
  await expect(binding).toHaveAccessibleDescription(
    /Saddle-stitched.*sheets?, \d+ pages, [\d.]+ mm thick/,
  );
  await closeTool(area);
  area = await openTool(page, "Paper");
  const sizes = area.locator(".rest-section .rest-title");
  await expect(sizes.nth(0)).toHaveText("Sheet paper");
  await expect(
    area.getByRole("button", { name: "Sheet paper", exact: true }),
  ).toHaveAccessibleDescription(/×.+mm/);
  await wake(area, "Sheet paper");
  await expect(area.getByRole("combobox", { name: "Sheet paper" })).toBeVisible();
  // The two pages' position on the sheet (the owner, 2026-12-10).
  await area.getByRole("combobox", { name: "Position on the sheet" }).selectOption("top-left");
  await expect(area.getByText(/back is mirrored.+on the short edge/)).toBeVisible();
  await closeTool(area);
  // A coil book's pages are their own size until a sheet paper is chosen.
  const added = await page.request.post("/api/editions", {
    data: {
      compilation: "print",
      title: "Coil Bible",
      binding: "perfect",
      page: { width: 152, height: 229 },
    },
  });
  const made = await added.json();
  await page.goto(`/bible-printing/${made.edition.id}/releases/${made.release.id}`);
  area = await openTool(page, "Paper");
  await expect(binding).toHaveAccessibleDescription(/bound/);
  // Booklets only for a saddle-stitched book.
  await expect(binding).not.toHaveAccessibleDescription(/sheet/);
  await wake(area, "Binding");
  await expect(area.getByRole("option", { name: "Saddle-stitched" })).toHaveCount(0);
  await area.getByRole("combobox", { name: "Binding" }).selectOption("coil");
  await closeTool(area);
  area = await openTool(page, "Paper");
  const sheet = area.getByRole("button", { name: "Sheet paper", exact: true });
  await expect(sheet).toHaveAccessibleDescription("Same as the page");
  await wake(area, "Sheet paper");
  await expect(area.getByRole("combobox", { name: "Position on the sheet" })).toBeHidden();
  await area.getByRole("combobox", { name: "Sheet paper" }).selectOption("a4");
  await area.getByRole("combobox", { name: "Position on the sheet" }).selectOption("bottom-right");
  await sheet.click();
  await expect(sheet).toHaveAccessibleDescription(/A4.+×.+mm.*Bottom right/);
  await page.screenshot(shot("build-editor-sheet-paper"));
  await closeTool(area);
});
