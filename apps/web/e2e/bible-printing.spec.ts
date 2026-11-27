// cspell:ignore licence spinbutton
import { expect, type Page, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation, shot, signUp } from "./support.ts";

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

  await makeCompilation(page);
  await page.goto("/bible-printing");
  await start.click();
  await expect(page).toHaveURL(/\/bible-printing\/new$/);
  await expect(page.getByRole("heading", { name: "Choose compilation", level: 1 })).toBeVisible();
  await expect(trail(page)).toHaveText(["Home", "Bible printing", "Choose compilation"]);
  const card = page.locator(".choose-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("heading", { level: 2 })).toHaveText("Printed Words");
  await expect(card).toContainText("Based on KJV");
  await expect(card).toContainText(/Old Testament: 39 books, 929 chapters, [\d,]+ words/);
  await expect(card).toContainText(/New Testament: 27 books, 260 chapters/);
  await expect(card.locator(".composition-legend")).toContainText("100", { timeout: 30_000 });
  await page.screenshot(shot("bible-printing-choose"));

  // *Select* asks for the new edition's name; Cancel makes nothing.
  await page.waitForLoadState("networkidle");
  await card.getByRole("button", { name: "Select" }).click();
  const dialog = page.getByRole("dialog", { name: "New edition" });
  await expect(dialog).toContainText("A new edition of Printed Words.");
  await page.screenshot(shot("bible-printing-new-edition"));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await card.getByRole("button", { name: "Select" }).click();
  await dialog.getByRole("textbox", { name: "Edition name" }).fill("Family Bible");
  await dialog.getByRole("button", { name: "Create" }).click();

  // A new edition opens at *Annotations*.
  await expect(page).toHaveURL(/\/bible-printing\/[0-9a-f-]{36}\/annotations$/);
  await expect(page.getByRole("heading", { name: "Family Bible", level: 1 })).toBeVisible();

  // The list: the edition, then the + card, which goes to *Choose compilation* again.
  await page.goto("/bible-printing");
  await expect(page.getByRole("heading", { name: "Bible printing", level: 1 })).toBeVisible();
  await expect(page.locator(".edition-card")).toHaveText(["Family Bible", "+"]);
  await expect(page.getByRole("link", { name: "New edition" })).toHaveAttribute(
    "href",
    "/bible-printing/new",
  );
  await page.screenshot(shot("bible-printing"));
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
  const nav = page.getByRole("navigation", { name: "Edition menu" });
  await expect(nav.getByRole("link")).toHaveText([
    "Reader",
    /^Annotations/,
    /^Translator's Notes/,
    "Publications",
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
  await expect(card).toContainText("0 links, 1 annotation, 4 words");
  const include = card.getByRole("checkbox", { name: "Include Gospel notes in this edition" });
  await expect(include).not.toBeChecked();
  await page.waitForLoadState("networkidle");
  await include.check();
  await expect(include).toBeChecked();
  await expect(nav.getByRole("link", { name: /^Annotations/ })).toContainText("1 note, 4 words");
  await page.screenshot(shot("edition-annotations"));

  // Translator's notes: the compilation's own are in at first; a license that excludes them
  // greys the card and its box.
  await nav.getByRole("link", { name: /^Translator's Notes/ }).click();
  await expect(page).toHaveURL(new RegExp(`${base}/notes$`));
  const kjv = page.getByRole("checkbox", { name: "Include KJV in this edition" });
  await expect(kjv).toBeChecked();
  const net = page.getByRole("checkbox", { name: "Include NET in this edition" });
  await expect(net).toBeDisabled();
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

  // The cog: *Rename*, in a modal.
  const cog = page.getByRole("button", { name: "Edition settings" });
  await cog.click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename edition" });
  await expect(rename.getByRole("textbox", { name: "Edition name" })).toHaveValue("Family Bible");
  await page.screenshot(shot("edition-rename"));
  await rename.getByRole("textbox", { name: "Edition name" }).fill("Pew Bible");
  await rename.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Pew Bible", level: 1 })).toBeVisible();

  // *Delete* asks first, then goes back to the welcome, there being no edition left.
  const askToDelete = async () => {
    await cog.click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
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
