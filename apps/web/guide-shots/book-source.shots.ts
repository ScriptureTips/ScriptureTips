import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson A5, "Give a whole book another translation" (guide/en-NZ/book-translation.html). */
test("give a whole book another translation", async ({ page }) => {
  await guideSignUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("My Bible");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("MYB");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-web");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/myb$/, { timeout: 15_000 });
  await page.waitForLoadState("networkidle");

  // 1. The book's icon, shown when the pointer is over the book.
  const book = page
    .getByRole("tabpanel")
    .locator("li")
    .filter({ has: page.getByRole("link", { name: /^Ecclesiastes/ }) });
  await book.hover();
  const options = page.getByRole("button", { name: "Options for Ecclesiastes" });
  await expect(options).toBeVisible();
  await options.click();

  // 2. A translation, from the menu it opens.
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  const kjv = menu.getByRole("menuitem", { name: /^KJV:/ });
  await shot(page, {
    name: "book-menu",
    around: [page.getByRole("tab", { name: "Old Testament" }), page.getByRole("tabpanel"), menu],
    callouts: [
      { on: options, n: 1 },
      { on: kjv, n: 2 },
    ],
    keepFocus: true,
  });

  // 3. The warning is the browser's own box, so it isn't in a picture; accepting it applies.
  page.once("dialog", (d) => void d.accept());
  await kjv.click();
  await expect(page.getByRole("figure").getByRole("listitem")).toHaveText([/^WEB/, /^KJV/], {
    timeout: 60_000,
  });
  await page.waitForLoadState("networkidle");
  await shot(page, {
    name: "book-done",
    around: [
      page.getByRole("heading", { level: 1 }),
      page.getByRole("figure"),
      page.getByRole("tab", { name: "Old Testament" }),
      page.getByRole("tabpanel"),
    ],
  });
});
