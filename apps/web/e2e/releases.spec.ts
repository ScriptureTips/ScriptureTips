// cspell:ignore licence spinbutton
import { expect, type Page, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation, shot, signUp } from "./support.ts";

arriveFromOwnAddress();

/** A compilation and an edition of it, made through the API; the edition's address. */
async function edition(page: Page): Promise<string> {
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("Printed Words");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("Print");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-kjv");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/print$/, { timeout: 15_000 });
  const added = await page.request.post("/api/editions", {
    data: { compilation: "print", title: "Family Bible" },
  });
  expect(added.ok()).toBe(true);
  return `/bible-printing/${(await added.json()).edition.id}`;
}

/** The preview's page images, once the preview is made. */
const pageImage = (page: Page, n: number) => page.getByRole("img", { name: `Page ${n}` });

test("book-designer.md §8: a release is previewed, built, downloaded and published", async ({
  page,
}) => {
  // Previews and a full build by the worker, of a whole Bible (about 5 minutes). One worker
  // builds one book at a time, so only the desktop project goes on to build one.
  const builds = test.info().project.name === "desktop";
  test.setTimeout(builds ? 720_000 : 300_000);
  await signUp(page);
  const base = await edition(page);

  // *Releases* has nothing yet but its button for a new release.
  await page.goto(`${base}/releases`);
  const trail = page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("listitem");
  await expect(trail).toHaveText(["Home", "Bible printing", "Family Bible", "Releases"]);
  await expect(
    page.getByText("An edition can be printed with different print sizes"),
  ).toBeVisible();
  await expect(page.getByText("Select + to create the first release.")).toBeVisible();
  await expect(page.locator(".release-card")).toHaveCount(0);
  // *New release* asks for its name and paper size.
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "New release" }).click();
  const asked = page.getByRole("dialog", { name: "New release" });
  await expect(asked.getByRole("combobox", { name: "Paper size" })).toHaveValue("152x229");
  await asked.getByRole("button", { name: "About the paper size" }).hover();
  await expect(asked.getByRole("tooltip", { name: /printed book's pages/ })).toBeVisible();
  // A common size's width is read-only, and out of the tab order.
  const askedWidth = asked.getByRole("spinbutton", { name: "Width (mm)" });
  await expect(askedWidth).not.toBeEditable();
  await expect(askedWidth).toHaveAttribute("tabindex", "-1");
  // The name's help icon says it's only for telling releases apart.
  await asked.getByRole("button", { name: "About the release name" }).hover();
  await expect(asked.getByRole("tooltip", { name: /tell your releases apart/ })).toBeVisible();
  await asked.getByRole("textbox", { name: "Release name" }).fill("First try");
  await page.screenshot(shot("new-release"));
  await asked.getByRole("button", { name: "Create" }).click();

  // Copying, then the build editor.
  await expect(page).toHaveURL(/\/releases\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const editor = page.url();
  await expect(trail).toHaveText([
    "Home",
    "Bible printing",
    "Family Bible",
    "Releases",
    "Build editor",
  ]);
  // The release's name, small under the edition's.
  await expect(page.locator(".edition-subtitle")).toHaveText("First try");
  const tools = page.getByRole("toolbar", { name: "Tools", exact: true });
  await expect(tools.getByRole("button")).toHaveCount(3);
  // *Design* is open first, with its own tools: page size, margins and font.
  const design = page.getByRole("toolbar", { name: "Design tools" });
  await expect(tools.getByRole("button", { name: "Design" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(design.getByRole("button")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Page Size", level: 2 })).toBeVisible();
  // A common size fills in the width and height; they're typed in only for a custom size.
  const sizes = page.getByRole("combobox", { name: "Common sizes" });
  const width = page.getByRole("spinbutton", { name: "Width (mm)" });
  await expect(sizes).toHaveValue("152x229");
  await expect(width).not.toBeEditable();
  await sizes.selectOption("custom");
  await expect(width).toBeEditable();
  await sizes.selectOption("152x229");
  await expect(width).not.toBeEditable();
  await expect(width).toHaveValue("152");

  // The first book's preview comes on its own, its first page on the right of a blank one.
  await expect(pageImage(page, 1)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("button", { name: "Genesis" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Previous page" })).toBeDisabled();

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
  await page.getByRole("checkbox", { name: "Quick mode" }).check();
  await expect(page.locator(".page-count")).toHaveText("2 pages");
  await expect(pageImage(page, 1)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();
  await page.screenshot(shot("build-editor-boost"));

  // The text size and line spacing go up and down by a tenth of a point.
  await design.getByRole("button", { name: "Font" }).click();
  for (const name of ["Text size (points)", "Line spacing (points)"]) {
    const field = page.getByRole("spinbutton", { name });
    const before = Number(await field.inputValue());
    await field.press("ArrowUp");
    await expect(field).toHaveValue(String(Math.round((before + 0.1) * 10) / 10));
    await field.press("ArrowDown");
    await expect(field).toHaveValue(String(before));
  }

  // A change isn't applied by itself: *Regenerate preview* saves it as a checkpoint.
  await design.getByRole("button", { name: "Margins" }).click();
  await page.getByRole("spinbutton", { name: "Top (mm)" }).fill("20");
  const regenerate = page.getByRole("button", { name: "Regenerate preview" });
  await expect(regenerate).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Quick mode" })).toBeDisabled();
  await page.screenshot(shot("build-editor-stale"));
  // *Publishing* has *Paper and binding* and *Downloads*, where *Build PDF* waits meanwhile.
  await tools.getByRole("button", { name: "Publishing" }).click();
  const publishing = page.getByRole("toolbar", { name: "Publishing tools" });
  await expect(publishing.getByRole("button")).toHaveCount(2);
  await publishing.getByRole("button", { name: "Downloads" }).click();
  await expect(page.getByRole("button", { name: "Build PDF" })).toBeDisabled();
  await expect(
    page.getByText("Building the PDF of the whole book takes a few minutes."),
  ).toBeVisible();
  await regenerate.click();
  await expect(regenerate).toBeHidden();
  await expect(pageImage(page, 1)).toBeVisible({ timeout: 60_000 });

  // *History*: both checkpoints, the one in the preview marked; the other can be deleted.
  await tools.getByRole("button", { name: "History" }).click();
  const points = page.locator(".checkpoints button");
  await expect(points).toHaveCount(2);
  await expect(points.first()).toHaveAttribute("aria-current", "true");
  await points.first().click();
  let details = page.getByRole("dialog");
  await expect(details.getByRole("button", { name: "Delete" })).toBeDisabled();
  await expect(details).toContainText("20 mm");
  await page.screenshot(shot("build-editor-checkpoint"));
  await details.getByRole("button", { name: "Close" }).click();
  await points.last().click();
  details = page.getByRole("dialog");
  await details.getByRole("button", { name: "Delete" }).click();
  const sure = page.getByRole("alertdialog", { name: "Delete this checkpoint?" });
  await sure.getByRole("button", { name: "Delete" }).click();
  await expect(points).toHaveCount(1);
  if (!builds) return;

  // *Build PDF* asks first, then the editor waits for the whole book.
  await tools.getByRole("button", { name: "Publishing" }).click();
  await page.getByRole("button", { name: "Build PDF" }).click();
  const ask = page.getByRole("dialog", { name: "Build PDF" });
  await expect(ask).toContainText("several minutes");
  await page.screenshot(shot("build-editor-build"));
  await ask.getByRole("button", { name: "Build PDF" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Building your PDF" })).toBeVisible();
  // It carries on when the page is left.
  await page.goto(editor);
  await tools.getByRole("button", { name: "Publishing" }).click();
  await publishing.getByRole("button", { name: "Downloads" }).click();
  const results = page.locator(".build-results dd").first();
  await expect(page.locator(".build-results")).toBeVisible({ timeout: 600_000 });
  await expect(results).toHaveText(/^\d+$/);
  await expect(page.locator(".build-results")).toContainText("Inside margin as printed");
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await page.screenshot(shot("build-editor-built"));

  // Downloading the print PDF lets it be published (the cover alone doesn't).
  await page.getByRole("button", { name: "Download PDF" }).click();
  const files = page.getByRole("dialog", { name: "Download PDF" });
  await expect(files.getByRole("link")).toHaveText(["Cover", "Print", "Read"]);
  const download = page.waitForEvent("download");
  await files.getByRole("link", { name: "Print" }).click();
  expect((await download).suggestedFilename()).toMatch(/-draft-print\.pdf$/);
  await files.getByRole("button", { name: "Close" }).click();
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

  // Published: on *Releases*, with its version and name, its PDFs to download.
  await expect(page).toHaveURL(new RegExp(`${base}/releases$`));
  const card = page.locator(".release-card");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("#1 · Christmas 2026");
  await expect(card).toContainText(/\d+ pages/);
  await page.screenshot(shot("publications"));
  await card.getByRole("button", { name: "Download PDF" }).click();
  await expect(page.getByRole("dialog", { name: "Download PDF" }).getByRole("link")).toHaveText([
    "Cover",
    "Print",
    "Read",
  ]);
  await page
    .getByRole("dialog", { name: "Download PDF" })
    .getByRole("button", { name: "Close" })
    .click();
  // A published release isn't opened again: its editor goes back here.
  await page.goto(editor);
  await expect(page).toHaveURL(new RegExp(`${base}/releases$`));
});

test("book-designer.md §8: a draft release is listed, and deleted after asking", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signUp(page);
  const base = await edition(page);
  const releases = `/api/editions/${base.split("/").at(-1)}/releases`;
  const data = { name: "First try", page: { width: 152, height: 229 } };
  const made = await page.request.post(releases, { data });
  expect(made.ok()).toBe(true);
  // An edition with a release opens at *Releases*.
  await page.goto(base);
  await expect(page).toHaveURL(new RegExp(`${base}/releases$`));
  await expect(page.getByRole("heading", { name: "Draft releases" })).toBeVisible();
  const card = page.locator(".release-card");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Created");
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("First try");
  // No other release of the edition may have the name.
  expect((await page.request.post(releases, { data })).status()).toBe(409);
  await expect(
    card.getByRole("link", { name: "Open the draft release First try" }),
  ).toHaveAttribute("href", new RegExp(`${base}/releases/[0-9a-f-]{36}$`));
  await page.screenshot(shot("publications-drafts"));
  await page.waitForLoadState("networkidle");
  await card.getByRole("button", { name: "Delete release" }).click();
  const sure = page.getByRole("alertdialog", { name: "Delete this release?" });
  await expect(sure).toContainText("can't be undone");
  await page.screenshot(shot("publications-delete"));
  await sure.getByRole("button", { name: "Delete" }).click();
  await expect(card).toHaveCount(0);
});
