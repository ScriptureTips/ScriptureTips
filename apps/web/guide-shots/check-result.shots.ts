import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson A8, "Check your compilation" (guide/en-NZ/check-result.html). */
test("read the compilation as it will be printed, and check where it comes from", async ({
  page,
}) => {
  await guideSignUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("My Bible");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("MYB");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-web");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/myb$/, { timeout: 15_000 });

  // A whole book from the BSB (lesson A5's way), so the source bar has a realistic share.
  const psalms = page
    .getByRole("tabpanel")
    .locator("li")
    .filter({ has: page.getByRole("link", { name: /^Psalms/ }) });
  await psalms.hover();
  await page.getByRole("button", { name: "Options for Psalms" }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("menu").getByRole("menuitem", { name: /^BSB:/ }).click();
  await expect(page.getByRole("figure").getByRole("listitem")).toHaveText([/^WEB/, /^BSB/], {
    timeout: 60_000,
  });

  // The earlier lessons' changes: verse 2 taken from the BSB, verse 3 corrected.
  await page.goto("/compilations/myb?book=Prov&chapter=1&mode=edit");
  await page.waitForLoadState("networkidle");
  const row = (n: number) =>
    page.locator("tbody tr").filter({
      has: page.locator(`.verse-unit[data-canonical="Prov.1.${n}"]`),
    });
  await row(2).locator('button.compare-take:has(.verse-unit[data-words-in="bsb"])').click();
  await expect(row(2).locator("td.compare-own")).toContainText("BSB", { timeout: 15_000 });
  await row(3).locator("td.compare-own button").click();
  const box = row(3).getByRole("textbox", { name: /^The wording of/ });
  await box.fill((await box.inputValue()).replace("wise dealing", "wise living"));
  await box.press("Enter");
  await expect(row(3).locator("td.compare-own")).toContainText("Corrected", { timeout: 15_000 });

  // 1. Read: the chapter as it will be printed.
  await page.goto("/compilations/myb?book=Prov&chapter=1&mode=compare");
  await page.waitForLoadState("networkidle");
  const mode = (name: string) =>
    page
      .getByRole("link", { name, exact: true })
      .or(page.getByRole("button", { name, exact: true }))
      .first();
  await mode("Read").click();
  await expect(page).toHaveURL(/mode=read/);
  await page.waitForLoadState("networkidle");
  const article = page.locator("article").first();
  const corrected = article.locator("sup").filter({ hasText: "†" }).first();
  await expect(corrected).toBeVisible();
  const paragraph = article
    .locator("p")
    .filter({ hasText: "to receive instruction in wise living" });
  await shot(page, {
    name: "check-read",
    around: [
      mode("Read"),
      page.locator("header.reading-bar"),
      paragraph,
      article.locator("p").filter({ hasText: "in righteousness, justice, and equity" }),
    ],
    callouts: [
      { on: mode("Read"), n: 1 },
      { on: corrected, n: 2 },
    ],
  });

  // 2. Where the verses come from.
  const sources = page.getByRole("figure").first();
  await shot(page, {
    name: "check-sources",
    around: [page.getByRole("heading", { level: 1 }), sources],
    callouts: [{ on: sources, n: 3 }],
  });
});
