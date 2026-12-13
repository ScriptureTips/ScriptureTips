import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson C3, "Keep your pictures in Documents" (guide/en-NZ/documents.html). */
test("upload a picture into a collection of documents", async ({ page }) => {
  test.setTimeout(180_000);
  const handle = await guideSignUp(page);
  await page.goto("/");
  const account = page.getByRole("button", { name: `@${handle}` });
  const menu = page.getByRole("menu", { name: `@${handle}` });
  await expect(async () => {
    await account.click();
    await expect(menu).toBeVisible({ timeout: 1_000 });
  }).toPass();
  const item = menu.getByRole("menuitem", { name: "Documents" });
  await shot(page, {
    name: "docs-menu",
    around: [account, menu],
    callouts: [{ on: item, n: 1 }],
    keepFocus: true,
  });
  await item.click();
  await expect(page).toHaveURL(/\/documents$/);
  await page.waitForLoadState("networkidle");

  const newCollection = page.getByRole("button", { name: "New collection" });
  await shot(page, {
    name: "docs-page",
    around: [page.getByRole("heading", { level: 1, name: "Documents" }), newCollection],
    callouts: [{ on: newCollection, n: 2 }],
  });
  await newCollection.click();
  const making = page.getByRole("dialog", { name: "New collection" });
  const title = making.getByRole("textbox", { name: "Title" });
  await title.fill("Maps");
  const create = making.getByRole("button", { name: "Create" });
  await shot(page, {
    name: "docs-new",
    around: [making],
    callouts: [
      { on: title, n: 3 },
      { on: create, n: 4 },
    ],
  });
  await create.click();
  await expect(making).toBeHidden();

  const box = page
    .locator("section.annotation-box")
    .filter({ has: page.getByRole("heading", { name: /^Maps \(/ }) });
  await box.getByRole("heading").getByRole("button").click();
  // A picture drawn in the browser, so no file is needed.
  const bytes = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 600;
    c.height = 400;
    const g = c.getContext("2d");
    if (!g) return [];
    g.fillStyle = "#cfe8f6";
    g.fillRect(0, 0, 600, 400);
    g.fillStyle = "#e8d7a8";
    g.beginPath();
    g.ellipse(300, 210, 200, 110, 0.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#1d2733";
    g.font = "32px serif";
    g.fillText("Journey map", 190, 60);
    const data = atob(c.toDataURL("image/png").split(",")[1] ?? "");
    return Array.from(data, (ch) => ch.charCodeAt(0));
  });
  const upload = box.getByRole("button", { name: /^Upload files into/ });
  const chooser = page.waitForEvent("filechooser");
  await upload.click();
  await (await chooser).setFiles([
    { name: "Journey map.png", mimeType: "image/png", buffer: Buffer.from(bytes) },
  ]);
  await expect(page.getByRole("status")).toHaveText("Document uploaded.");
  const line = box.locator("li.document-row", { hasText: "Journey map.png" });
  await expect(line.locator("img.document-thumb")).toBeVisible({ timeout: 45_000 });
  await shot(page, { name: "docs-uploaded", around: [box] });
});
