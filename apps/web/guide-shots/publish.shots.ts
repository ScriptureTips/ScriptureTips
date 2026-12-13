import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson A9, "Publish your compilation" (guide/en-NZ/publish.html). */
test("publish a compilation", async ({ page }) => {
  await guideSignUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("My Bible");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("MYB");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-web");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/myb$/, { timeout: 15_000 });
  await page.waitForLoadState("networkidle");

  // 1. The Publish button beside the source bar.
  const open = page.getByRole("button", { name: "Publish", exact: true });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Publish" });
  await expect(dialog).toBeVisible();

  // 2. Who can read it. 3. The checks.
  const everyone = dialog.getByRole("radio", { name: /^Anyone with the link/ });
  const check = dialog.getByRole("button", { name: "Run pre-publishing checks" });
  await check.click();
  const checks = dialog.getByRole("region", { name: "Before you publish" });
  await expect(checks).toContainText("check found nothing that stops this", { timeout: 30_000 });
  const consent = dialog.getByRole("checkbox", { name: /^I understand that what I publish/ });
  await consent.check();
  const publish = dialog.getByRole("button", { name: "Publish", exact: true });
  await shot(page, {
    name: "publish-dialog",
    around: [dialog],
    callouts: [
      { on: everyone, n: 2 },
      { on: checks, n: 3 },
      { on: consent, n: 4 },
      { on: publish, n: 5 },
    ],
  });
  await publish.click();
  await expect(dialog.getByRole("status")).toHaveText("Published as version 1.", {
    timeout: 120_000,
  });
  await shot(page, { name: "publish-done", around: [dialog] });
});
