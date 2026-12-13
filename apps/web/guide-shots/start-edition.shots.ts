import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson B2, "Start an edition from your compilation" (guide/en-NZ/start-edition.html). */
test("start an edition from a compilation", async ({ page }) => {
  test.setTimeout(120_000);
  const handle = await guideSignUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("My Bible");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("MYB");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-web");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/myb$/, { timeout: 15_000 });
  await page.waitForLoadState("networkidle");

  // A second compilation, so the choice has something to choose between.
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("Study Bible");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("STB");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-kjv");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/stb$/, { timeout: 15_000 });
  await page.waitForLoadState("networkidle");

  // 1. Bible printing, in the account menu.
  const account = page.getByRole("button", { name: `@${handle}` });
  const menu = page.getByRole("menu", { name: `@${handle}` });
  await expect(async () => {
    await account.click();
    await expect(menu).toBeVisible({ timeout: 1_000 });
  }).toPass();
  const printing = menu.getByRole("menuitem", { name: "Bible printing" });
  await shot(page, {
    name: "edition-menu",
    around: [account, menu],
    callouts: [{ on: printing, n: 1 }],
    keepFocus: true,
  });
  await printing.click();
  await expect(page).toHaveURL(/\/bible-printing$/);
  await page.waitForLoadState("networkidle");

  // 2. Get started opens Choose compilation.
  const start = page.getByRole("button", { name: "Get started" });
  await shot(page, {
    name: "edition-welcome",
    around: [
      page.getByRole("heading", { name: "Welcome!", level: 1 }),
      page.getByText(/^To build your own bible/),
      start,
    ],
    callouts: [{ on: start, n: 2 }],
  });
  await start.click();
  const choose = page.getByRole("dialog", { name: "Choose compilation" });
  await expect(choose).toBeVisible();
  await expect(choose.locator(".choose-card")).toHaveCount(2);
  const card = choose.locator(".choose-card").filter({ hasText: "My Bible" });
  await expect(choose.locator(".composition-legend").first()).toContainText("100", {
    timeout: 30_000,
  });
  await expect(choose.locator(".composition-legend").last()).toContainText("100", {
    timeout: 30_000,
  });
  const select = card.getByRole("button", { name: "Select" });
  await shot(page, {
    name: "edition-choose",
    around: [choose],
    callouts: [{ on: select, n: 3 }],
  });

  // 3. Select opens New edition: binding, name, paper size.
  await select.click();
  const dialog = page.getByRole("dialog", { name: "New edition" });
  await expect(dialog).toBeVisible();
  const binding = dialog.getByRole("radio", { name: "Perfect-bound" });
  await binding.check();
  const name = dialog.getByRole("textbox", { name: "Edition name" });
  await name.fill("Family Bible");
  const size = dialog.getByRole("combobox", { name: "Paper size" });
  const create = dialog.getByRole("button", { name: "Create" });
  await shot(page, {
    name: "edition-new",
    around: [dialog],
    callouts: [
      { on: binding, n: 4 },
      { on: name, n: 5 },
      { on: size, n: 6 },
      { on: create, n: 7 },
    ],
  });
  await create.click();
  await expect(page).toHaveURL(/\/bible-printing\/[0-9a-f-]{36}\/releases\/[0-9a-f-]{36}$/, {
    timeout: 60_000,
  });
  await expect(page.getByRole("heading", { name: "Family Bible", level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, { name: "edition-editor", around: [page.locator("main")] });
});
