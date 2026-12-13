import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson A7, "Add a translator's note" (guide/en-NZ/translators-note.html). */
test("add a translator's note to a verse", async ({ page }) => {
  await guideSignUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("My Bible");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("MYB");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-web");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/myb$/, { timeout: 15_000 });

  // The verse's page, reached from edit mode as the last lesson does.
  await page.goto("/compilations/myb?book=Prov&chapter=1&mode=edit");
  await page.waitForLoadState("networkidle");
  const row = page.locator("tbody tr").filter({
    has: page.locator('.verse-unit[data-canonical="Prov.1.3"]'),
  });
  await row.locator("td.compare-own button").click();
  await row.getByRole("link", { name: /^Write your own wording/ }).click();
  await expect(page).toHaveURL(/\/verse\?ref=/);
  await page.waitForLoadState("networkidle");

  // 1. The note's words. 2. Where in the verse its mark goes. 3. Add it.
  const heading = page.getByRole("heading", { name: "Translator's notes" });
  const note = page.getByRole("textbox", { name: "New note" });
  await note.fill("Or “prudent conduct”.");
  const after = page.getByRole("combobox", { name: "Mark it after" });
  await after.selectOption({ label: "dealing (word 6)" });
  const add = page.getByRole("button", { name: "Add the note" });
  await shot(page, {
    name: "note-form",
    around: [heading, note, after, add],
    callouts: [
      { on: note, n: 1 },
      { on: after, n: 2 },
      { on: add, n: 3 },
    ],
  });
  await add.click();
  await expect(page.getByText("This verse has no notes yet.")).toBeHidden({ timeout: 15_000 });
  await page.waitForLoadState("networkidle");
  const saved = page.getByRole("listitem").filter({ hasText: "Or “prudent conduct”." }).first();
  await expect(saved).toBeVisible();
  await shot(page, { name: "note-added", around: [heading, saved, add] });
});
