import { expect, test } from "@playwright/test";
import {
  arriveFromOwnAddress,
  openEditorDialog,
  openNewCompilation,
  shot,
  signUp,
} from "./support.ts";

arriveFromOwnAddress();

// fixme: *Build PDF* is off the compilation page, and its modal (`BuildPdfModal`) is on no page.
// The release pages that build PDFs now are parked too (releases.spec.ts). What this covers
// (a scope, the file list, rebuilding) waits for a page that offers it. Update the way in then,
// and add an edition before the first build: none is made automatically.
test.fixme("book-designer.md §9: build a PDF of part of a compilation, and download the book and its sources", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("Printed Words");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("Print");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-kjv");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/compilations\/print$/, { timeout: 15_000 });

  await openEditorDialog(page, "Build PDF", "Print as a PDF");
  await expect(page.getByText("No PDFs built yet.")).toBeVisible();
  await page.getByRole("textbox", { name: "Books or chapters (optional)" }).fill("Ruth");
  await page.getByRole("button", { name: "Build a PDF" }).click();
  const builds = page.locator(".pdf-builds");
  await expect(builds).toContainText(/Waiting to be built|Building…/);
  // One at a time: the button waits for this build.
  await expect(page.getByRole("button", { name: "Build a PDF" })).toBeDisabled();

  // The worker builds it; the page follows without a reload.
  await expect(builds).toContainText(/Ready: \d+ pages, spine [\d.]+ mm/, { timeout: 120_000 });
  await page.screenshot(shot("pdf-builds"));

  // Fetched from the page, which reaches the web app as the browser does (with the session).
  const download = (name: string) =>
    builds.getByRole("link", { name }).evaluate(async (a: HTMLAnchorElement) => {
      const res = await fetch(a.href);
      const bytes = new Uint8Array(await res.arrayBuffer());
      return {
        status: res.status,
        type: res.headers.get("content-type"),
        start: new TextDecoder().decode(bytes.subarray(0, 200)),
      };
    });
  const pdf = await download("Book (PDF)");
  expect(pdf).toMatchObject({ status: 200, type: "application/pdf" });
  expect(pdf.start.startsWith("%PDF-")).toBe(true);
  const json = await download("Book description (JSON)");
  expect(json.start).toContain('"title":"Printed Words","subtitle":"Ruth"');
  await expect(builds.getByRole("link", { name: "Cover (PDF)" })).toBeVisible();
  await expect(builds.getByRole("link", { name: "Book layout (Typst source)" })).toBeVisible();

  // book-designer.md §4, §8: a second edition has its own page size and binding, and its builds
  // are made in it; a build can be made again from the files it kept.
  await page.getByRole("button", { name: "Add an edition" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Pocket");
  await page.getByRole("combobox", { name: "Page size" }).selectOption("127x203");
  await page.getByRole("combobox", { name: "Binding" }).selectOption("coil");
  await page.getByRole("checkbox", { name: /Print past the edge/ }).check();
  await page.screenshot(shot("pdf-edition-form"));
  await page.getByRole("button", { name: "Save edition" }).click();
  await expect(
    page.getByText("127 × 203 mm, coil-bound, paper 0.0399 mm a page, 3 mm bleed"),
  ).toBeVisible();

  await page.getByRole("combobox", { name: "Edition" }).selectOption({ label: "Pocket" });
  await page.getByRole("textbox", { name: "Books or chapters (optional)" }).fill("Ruth 1");
  await page.getByRole("button", { name: "Build a PDF" }).click();
  const pocket = builds.locator("li", { hasText: "Pocket" }).first();
  await expect(pocket).toContainText(/Ready: \d+ pages?, spine 0 mm/, { timeout: 120_000 });
  const description = await pocket
    .getByRole("link", { name: "Book description (JSON)" })
    .evaluate(async (a: HTMLAnchorElement) => (await fetch(a.href)).text());
  expect(JSON.parse(description).format).toMatchObject({
    width: 127,
    height: 203,
    binding: "coil",
  });

  await pocket.getByRole("button", { name: "Build again" }).click();
  const again = builds.locator("li", { hasText: "A rebuild" }).first();
  await expect(again).toContainText(/Ready: \d+ pages?, spine 0 mm/, { timeout: 120_000 });
  await expect(again).toContainText("Made with typst");
  await page.screenshot(shot("pdf-builds-editions"));

  // An edition and its builds can be deleted, after asking.
  await page
    .locator(".editions li", { hasText: "Pocket" })
    .getByRole("button", { name: "Delete" })
    .click();
  await page
    .getByRole("alertdialog", { name: "Delete this edition?" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText("127 × 203 mm, coil-bound")).toHaveCount(0);
  await expect(builds.getByText("Pocket")).toHaveCount(0);
});
