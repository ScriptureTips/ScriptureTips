import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson A6, "Write your own wording" (guide/en-NZ/own-wording.html). */
test("write your own rendering of a verse", async ({ page }) => {
  await guideSignUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("My Bible");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("MYB");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-web");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/myb$/, { timeout: 15_000 });
  await page.goto("/compilations/myb?book=Prov&chapter=1&mode=edit");
  await page.waitForLoadState("networkidle");

  // 1. In edit mode, the verse's box has a link to the verse's own page.
  const row = page.locator("tbody tr").filter({
    has: page.locator('.verse-unit[data-canonical="Prov.1.3"]'),
  });
  await row.locator("td.compare-own button").click();
  const link = row.getByRole("link", { name: /^Write your own wording/ });
  await expect(link).toBeVisible();
  await shot(page, {
    name: "own-link",
    around: [page.locator("thead"), row],
    callouts: [{ on: link, n: 1 }],
    keepFocus: true,
  });
  await link.click();

  // 2. The wording, typed.
  await expect(page).toHaveURL(/\/verse\?ref=/);
  const wording = page.getByRole("textbox", { name: /^Your wording/ });
  await expect(wording).toBeEditable();
  await page.waitForLoadState("networkidle");
  await wording.click();
  await wording.press("ControlOrMeta+A");
  await wording.pressSequentially(
    "to take in teaching for a wise way of living, and for what is right, just and fair;",
    {
      delay: 5,
    },
  );

  // 3. The declaration.
  const declare = page.getByRole("checkbox", { name: /^I declare/ });
  await declare.check();
  const save = page.getByRole("button", { name: "Save my rendering" });
  await shot(page, {
    name: "own-form",
    around: [
      page.getByRole("heading", { name: "Write your own rendering" }),
      wording,
      declare,
      save,
    ],
    callouts: [
      { on: wording, n: 2 },
      { on: declare, n: 3 },
      { on: save, n: 4 },
    ],
  });
  await save.click();
  await expect(page.getByRole("status")).toHaveText("Saved as your own rendering.");
  await expect(page.getByText(/^Your own rendering\./)).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState("networkidle");
  await shot(page, {
    name: "own-evidence",
    around: [page.locator(".evidence")],
  });
});
