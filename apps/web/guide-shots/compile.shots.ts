// cspell:ignore pdfs
import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress } from "../e2e/support.ts";
import { makeEdition, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson D1, "Make the PDF files" (guide/en-NZ/make-pdfs.html), and the preview of generate-pages. */
test("compile a short book into its PDFs", async ({ page }) => {
  test.setTimeout(600_000);
  await makeEdition(page);
  const tool = (n: string) => page.getByRole("button", { name: n, exact: true });
  await tool("Content").click();
  await tool("Books").click();
  for (const s of ["Old Testament", "New Testament", "Additional writings"])
    await page.getByRole("checkbox", { name: `All of ${s}` }).uncheck();
  await page.getByRole("checkbox", { name: "Ruth", exact: true }).check();
  await page.getByRole("button", { name: "Regenerate preview" }).click();
  await tool("Arrange").click();
  const generate = page.getByRole("button", { name: "Generate pages" });
  await expect(generate).toBeEnabled({ timeout: 120_000 });
  await generate.click();
  await expect(generate).toBeHidden({ timeout: 480_000 });
  await page.waitForTimeout(10_000);
  await page.reload();
  await page.waitForLoadState("networkidle");

  const compile = tool("Compile");
  await compile.click();
  const download = tool("Download");
  await download.click();
  const cover = page.getByRole("link", { name: "Download the Cover PDF" });
  const print = page.getByRole("link", { name: "Download the Print PDF" });
  const read = page.getByRole("link", { name: "Download the Read PDF" });
  await expect(print).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(3_000);
  // A wider left column for this picture, so the summary's values stay on one line.
  const wide = await page.addStyleTag({
    content: ".edition-editor { grid-template-columns: 30rem minmax(0, 1fr) !important; }",
  });
  const rail = page.getByRole("complementary").first();
  await shot(page, {
    name: "compile-download",
    around: [rail],
    callouts: [
      { on: compile, n: 1 },
      { on: download, n: 2 },
      { on: cover, n: 3 },
      { on: print, n: 4 },
      { on: read, n: 5 },
    ],
  });
  await wide.evaluate((el) => el.remove());
  await shot(page, {
    name: "preview-ruth",
    around: [page.getByRole("region", { name: "Preview" })],
    callouts: [{ on: page.locator("label", { hasText: "Quick" }), n: 1 }],
  });
});
