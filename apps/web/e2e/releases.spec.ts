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

  // *Publications* has nothing yet but its button for a new release.
  await page.goto(`${base}/releases`);
  const trail = page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("listitem");
  await expect(trail).toHaveText(["Home", "Bible printing", "Family Bible", "Publications"]);
  await expect(page.locator(".release-card")).toHaveCount(0);
  await page.getByRole("link", { name: "New release" }).click();

  // Copying, then the build editor, at once.
  await expect(page).toHaveURL(/\/releases\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const editor = page.url();
  await expect(trail).toHaveText([
    "Home",
    "Bible printing",
    "Family Bible",
    "Publications",
    "Build editor",
  ]);
  const tools = page.getByRole("toolbar", { name: "Tools" });
  await expect(tools.getByRole("button")).toHaveCount(5);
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

  // Boost mode, explained by its help icon: the book's first two pages only, and the arrows off.
  await page.getByRole("button", { name: "About boost mode" }).hover();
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
  await page.getByRole("checkbox", { name: "Boost mode" }).check();
  await expect(page.locator(".page-count")).toHaveText("2 pages");
  await expect(pageImage(page, 1)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();
  await page.screenshot(shot("build-editor-boost"));

  // The text size and line spacing go up and down by a tenth of a point.
  await tools.getByRole("button", { name: "Font" }).click();
  for (const name of ["Text size (points)", "Line spacing (points)"]) {
    const field = page.getByRole("spinbutton", { name });
    const before = Number(await field.inputValue());
    await field.press("ArrowUp");
    await expect(field).toHaveValue(String(Math.round((before + 0.1) * 10) / 10));
    await field.press("ArrowDown");
    await expect(field).toHaveValue(String(before));
  }

  // A change isn't applied by itself: *Regenerate preview* saves it as a checkpoint.
  await tools.getByRole("button", { name: "Margins" }).click();
  await page.getByRole("spinbutton", { name: "Top (mm)" }).fill("20");
  const regenerate = page.getByRole("button", { name: "Regenerate preview" });
  await expect(regenerate).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Boost mode" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Build PDF" })).toBeDisabled();
  await page.screenshot(shot("build-editor-stale"));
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
  await page.getByRole("button", { name: "Build PDF" }).click();
  const ask = page.getByRole("dialog", { name: "Build PDF" });
  await expect(ask).toContainText("several minutes");
  await page.screenshot(shot("build-editor-build"));
  await ask.getByRole("button", { name: "Build PDF" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Building your PDF" })).toBeVisible();
  // It carries on when the page is left.
  await page.goto(editor);
  const results = page.locator(".build-results dd").first();
  await expect(page.locator(".build-results")).toBeVisible({ timeout: 600_000 });
  await expect(results).toHaveText(/^\d+$/);
  await expect(page.locator(".build-results")).toContainText("Inside margin as printed");
  await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();
  await page.screenshot(shot("build-editor-built"));

  // Downloading the print PDF lets it be published (the cover alone doesn't).
  await page.getByRole("button", { name: "Download PDF" }).click();
  const files = page.getByRole("dialog", { name: "Download PDF" });
  await expect(files.getByRole("link")).toHaveText(["Cover", "Print", "Read"]);
  const download = page.waitForEvent("download");
  await files.getByRole("link", { name: "Print" }).click();
  expect((await download).suggestedFilename()).toMatch(/-draft-print\.pdf$/);
  await files.getByRole("button", { name: "Close" }).click();
  const publish = page.getByRole("button", { name: "Publish" });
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

  // Published: on *Publications*, with its version and name, its PDFs to download.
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
  const made = await page.request.post(`/api/editions/${base.split("/").at(-1)}/releases`);
  expect(made.ok()).toBe(true);
  // An edition with a release opens at *Publications*.
  await page.goto(base);
  await expect(page).toHaveURL(new RegExp(`${base}/releases$`));
  await expect(page.getByRole("heading", { name: "Draft releases" })).toBeVisible();
  const card = page.locator(".release-card");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Created");
  await expect(card.getByRole("link", { name: "Open this draft release" })).toHaveAttribute(
    "href",
    new RegExp(`${base}/releases/[0-9a-f-]{36}$`),
  );
  await page.screenshot(shot("publications-drafts"));
  await page.waitForLoadState("networkidle");
  await card.getByRole("button", { name: "Delete release" }).click();
  const sure = page.getByRole("alertdialog", { name: "Delete this release?" });
  await expect(sure).toContainText("can't be undone");
  await page.screenshot(shot("publications-delete"));
  await sure.getByRole("button", { name: "Delete" }).click();
  await expect(card).toHaveCount(0);
});
