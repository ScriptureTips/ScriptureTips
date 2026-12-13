// cspell:ignore spinbutton
import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress } from "../e2e/support.ts";
import { makeEdition, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lessons C1 and C3 (guide/en-NZ/font-and-margins.html, picture-pages.html). */
test("fonts and margins, then a picture page", async ({ page }) => {
  test.setTimeout(600_000);
  await makeEdition(page);
  const tool = (name: string) => page.getByRole("button", { name, exact: true });
  const rail = page.getByRole("complementary").first();

  // C1: the font.
  await tool("Design").click();
  const fontHead = page.getByRole("heading", { level: 4, name: "Font" }).getByRole("button");
  await fontHead.click();
  const fontSection = page.getByRole("region", { name: "Font" }).first();
  await shot(page, {
    name: "font-open",
    around: [tool("Design"), fontSection],
    callouts: [{ on: fontHead, n: 2 }],
  });

  // The pages, with only Ruth and Jonah.
  await tool("Content").click();
  await tool("Books").click();
  for (const section of ["Old Testament", "New Testament", "Additional writings"]) {
    await page.getByRole("checkbox", { name: `All of ${section}` }).uncheck();
  }
  await page.getByRole("checkbox", { name: "Ruth", exact: true }).check();
  await page.getByRole("checkbox", { name: "Jonah", exact: true }).check();
  await page.getByRole("button", { name: "Regenerate preview" }).click();
  await tool("Arrange").click();
  const generate = page.getByRole("button", { name: "Generate pages" });
  await expect(generate).toBeEnabled({ timeout: 120_000 });
  await generate.click();
  await expect(generate).toBeHidden({ timeout: 480_000 });
  await page.waitForTimeout(10_000);
  await page.reload();
  await page.waitForLoadState("networkidle");

  // C3: add picture pages before Ruth.
  const add = page.getByRole("button", { name: /^Add pictures before/ }).first();
  await shot(page, {
    name: "pp-add-button",
    around: [add],
    callouts: [{ on: add, n: 1 }],
    pad: 120,
  });
  await add.click();
  const adding = page.getByRole("dialog", { name: "Add pictures" });
  await expect(adding).toBeVisible();
  const leaves = adding.getByRole("spinbutton", { name: /^Leaves/ });
  await leaves.fill("1");
  const confirm = adding.getByRole("button", { name: "Add", exact: true });
  await shot(page, {
    name: "pp-add-dialog",
    around: [adding],
    callouts: [
      { on: leaves, n: 2 },
      { on: confirm, n: 3 },
    ],
  });
  await confirm.click();
  await expect(adding).toBeHidden();
  await page.locator(".shelf-page").first().click();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(3000);
  await shot(page, { name: "pp-editor", around: [page.locator("main")] });
  const templates = page.locator(".page-templates");
  await templates.getByRole("button", { name: "Title page" }).click();
  await page.waitForTimeout(2000);
  await shot(page, { name: "pp-title-page", around: [page.locator("main")] });
});
