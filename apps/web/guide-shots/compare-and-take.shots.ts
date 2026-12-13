import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson A3, "Compare translations and take a verse" (guide/en-NZ/take-a-verse.html). */
test("compare translations and take one verse", async ({ page }) => {
  await guideSignUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("My Bible");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("MYB");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-web");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/myb$/, { timeout: 15_000 });
  await page.waitForLoadState("networkidle");

  // 1. A book of the compilation.
  const proverbs = page.getByRole("link", { name: /^Proverbs/ });
  await shot(page, {
    name: "take-book",
    around: [page.getByRole("tab", { name: "Old Testament" }), page.getByRole("tabpanel")],
    callouts: [{ on: proverbs, n: 1 }],
  });
  await proverbs.click();
  await expect(page).toHaveURL(/book=Prov/);
  await expect(page.locator("header.reading-bar")).toContainText("Proverbs");
  await page.waitForLoadState("networkidle");

  // 2. Compare: the compilation beside other translations.
  const mode = (name: string) =>
    page
      .getByRole("link", { name, exact: true })
      .or(page.getByRole("button", { name, exact: true }))
      .first();
  const bar = page.locator("header.reading-bar");
  await mode("Compare").click();
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, {
    name: "take-compare",
    around: [mode("Read"), bar, page.locator("tbody tr").nth(2)],
    callouts: [{ on: mode("Compare"), n: 2 }],
  });

  // 3 and 4. Edit: a press on a verse in another column takes it.
  await mode("Edit").click();
  await page.waitForLoadState("networkidle");
  const berean = page.locator(
    'button.compare-take:has(.verse-unit[data-canonical="Prov.1.3"][data-words-in="bsb"])',
  );
  const row = page.locator("tbody tr").filter({ has: berean });
  const header = page.locator("thead");
  await shot(page, {
    name: "take-edit",
    around: [mode("Read"), header, row],
    callouts: [
      { on: mode("Edit"), n: 3 },
      { on: berean, n: 4 },
    ],
  });
  await berean.click();
  const own = row.locator("td.compare-own");
  await expect(own).toContainText("BSB", { timeout: 15_000 });
  await page.waitForLoadState("networkidle");
  await shot(page, { name: "take-done", around: [header, row] });
});
