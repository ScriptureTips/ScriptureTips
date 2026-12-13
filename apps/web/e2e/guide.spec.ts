import { expect, test } from "@playwright/test";
import { shot } from "./support.ts";

test("the guide lists its topics in order, and each opens with Previous and Next", async ({
  page,
}) => {
  await page.goto("/guide");
  await expect(page.getByRole("heading", { level: 1, name: "Guide" })).toBeVisible();
  const trail = page.getByRole("navigation", { name: "Breadcrumbs" });
  await expect(trail.getByRole("listitem")).toHaveText(["Home", "Guide"]);
  await page.screenshot(shot("guide-contents"));

  await page.getByRole("link", { name: "What you'll make" }).click();
  await expect(page).toHaveURL(/\/guide\/what-you-will-make$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What you'll make");
  await page.screenshot(shot("guide-topic"));

  const path = page.getByRole("navigation", { name: "The path" });
  await expect(path.getByRole("link", { name: /Previous/ })).toHaveCount(0);
  await path.getByRole("link", { name: /Next/ }).click();
  await expect(page).toHaveURL(/\/guide\/the-journey$/);

  // A link into the app goes to the app's own address.
  await expect(page.getByRole("link", { name: "Open your compilations" })).toHaveAttribute(
    "href",
    "/compilations",
  );
});

test("the guide's search finds a topic by its keywords, and says so when nothing matches", async ({
  page,
}) => {
  await page.goto("/guide");
  await page.getByLabel("Search the guide").fill("staple");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/\/guide\?q=staple$/);
  await expect(page.getByRole("link", { name: "What you need" })).toBeVisible();

  await page.goto("/guide?q=zzzzzz");
  await expect(page.getByText("Nothing in the guide matches “zzzzzz”.")).toBeVisible();
});

test("a topic that isn't in the guide is not found", async ({ page }) => {
  const response = await page.goto("/guide/nope");
  expect(response?.status()).toBe(404);
});

test("a lesson shows its numbered screenshots, which load", async ({ page }) => {
  await page.goto("/guide/sign-in");
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign in and set up your account" }),
  ).toBeVisible();
  const pictures = page.locator(".guide-body figure img");
  await expect(pictures).toHaveCount(3);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  }
  await page.screenshot(shot("guide-lesson"));
});
