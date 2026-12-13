import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** The explainer "Finding your way: the account menu" (guide/en-NZ/account-menu.html). */
test("the account menu, open", async ({ page }) => {
  const handle = await guideSignUp(page);
  await page.goto("/");
  const account = page.getByRole("button", { name: `@${handle}` });
  const menu = page.getByRole("menu", { name: `@${handle}` });
  await expect(async () => {
    await account.click();
    await expect(menu).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await shot(page, {
    name: "account-menu",
    around: [account, menu],
    keepFocus: true,
    pad: 14,
  });
});
