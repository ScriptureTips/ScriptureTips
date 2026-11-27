import { expect, test } from "@playwright/test";
import { shot } from "./support.ts";

test("every page but the home page starts with breadcrumbs", async ({ page }) => {
  const trail = page.getByRole("navigation", { name: "Breadcrumbs" });
  await page.goto("/");
  await expect(trail).toHaveCount(0);

  for (const [path, here] of [
    ["/about", "About"],
    ["/credits", "Credits"],
    ["/sign-in", "Sign in"],
    ["/read/eng-kjv", "KJV"],
    ["/nothing-here", "Page not found"],
  ] as const) {
    await page.goto(path);
    await expect(trail.getByRole("listitem")).toHaveText(["Home", here]);
    await expect(trail.locator("[aria-current='page']")).toHaveText(here);
    // The page shown isn't a link.
    await expect(trail.getByRole("link")).toHaveText(["Home"]);
  }

  // A passage is under its translation's books.
  await page.goto("/read/eng-kjv/genesis/1");
  await expect(trail.getByRole("listitem")).toHaveText(["Home", "KJV", "Genesis 1"]);
  await page.screenshot(shot("breadcrumbs-passage"));
  await trail.getByRole("link", { name: "KJV" }).click();
  await expect(page).toHaveURL(/\/read\/eng-kjv$/);
  await trail.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/$/);
});
