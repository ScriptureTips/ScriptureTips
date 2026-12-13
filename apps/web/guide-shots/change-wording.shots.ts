import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson A4, "Change a verse's wording" (guide/en-NZ/change-wording.html). */
test("change the wording of a verse in place", async ({ page }) => {
  await guideSignUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("My Bible");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("MYB");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-web");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/myb$/, { timeout: 15_000 });
  await page.goto("/compilations/myb?book=Prov&chapter=1&mode=compare");
  await page.waitForLoadState("networkidle");

  // 1. Edit mode.
  const mode = (name: string) =>
    page
      .getByRole("link", { name, exact: true })
      .or(page.getByRole("button", { name, exact: true }))
      .first();
  const edit = mode("Edit");
  await edit.click();
  await expect(page).toHaveURL(/mode=edit/);
  await page.waitForLoadState("networkidle");

  // 2. A press on a verse in the compilation's own column.
  const row = page.locator("tbody tr").filter({
    has: page.locator('.verse-unit[data-canonical="Prov.1.3"]'),
  });
  const own = row.locator("td.compare-own button");
  const header = page.locator("thead");
  const modes = mode("Read");
  await shot(page, {
    name: "wording-open",
    around: [modes, header, row],
    callouts: [
      { on: edit, n: 1 },
      { on: own, n: 2 },
    ],
  });
  await own.click();

  // 3. The wording, as a box: type the change.
  const box = row.getByRole("textbox", { name: /^The wording of Proverbs 1:3/ });
  await expect(box).toBeVisible();
  await expect(box).toHaveValue(/wise dealing/);
  await box.fill((await box.inputValue()).replace("wise dealing", "wise living"));
  await shot(page, {
    name: "wording-typing",
    around: [header, row],
    callouts: [{ on: box, n: 3 }],
    keepFocus: true,
  });

  // 4. Enter keeps it.
  await box.press("Enter");
  await expect(row.locator("td.compare-own")).toContainText("wise living");
  await expect(box).toBeHidden();
  await page.waitForLoadState("networkidle");
  await shot(page, { name: "wording-saved", around: [header, row] });
});
