import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation, shot, signUp } from "./support.ts";

// cspell:ignore spinbutton Colour
arriveFromOwnAddress();

// fixme: the release and build pages, and the list of editions, are parked while they're
// redesigned (`page.parked.tsx`). Bring this back, changed to fit, with the new pages.
test.fixme("book-designer.md §8: release an edition, then lay out, build and publish it", async ({
  page,
}) => {
  // With a PDF built by the worker, of one book.
  test.setTimeout(300_000);
  // React warns of two siblings with one key. Only its development build does, so this checks
  // something when the test runs against the development stack.
  const keyWarnings: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("same key")) keyWarnings.push(message.text());
  });
  await signUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("Printed Words");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("Print");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-kjv");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/print$/, { timeout: 15_000 });

  await page.goto("/bible-printing");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "+ New edition" }).click();
  const dialog = page.getByRole("dialog", { name: "New edition" });
  await dialog.getByRole("combobox", { name: "Compilation" }).selectOption("print");
  await dialog.getByRole("textbox", { name: "Name" }).fill("Family Bible");
  await dialog.getByRole("button", { name: "Add edition" }).click();
  await page.locator(".compilation-card").click();
  await expect(page).toHaveURL(/\/bible-printing\/[0-9a-f-]{36}$/);
  const edition = page.url();

  // The edition's ☰ opens the page of a new release.
  const openNew = async () => {
    await page.getByRole("button", { name: "Edition menu" }).click();
    await page.getByRole("menuitem", { name: "Build Release" }).click();
    await expect(page).toHaveURL(/\/releases\/new$/);
  };
  await openNew();
  await expect(page.getByRole("heading", { name: "Build Release", level: 1 })).toBeVisible();
  const trail = page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("listitem");
  await expect(trail).toHaveText(["Home", "Bible printing", "Family Bible", "Build Release"]);

  await expect(page.getByText("Create keeps a copy of the edition as it is now.")).toBeVisible();
  const name = page.getByRole("textbox", { name: "Name" });
  // A release is the content only: how it's printed is each build's.
  await expect(page.getByRole("combobox", { name: "Paper size" })).toHaveCount(0);
  await name.fill("First printing");
  await page.getByRole("button", { name: "Create" }).click();

  // The release has its own address and number. Making it copies the whole edition.
  await expect(page).toHaveURL(/\/releases\/[0-9a-f-]{36}\?created/, { timeout: 60_000 });
  const release = page.url().replace(/\?.*/, "");
  const saved = page.locator("form [role=status]");
  await expect(saved).toHaveText("Release created.");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("R1 · First printing");
  // book-designer.md §8: it holds the edition's content as it was then.
  await expect(page.getByText(/This release is a copy of the edition made on /)).toBeVisible();
  await page.goto(release);
  await page.waitForLoadState("networkidle");
  await name.fill("Sermons");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(saved).toHaveText("Saved.");
  await expect(heading).toHaveText("R1 · Sermons");
  const builds = page.getByRole("region", { name: "PDF builds" });
  await expect(builds).toContainText("No builds yet.");
  await page.screenshot({ ...shot("release-saved"), fullPage: true });
  // The release's form and its list of builds are both on the page by now.
  expect(keyWarnings).toEqual([]);

  // A new build is a draft with its own layout, on its own page.
  await builds.getByRole("button", { name: "New build" }).click();
  await expect(page).toHaveURL(/\/builds\/[0-9a-f-]{36}$/);
  await expect(heading).toHaveText("Draft build");
  await expect(trail.last()).toHaveText("PDF build");
  await page.waitForLoadState("networkidle");
  const paper = page.getByRole("combobox", { name: "Paper size" });
  const binding = page.getByRole("combobox", { name: "Binding" });
  const number = (field: string) => page.getByRole("spinbutton", { name: field });
  const buildButton = page.getByRole("button", { name: "Build PDF" });
  const publishButton = page.getByRole("button", { name: "Publish" });
  // It starts with the usual settings.
  await expect(paper).toHaveValue("152x229");
  await expect(number("Inside (mm)")).toHaveValue("19");
  await expect(page.getByRole("combobox", { name: "Font" })).toHaveValue("Gentium");
  await expect(number("Width (mm)")).toHaveCount(0);
  await expect(page.getByText("No PDF has been built yet.")).toBeVisible();
  await expect(publishButton).toHaveCount(0);

  await paper.selectOption("a4");
  await expect(buildButton).toBeDisabled();
  await expect(page.getByText("Save your changes first.")).toBeVisible();
  await binding.selectOption("coil");
  await number("Top (mm)").fill("20");
  await number("Text size (points)").fill("14");
  await number("Line spacing (points)").fill("12");
  await page.getByRole("button", { name: "Save changes" }).click();
  // (The page has other alerts: Next's route announcer.)
  await expect(page.locator("form [role=alert]")).toHaveText(
    "The line spacing can't be less than the text size.",
  );
  await page.screenshot({ ...shot("release-build-error"), fullPage: true });
  await number("Line spacing (points)").fill("18");
  await paper.selectOption("custom");
  await expect(number("Width (mm)")).toHaveValue("152");
  await number("Width (mm)").fill("100");
  await number("Height (mm)").fill("160");
  await page.getByRole("checkbox", { name: /Colour pages/ }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(saved).toHaveText("Saved.");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(paper).toHaveValue("custom");
  await expect(number("Width (mm)")).toHaveValue("100");
  await expect(page.getByRole("checkbox", { name: /Colour pages/ })).toBeChecked();
  await expect(buildButton).toBeEnabled();
  const size = page.viewportSize();
  await page.screenshot({ ...shot("release-build-draft"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ ...shot("release-build-draft-phone"), fullPage: true });
  if (size) await page.setViewportSize(size);
  const firstDraft = page.url();

  // *Build PDF* builds the whole release, which takes minutes with a whole Bible, so the PDF is
  // made here with a second draft of one book of it.
  const ids = release.match(/bible-printing\/([^/]+)\/releases\/([^/]+)$/);
  const draft = await page.evaluate(
    async ({ edition, release }) => {
      const url = `/api/compilations/print/editions/${edition}/releases/${release}/builds`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: "Ruth" }),
      });
      return ((await res.json()) as { build: { id: string } }).build.id;
    },
    { edition: ids?.[1], release: ids?.[2] },
  );
  const built = `${release}/builds/${draft}`;
  await page.goto(built);
  await page.waitForLoadState("networkidle");
  await buildButton.click();
  const download = page.getByRole("link", { name: "Download book (PDF)" });
  await expect(download).toBeVisible({ timeout: 180_000 });
  await expect(page.getByText("The PDF matches the saved settings.")).toBeVisible();
  await expect(buildButton).toBeDisabled();
  const file = await download.evaluate(async (a: HTMLAnchorElement) => {
    const res = await fetch(a.href);
    const bytes = new Uint8Array(await res.arrayBuffer());
    return { status: res.status, start: new TextDecoder().decode(bytes.subarray(0, 5)) };
  });
  expect(file).toEqual({ status: 200, start: "%PDF-" });

  // Changing the settings leaves the PDF out of date until it's built again.
  await number("Text size (points)").fill("10");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("The settings have changed since this PDF was built.")).toBeVisible();
  await expect(publishButton).toHaveCount(0);
  await buildButton.click();
  await expect(page.getByText("The PDF matches the saved settings.")).toBeVisible({
    timeout: 180_000,
  });
  await page.screenshot({ ...shot("release-build-ready"), fullPage: true });

  // Publishing asks first, numbers the build and locks it.
  await publishButton.click();
  await page
    .getByRole("alertdialog", { name: "Publish this build?" })
    .getByRole("button", { name: "Publish" })
    .click();
  await expect(heading).toHaveText("R1E1");
  await expect(trail.last()).toHaveText("R1E1");
  await expect(publishButton).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Build again" })).toHaveCount(0);
  const settings = page.getByRole("region", { name: "Settings" });
  const setting = (label: string) =>
    settings.locator("dl div").filter({ hasText: label }).locator("dd");
  await expect(setting("Text size (points)")).toHaveText("10");
  await page.screenshot({ ...shot("release-build"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ ...shot("release-build-phone"), fullPage: true });
  if (size) await page.setViewportSize(size);

  // The other draft can still be changed, and the release lists both.
  await page.goto(firstDraft);
  await expect(paper).toBeEnabled();
  await page.goto(release);
  const rows = builds.getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "R1E1" })).toContainText(/Ruth, \d+ pages/);
  await expect(rows.filter({ hasText: "Draft" })).toContainText(
    "100 × 160 mm, coil-bound, 14 pt, not built yet",
  );
  await page.screenshot({ ...shot("release-builds"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ ...shot("release-builds-phone"), fullPage: true });
  if (size) await page.setViewportSize(size);

  // Delete, at the bottom of a build's page, asks first and leaves the release.
  await rows.getByRole("link", { name: /R1E1/ }).click();
  await expect(page).toHaveURL(built);
  await page.waitForLoadState("networkidle");
  const remove = page.getByRole("button", { name: "Delete" });
  const sure = page.getByRole("alertdialog", { name: "Delete this build?" });
  await remove.click();
  await expect(sure).toContainText("R1E1 is published.");
  await page.screenshot(shot("release-build-delete"));
  await sure.getByRole("button", { name: "Cancel" }).click();
  await expect(sure).toBeHidden();
  await expect(page).toHaveURL(built);
  await remove.click();
  await sure.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(release);
  await expect(rows).toHaveCount(1);

  // Bible printing lists it on its edition's card, and its name there leads back to it.
  await page.goto("/bible-printing");
  await expect(page.getByRole("heading", { name: "Releases", level: 2 })).toBeVisible();
  const releases = page.getByRole("list", { name: "Releases" });
  await expect(releases.getByRole("link")).toHaveText(["R1 · Sermons"]);
  await page.screenshot(shot("bible-printing-releases"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot(shot("bible-printing-releases-phone"));
  if (size) await page.setViewportSize(size);
  await releases.getByRole("link", { name: "R1 · Sermons" }).click();
  await expect(page).toHaveURL(release);
  await expect(name).toHaveValue("Sermons");
  // The rest of the card still opens the edition.
  await page.goto("/bible-printing");
  await page.locator(".compilation-card .edition-source").click({ force: true });
  await expect(page).toHaveURL(edition);

  // A second release can't take the first one's name.
  await page.goto(edition);
  await page.waitForLoadState("networkidle");
  await openNew();
  await name.fill("Sermons");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.locator("form [role=alert]")).toHaveText(
    "This edition already has a release with that name.",
  );

  const none = await page.goto(`${edition}/releases/00000000-0000-7000-8000-000000000000`);
  expect(none?.status()).toBe(404);
});
