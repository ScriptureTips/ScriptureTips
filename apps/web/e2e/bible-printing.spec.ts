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
  // The compilation page no longer builds PDFs.
  await expect(page.getByRole("button", { name: "Publish" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Build PDF" })).toHaveCount(0);
}

// fixme: the list of editions is parked while it's redesigned (`page.parked.tsx`). Bring this
// back, changed to fit, with the new page.
test.fixme("book-designer.md §8: the Bible printing page lists editions, and adds one based on a compilation", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const handle = await signUp(page);
  await page.goto("/bible-printing");
  // With no compilation there's nothing to base an edition on.
  await expect(
    page.getByRole("link", { name: "Make a compilation first: an edition is based on one." }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "+ New edition" })).toBeHidden();

  await makeCompilation(page);

  // The page is in the account menu.
  const menu = page.getByRole("menu", { name: `@${handle}` });
  await expect(async () => {
    await page.getByRole("button", { name: `@${handle}` }).click();
    await expect(menu).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await menu.getByRole("menuitem", { name: "Bible printing" }).click();
  await expect(page).toHaveURL(/\/bible-printing$/);
  await expect(page.getByRole("heading", { name: "Bible printing", level: 1 })).toBeVisible();
  const cards = page.locator(".compilation-card");
  // Only the editions added are listed: making and opening a compilation adds none.
  await expect(page.getByText("You haven't added an edition yet.")).toBeVisible();
  await expect(cards).toHaveCount(0);

  const add = async (name: string) => {
    await page.getByRole("button", { name: "+ New edition" }).click();
    const dialog = page.getByRole("dialog", { name: "New edition" });
    await dialog.getByRole("combobox", { name: "Compilation" }).selectOption("print");
    await dialog.getByRole("textbox", { name: "Name" }).fill(name);
    await dialog.getByRole("button", { name: "Add edition" }).click();
    return dialog;
  };
  const dialog = await add("Family Bible");
  await expect(dialog).toBeHidden();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Family Bible");
  await expect(cards).toContainText("Based on Printed Words");
  await page.screenshot(shot("bible-printing"));

  // A name already used by an edition of that compilation is refused.
  await page.waitForLoadState("networkidle");
  const again = await add("Family Bible");
  await expect(again.getByRole("alert")).toHaveText("You already have an edition with that name.");
  await page.screenshot(shot("bible-printing-name-taken"));
  await again.getByRole("button", { name: "Close" }).click();
  await expect(again).toBeHidden();

  // A card opens the edition's page.
  await cards.click();
  await expect(page).toHaveURL(/\/bible-printing\/[0-9a-f-]{36}$/);
  const edition = page.url();
  await expect(page.getByRole("heading", { name: "Family Bible", level: 1 })).toBeVisible();
});

test("book-designer.md §8: an edition's page reads its text, chooses what it prints, and deletes it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const handle = await signUp(page);
  await makeCompilation(page);

  // The page is in the account menu; its list of editions is being redesigned.
  const menu = page.getByRole("menu", { name: `@${handle}` });
  await expect(async () => {
    await page.getByRole("button", { name: `@${handle}` }).click();
    await expect(menu).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await menu.getByRole("menuitem", { name: "Bible printing" }).click();
  await expect(page).toHaveURL(/\/bible-printing$/);
  await expect(page.getByRole("heading", { name: "Bible printing", level: 1 })).toBeVisible();
  await expect(page.getByText("This page is being redesigned.")).toBeVisible();
  await page.screenshot(shot("bible-printing"));

  const added = await page.request.post("/api/compilations/print/editions", {
    data: { title: "Family Bible" },
  });
  expect(added.ok()).toBe(true);
  const edition = `/bible-printing/${(await added.json()).edition.id}`;
  await page.goto(edition);
  await expect(page.getByRole("heading", { name: "Family Bible", level: 1 })).toBeVisible();

  const trail = page.getByRole("navigation", { name: "Breadcrumbs" });
  await expect(trail.getByRole("listitem")).toHaveText(["Home", "Bible printing", "Family Bible"]);
  await expect(trail.getByRole("link", { name: "Bible printing" })).toHaveAttribute(
    "href",
    "/bible-printing",
  );

  // A collection with an annotation on Matthew 1, for the edition to print.
  const made = await page.request.post("/api/collections", { data: { title: "Gospel notes" } });
  expect(made.ok()).toBe(true);
  const noted = await page.request.post("/api/annotations", {
    data: {
      source: "Matt.1.1",
      body: "The line of David.",
      collections: [(await made.json()).id],
    },
  });
  expect(noted.ok()).toBe(true);

  // The text is there at once, from the compilation's first chapter.
  await page.reload();
  const text = page.locator(".reading");
  const chapter = (name: string) => page.getByRole("heading", { level: 2, name, exact: true });
  await expect(chapter("Genesis 1")).toBeVisible();
  // Laid out as the compilation page is: the composition on the left, the ☰ with the tabs.
  await expect(page.locator(".compilation-top-side .composition-legend")).toContainText("100");
  await expect(page.locator(".book-tabs-end").getByRole("button")).toHaveAccessibleName(
    "Edition menu",
  );
  // It only reads the compilation: no modes, study or choice of translation.
  await expect(page.locator(".reading-tools, .reading-source")).toHaveCount(0);
  // A book of another section, then on a chapter and back.
  await page.getByRole("tab", { name: "New Testament" }).click();
  await page
    .getByRole("tabpanel")
    .getByRole("link", { name: /^Matthew/ })
    .click();
  await expect(chapter("Matthew 1")).toBeVisible();
  await text.locator('a[rel="next"]').click();
  await expect(chapter("Matthew 2")).toBeVisible();
  await page.screenshot(shot("edition-text"));
  await text.locator('a[rel="prev"]').click();
  await expect(chapter("Matthew 1")).toBeVisible();
  // Under the text: the chosen collections' links and annotations on the chapter.
  await text.locator('a[rel="next"]').waitFor();
  const footer = page.locator(".edition-notes");
  // Under the labels: how much of the selection is on the chapter.
  const counts = page.locator(".compilation-top-side .edition-counts");
  await expect(footer).toContainText("with the + button above");
  // Under the composition: what the edition prints, as labels, and a + to add more.
  const selection = page.getByRole("region", { name: "In this edition" });
  const labels = selection.locator(".edition-chip");
  const addMenu = page.getByRole("menu", { name: "Add to this edition" });
  const openAdd = async () => {
    await selection.getByRole("button", { name: "Add to this edition" }).click();
    await expect(addMenu).toBeVisible();
  };
  // At first, the translator's notes of the compilation's own translation.
  await expect(labels).toHaveText([/^KJV translator’s notes/]);
  await openAdd();
  // One whose license excludes notes can't be added.
  await expect(addMenu.getByRole("menuitem", { name: /^NET translator’s notes/ })).toBeDisabled();
  await page.screenshot(shot("edition-add-menu"));
  await addMenu.getByRole("menuitem", { name: /^Gospel notes/ }).click();
  await expect(addMenu).toBeHidden();
  // Under the text, a heading for each collection and nothing over them.
  await expect(footer.getByRole("heading")).toHaveText(["Gospel notes"]);
  await expect(counts).toContainText("0 links, 1 annotation and");
  await expect(footer).toContainText("The line of David.");
  await openAdd();
  await addMenu.getByRole("menuitem", { name: /^BSB translator’s notes/ }).click();
  await expect(page.locator(".passage .notes")).toContainText("(BSB)");
  // All together, in alphabetical order.
  await expect(labels).toHaveText([
    /^BSB translator’s notes/,
    /^Gospel notes/,
    /^KJV translator’s notes/,
  ]);
  await page.screenshot(shot("edition-notes"));
  await text.locator('a[rel="next"]').click();
  await expect(chapter("Matthew 2")).toBeVisible();
  await expect(counts).toContainText("0 links, 0 annotations and");
  // With nothing of the collections on the chapter, there's no footer.
  await expect(footer).toHaveCount(0);
  await text.locator('a[rel="prev"]').click();
  await expect(footer).toContainText("The line of David.");
  // The choice is the edition's: it's still there after a reload.
  await page.reload();
  await expect(labels).toHaveCount(3);
  const remove = async (name: string) => {
    const button = selection.getByRole("button", { name: `Remove ${name}` });
    await button.click();
    await expect(button).toHaveCount(0);
  };
  await remove("Gospel notes");
  await expect(footer).toContainText("with the + button above");
  await remove("KJV translator’s notes");
  await remove("BSB translator’s notes");
  await expect(page.locator(".passage .notes")).toHaveCount(0);
  await expect(counts).toContainText("0 translator’s notes.");
  await expect(labels).toHaveCount(0);

  // Delete, in the ☰ menu, asks first.
  const toggle = page.getByRole("button", { name: "Edition menu" });
  const askToDelete = async () => {
    await toggle.click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    return page.getByRole("alertdialog", { name: "Delete this edition?" });
  };
  await page.screenshot(shot("edition-page"));
  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot(shot("edition-page-phone"));
  if (size) await page.setViewportSize(size);
  let question = await askToDelete();
  await page.screenshot(shot("edition-delete"));
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toBeHidden();
  await expect(toggle).toBeFocused();
  question = await askToDelete();
  await question.getByRole("button", { name: "Delete" }).click();
  // The last edition goes too.
  await expect(page).toHaveURL(/\/bible-printing$/);
  await expect(page.getByText("This page is being redesigned.")).toBeVisible();
  const gone = await page.goto(edition);
  expect(gone?.status()).toBe(404);
});
