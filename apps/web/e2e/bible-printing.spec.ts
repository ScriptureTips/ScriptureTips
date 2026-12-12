// cspell:ignore licence maxlength spinbutton
import { expect, type Page, test } from "@playwright/test";
import {
  arriveFromOwnAddress,
  expectEditionLayout,
  openNewCompilation,
  shot,
  signUp,
} from "./support.ts";

arriveFromOwnAddress();

/**
 * Opens the release's cog menu (renaming, copying, deleting), at the top right of the build
 * editor's header (the owner's design, 2026-12-09), the same on a phone.
 */
async function openActions(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Release actions", exact: true }).click();
}

async function makeCompilation(page: Page): Promise<void> {
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("Printed Words");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("Print");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-kjv");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/print$/, { timeout: 15_000 });
  // The compilation page doesn't build PDFs.
  await expect(page.getByRole("button", { name: "Generate pages" })).toHaveCount(0);
}

const trail = (page: Page) =>
  page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("listitem");

/** A release's build editor. */
const RELEASE = /\/bible-printing\/[0-9a-f-]{36}\/releases\/[0-9a-f-]{36}$/;

test("book-designer.md §8: Bible printing welcomes, chooses a compilation and makes the edition", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const handle = await signUp(page);

  // The page is in the account menu. With no editions, a welcome; with no compilation either,
  // *Get started* goes to make one.
  const menu = page.getByRole("menu", { name: `@${handle}` });
  await expect(async () => {
    await page.getByRole("button", { name: `@${handle}` }).click();
    await expect(menu).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await menu.getByRole("menuitem", { name: "Bible printing" }).click();
  await expect(page).toHaveURL(/\/bible-printing$/);
  await expect(page.getByRole("heading", { name: "Welcome!", level: 1 })).toBeVisible();
  const start = page.getByRole("link", { name: "Get started" });
  await expect(start).toHaveAttribute("href", "/compilations");
  await page.screenshot(shot("bible-printing-welcome"));

  // With one, *Get started* opens *Choose compilation* in a modal.
  await makeCompilation(page);
  await page.goto("/bible-printing");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Get started" }).click();
  const choose = page.getByRole("dialog", { name: "Choose compilation" });
  await expect(choose).toBeVisible();
  await expect(page).toHaveURL(/\/bible-printing$/);
  const card = choose.locator(".choose-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("Printed Words");
  await expect(card).toContainText("Based on KJV");
  const sizes = card.getByRole("table", { name: "The size of Printed Words, by section" });
  await expect(sizes.getByRole("columnheader")).toHaveText([
    "Section",
    "Books",
    "Chapters",
    "Words",
  ]);
  await expect(sizes.getByRole("row", { name: /^Old Testament/ })).toContainText(
    /39\s*929\s*[\d,]+/,
  );
  await expect(sizes.getByRole("row", { name: /^New Testament/ })).toContainText(/27\s*260/);
  await expect(card.locator(".composition-legend")).toContainText("100", { timeout: 30_000 });
  await page.screenshot(shot("bible-printing-choose"));

  // *Select* asks for the new edition's binding, name and paper size, over it; Cancel makes nothing.
  await card.getByRole("button", { name: "Select" }).click();
  const dialog = page.getByRole("dialog", { name: "New edition" });
  await expect(dialog).toContainText("A new edition of Printed Words.");
  await expect(dialog.getByRole("combobox", { name: "Paper size" })).toHaveValue("152x229");
  await dialog.getByRole("button", { name: "About the paper size" }).hover();
  await expect(dialog.getByRole("tooltip", { name: /printed book's pages/ })).toBeVisible();
  // A common size's width is read-only, and out of the tab order.
  const width = dialog.getByRole("spinbutton", { name: "Width (mm)" });
  await expect(width).not.toBeEditable();
  await expect(width).toHaveAttribute("tabindex", "-1");
  await page.screenshot(shot("bible-printing-new-edition"));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(choose).toBeVisible();
  await card.getByRole("button", { name: "Select" }).click();
  // The binding is chosen first (the owner's design, 2026-12-11): none is chosen for them.
  await dialog.getByRole("radio", { name: "Perfect-bound" }).check();
  await dialog.getByRole("textbox", { name: "Edition name" }).fill("Family Bible");
  await dialog.getByRole("button", { name: "Create" }).click();

  // A new edition opens at its first release's build editor.
  await expect(page).toHaveURL(RELEASE, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Family Bible", level: 1 })).toBeVisible();
  await expect(trail(page)).toHaveText(["Home", "Bible printing", "Family Bible"]);
  const editor = page.url();

  // The list: each edition's name over its releases' cards, then the + card, which opens
  // *Choose compilation* again.
  await page.goto("/bible-printing");
  await expect(page.getByRole("heading", { name: "Bible printing", level: 1 })).toBeVisible();
  await expect(page.getByText("These are your editions,")).toBeVisible();
  const edition = page.locator(".edition-releases");
  await expect(edition.getByRole("heading", { level: 2 })).toHaveText(["Family Bible"]);
  await expect(edition.locator(".release-label")).toHaveText(["Family Bible"]);
  await page.screenshot(shot("bible-printing"));
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "New edition" }).click();
  await expect(page.getByRole("dialog", { name: "Choose compilation" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Choose compilation" })).toBeHidden();
  // The old pages' addresses come back to the list, or open the edition.
  await page.goto("/bible-printing/new");
  await expect(page).toHaveURL(/\/bible-printing$/);
  await page.getByRole("link", { name: "Open Family Bible" }).click();
  await expect(page).toHaveURL(editor);
  const base = editor.replace(/\/releases\/[0-9a-f-]{36}$/, "");
  for (const old of ["annotations", "notes", "reader", "settings", "releases"]) {
    await page.goto(`${base}/${old}`);
    await expect(page).toHaveURL(editor);
  }
});

test("book-designer.md §8: a release is renamed, copied and deleted in its editor; the edition goes with its last", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page);
  await makeCompilation(page);
  const added = await page.request.post("/api/editions", {
    data: {
      compilation: "print",
      title: "Family Bible",
      binding: "perfect",
      page: { width: 152, height: 229 },
    },
  });
  expect(added.ok()).toBe(true);
  const made = await added.json();
  const first = `/bible-printing/${made.edition.id}/releases/${made.release.id}`;

  // An edition opens at its release.
  await page.goto(`/bible-printing/${made.edition.id}`);
  await expect(page).toHaveURL(new RegExp(`${first}$`));
  await expectEditionLayout(page);
  await page.waitForLoadState("networkidle");

  // *Rename*: the edition's name, which its releases share, and the release's own.
  await openActions(page);
  await expect(page.getByRole("menuitem")).toHaveText(["Rename", "Make a copy", "Delete release"]);
  await page.screenshot(shot("release-menu"));
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename" });
  await expect(rename.getByRole("textbox", { name: "Edition name" })).toHaveValue("Family Bible");
  await rename.getByRole("textbox", { name: "Edition name" }).fill("Pew Bible");
  await rename.getByRole("textbox", { name: "Release name" }).fill("Large print");
  await page.screenshot(shot("release-rename"));
  await rename.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Pew Bible", level: 1 })).toBeVisible();
  await expect(page.locator(".edition-subtitle")).toHaveText("Large print");
  await expect(trail(page)).toHaveText(["Home", "Bible printing", "Pew Bible · Large print"]);

  // *Make a copy*: a new release, named, which opens at once.
  await page.waitForLoadState("networkidle");
  await openActions(page);
  await page.getByRole("menuitem", { name: "Make a copy" }).click();
  const copy = page.getByRole("dialog", { name: "Make a copy" });
  // The name's help icon says it's only for telling releases apart.
  await copy.getByRole("button", { name: "About the release name" }).hover();
  await expect(copy.getByRole("tooltip", { name: /tell your releases apart/ })).toBeVisible();
  await copy.getByRole("textbox", { name: "Release name" }).fill("large PRINT");
  await copy.getByRole("button", { name: "Create" }).click();
  await expect(copy.getByRole("alert")).toContainText("already has a release with that name");
  await copy.getByRole("textbox", { name: "Release name" }).fill("Pocket");
  await page.screenshot(shot("release-copy"));
  await copy.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(RELEASE, { timeout: 60_000 });
  await expect(page).not.toHaveURL(new RegExp(`${first}$`));
  await expect(page.locator(".edition-subtitle")).toHaveText("Pocket");

  // The list has both, under the edition's name.
  await page.goto("/bible-printing");
  await expect(page.locator(".edition-releases").getByRole("heading", { level: 2 })).toHaveText([
    "Pew Bible",
  ]);
  // Drafts newest first.
  await expect(page.locator(".release-label")).toHaveText(["Pocket", "Large print"]);
  await page.screenshot(shot("bible-printing-releases"));

  // *Delete* asks first; the last release takes the edition with it.
  const remove = async (name: string) => {
    await page.goto("/bible-printing");
    await page.getByRole("link", { name: `Open ${name}` }).click();
    await expect(page.locator(".edition-subtitle")).toHaveText(name);
    await page.waitForLoadState("networkidle");
    // The editor previews the first book as it opens, out of sight behind the workspace's card
    // (the owner, 2026-12-11), and a release isn't deleted while it's made: the card's button
    // waits for it, so it's enabled once the preview is done (one at a time: it may be a while).
    const tryAgain = page.getByRole("button", { name: "Try again" });
    await expect(async () => {
      if (await tryAgain.isVisible()) await tryAgain.click();
      await expect(page.getByRole("button", { name: "Generate pages" }).first()).toBeEnabled({
        timeout: 5_000,
      });
    }).toPass({ timeout: 120_000 });
    await openActions(page);
    await page.getByRole("menuitem", { name: "Delete release" }).click();
    return page.getByRole("alertdialog", { name: "Delete this release?" });
  };
  let question = await remove("Pocket");
  await expect(question).not.toContainText("only release");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toBeHidden();
  await openActions(page);
  await page.getByRole("menuitem", { name: "Delete release" }).click();
  await question.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/bible-printing$/);
  question = await remove("Large print");
  await expect(question).toContainText("It's the only release of “Pew Bible”");
  await page.screenshot(shot("release-delete-last"));
  await question.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/bible-printing$/);
  await expect(page.getByRole("heading", { name: "Welcome!", level: 1 })).toBeVisible();
});
