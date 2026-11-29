// cspell:ignore licence maxlength spinbutton
import { expect, type Page, test } from "@playwright/test";
import {
  arriveFromOwnAddress,
  expectCardWidths,
  expectEditionLayout,
  openNewCompilation,
  shot,
  signUp,
} from "./support.ts";

arriveFromOwnAddress();

async function makeCompilation(page: Page): Promise<void> {
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("Printed Words");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("Print");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-kjv");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/print$/, { timeout: 15_000 });
  // The compilation page doesn't build PDFs.
  await expect(page.getByRole("button", { name: "Build PDF" })).toHaveCount(0);
}

const trail = (page: Page) =>
  page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("listitem");

test("book-designer.md §8: Bible printing welcomes, chooses a compilation and names the edition", async ({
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

  // *Select* asks for the new edition's name, over it; Cancel makes nothing.
  await card.getByRole("button", { name: "Select" }).click();
  const dialog = page.getByRole("dialog", { name: "New edition" });
  await expect(dialog).toContainText("A new edition of Printed Words.");
  await page.screenshot(shot("bible-printing-new-edition"));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(choose).toBeVisible();
  await card.getByRole("button", { name: "Select" }).click();
  await dialog.getByRole("textbox", { name: "Edition name" }).fill("Family Bible");
  await dialog.getByRole("button", { name: "Create" }).click();

  // A new edition opens at *Annotations*.
  await expect(page).toHaveURL(/\/bible-printing\/[0-9a-f-]{36}\/annotations$/);
  await expect(page.getByRole("heading", { name: "Family Bible", level: 1 })).toBeVisible();

  // The list: the edition, then the + card, which opens *Choose compilation* again.
  await page.goto("/bible-printing");
  await expect(page.getByRole("heading", { name: "Bible printing", level: 1 })).toBeVisible();
  await expect(page.getByText("These are your editions,")).toBeVisible();
  await expect(page.locator(".edition-card")).toHaveText(["Family Bible", "+"]);
  await page.screenshot(shot("bible-printing"));
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "New edition" }).click();
  await expect(page.getByRole("dialog", { name: "Choose compilation" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Choose compilation" })).toBeHidden();
  // The old page's address comes back here.
  await page.goto("/bible-printing/new");
  await expect(page).toHaveURL(/\/bible-printing$/);
  await page.getByRole("link", { name: "Family Bible" }).click();
  await expect(page).toHaveURL(/\/annotations$/);
});

test("book-designer.md §8: the edition editor chooses what it prints, reads it, renames and deletes it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page);
  await makeCompilation(page);
  const added = await page.request.post("/api/editions", {
    data: { compilation: "print", title: "Family Bible" },
  });
  expect(added.ok()).toBe(true);
  const base = `/bible-printing/${(await added.json()).edition.id}`;

  // With no collections, nothing to choose.
  await page.goto(base);
  await expect(page).toHaveURL(new RegExp(`${base}/annotations$`));
  await expect(page.getByText("No annotations are available.")).toBeVisible();
  await page.screenshot(shot("edition-annotations-none"));
  await expect(trail(page)).toHaveText(["Home", "Bible printing", "Family Bible", "Annotations"]);
  await expectEditionLayout(page);
  const nav = page.getByRole("navigation", { name: "Edition menu" });
  await expect(nav.getByRole("link")).toHaveText([
    "Releases",
    "Reader",
    /^Annotations/,
    /^Translator's Notes/,
    "Settings",
  ]);
  await expect(nav.getByRole("link", { name: /^Annotations/ })).toHaveAttribute(
    "aria-current",
    "page",
  );

  // A collection with an annotation on Matthew 1.
  const made = await page.request.post("/api/collections", { data: { title: "Gospel notes" } });
  const noted = await page.request.post("/api/annotations", {
    data: { source: "Matt.1.1", body: "The line of David.", collections: [(await made.json()).id] },
  });
  expect(noted.ok()).toBe(true);
  await page.reload();
  const card = page.locator(".include-card", { hasText: "Gospel notes" });
  await expect(card).toContainText("0 links, 1 annotation, 1 chapter, 4 words");
  await expectCardWidths(page, card);
  const include = card.getByRole("checkbox", { name: "Include Gospel notes in this edition" });
  await expect(include).not.toBeChecked();
  await page.waitForLoadState("networkidle");
  await include.check();
  await expect(include).toBeChecked();
  await expect(nav.getByRole("link", { name: /^Annotations/ })).toContainText(
    "1 note, 1 chapter, 4 words",
  );
  await page.screenshot(shot("edition-annotations"));

  // Translator's notes: the compilation's own are in at first; a license that excludes them
  // greys the card and its box.
  await nav.getByRole("link", { name: /^Translator's Notes/ }).click();
  await expect(page).toHaveURL(new RegExp(`${base}/notes$`));
  const kjv = page.getByRole("checkbox", { name: "Include KJV in this edition" });
  await expect(kjv).toBeChecked();
  const net = page.getByRole("checkbox", { name: "Include NET in this edition" });
  await expect(net).toBeDisabled();
  await expectCardWidths(page, page.locator(".include-card"));
  await expect(page.locator(".include-card.excluded", { hasText: "NET" })).toContainText(
    "Its licence doesn't let its notes be printed.",
  );
  await page.waitForLoadState("networkidle");
  await page.getByRole("checkbox", { name: "Include BSB in this edition" }).check();
  await expect(page.getByRole("checkbox", { name: "Include BSB in this edition" })).toBeChecked();
  await page.screenshot(shot("edition-notes"));

  // The reader shows what's been chosen, as it prints.
  await nav.getByRole("link", { name: "Reader" }).click();
  const chapter = (name: string) => page.getByRole("heading", { level: 2, name, exact: true });
  await expect(chapter("Genesis 1")).toBeVisible();
  // A click before the page has hydrated selects nothing, so it's tried again.
  const nt = page.getByRole("tab", { name: "New Testament" });
  await expect(async () => {
    await nt.click();
    await expect(nt).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass();
  await page
    .getByRole("tabpanel")
    .getByRole("link", { name: /^Matthew/ })
    .click();
  await expect(chapter("Matthew 1")).toBeVisible();
  await expect(page.locator(".edition-counts")).toContainText("0 links, 1 annotation,");
  const footer = page.locator(".edition-notes");
  await expect(footer.getByRole("heading")).toHaveText(["Gospel notes"]);
  await expect(footer).toContainText("The line of David.");
  await expect(page.locator(".passage .notes")).toContainText("(BSB)");
  await page.screenshot(shot("edition-reader"));
  // It only reads: no modes or study.
  await expect(page.locator(".reading-tools, .reading-source")).toHaveCount(0);

  // *Settings*, a page of its own: the edition's name, and *Delete edition*.
  await nav.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(new RegExp(`${base}/settings$`));
  await expect(trail(page)).toHaveText(["Home", "Bible printing", "Family Bible", "Settings"]);
  const name = page.getByRole("textbox", { name: "Edition name" });
  await expect(name).toHaveValue("Family Bible");
  await page.screenshot(shot("edition-settings"));
  await page.waitForLoadState("networkidle");
  await name.fill("Pew Bible");
  const about = page.getByRole("textbox", { name: "Description" });
  await expect(about).toHaveAttribute("maxlength", "500");
  await about.fill("For the pews.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Pew Bible", level: 1 })).toBeVisible();
  await expect(about).toHaveValue("For the pews.");

  // *Delete edition* asks first, then goes back to the welcome, there being no edition left.
  // It's under *Advanced settings*, closed at first.
  const remove = page.getByRole("button", { name: "Delete edition" });
  await expect(remove).toBeHidden();
  const askToDelete = async () => {
    if (await remove.isHidden()) await page.getByText("Advanced settings").click();
    await expect(page.getByText("can't be recovered")).toBeVisible();
    await remove.click();
    return page.getByRole("alertdialog", { name: "Delete this edition?" });
  };
  let question = await askToDelete();
  await expect(question).toContainText("published ones included");
  await page.screenshot(shot("edition-delete"));
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toBeHidden();
  question = await askToDelete();
  await question.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/bible-printing$/);
  await expect(page.getByRole("heading", { name: "Welcome!", level: 1 })).toBeVisible();
});
