import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress } from "../e2e/support.ts";
import { makeEdition, shot } from "./support.ts";

arriveFromOwnAddress();

/**
 * Lessons B3 to B7 (guide/en-NZ/release-editor.html, choose-books.html, binding-and-size.html,
 * generate-pages.html, make-copy.html). One edition is walked through in order.
 */
test("the release editor, from its tools to a copy", async ({ page }) => {
  test.setTimeout(600_000);
  await makeEdition(page);
  const tool = (name: string) => page.getByRole("button", { name, exact: true });
  const rail = page.getByRole("complementary").first();

  // B3: the tools at a glance.
  await tool("Design").click();
  const [design, content, arrange, compile] = [
    tool("Design"),
    tool("Content"),
    tool("Arrange"),
    tool("Compile"),
  ];
  await shot(page, {
    name: "editor-tools",
    around: [rail],
    callouts: [
      { on: design, n: 1 },
      { on: content, n: 2 },
      { on: arrange, n: 3 },
      { on: compile, n: 4 },
    ],
  });

  // The whole editor, for "You should see": a preview of the whole Bible, from Genesis 1.
  await content.click();
  await tool("Books").click();
  await page.getByRole("checkbox", { name: "Revelation", exact: true }).uncheck();
  await page.getByRole("button", { name: "Regenerate preview" }).click();
  await design.click();
  await expect(page.getByRole("img", { name: "Page 1" }).first()).toBeVisible({ timeout: 300_000 });
  await page.waitForTimeout(4_000);
  // The card asking for the pages to be generated would cover the page: it is hidden for this picture.
  await page.getByRole("button", { name: "Generate pages" }).evaluate((el) => {
    (el.parentElement as HTMLElement).style.display = "none";
  });
  await shot(page, { name: "editor-full", around: [page.locator("main")], pad: 12 });
  await page
    .getByRole("checkbox", { name: "Revelation", exact: true })
    .check()
    .catch(() => {});

  // B4: choose the books. Only Ruth and Jonah stay, so the pages made later take a moment.
  await content.click();
  const books = tool("Books");
  await books.click();
  for (const section of ["Old Testament", "New Testament", "Additional writings"]) {
    await page.getByRole("checkbox", { name: `All of ${section}` }).uncheck();
  }
  await page.getByRole("checkbox", { name: "Ruth", exact: true }).check();
  await page.getByRole("checkbox", { name: "Jonah", exact: true }).check();
  const ruth = page.getByRole("checkbox", { name: "Ruth", exact: true });
  const otAll = page.getByRole("checkbox", { name: "All of Old Testament" });
  const ruthHandle = page.getByRole("button", { name: /^Move.*Ruth/ });
  await ruth.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot(page, {
    name: "books-choose",
    around: [otAll, ruth],
    callouts: [
      { on: otAll, n: 2 },
      { on: ruth, n: 3 },
      { on: ruthHandle, n: 4 },
    ],
  });

  // B5: page size and binding.
  await design.click();
  const pageTool = tool("Page");
  await pageTool.click();
  const size = page.getByRole("button", { name: /^Page size/ });
  await size.click();
  await shot(page, {
    name: "design-page-size",
    around: [design, page.getByRole("region", { name: "Page size" })],
    callouts: [
      { on: pageTool, n: 2 },
      { on: size, n: 3 },
    ],
  });
  await tool("Paper").click();
  const binding = page.getByRole("button", { name: /^Binding/ });
  await binding.click();
  await shot(page, {
    name: "design-binding",
    around: [tool("Paper"), page.getByRole("region", { name: "Binding" })],
    callouts: [
      { on: tool("Paper"), n: 4 },
      { on: binding, n: 5 },
    ],
  });

  // B6: the preview, then the pages.
  const regenerate = page.getByRole("button", { name: "Regenerate preview" });
  await shot(page, {
    name: "preview-regenerate",
    around: [page.getByRole("region", { name: "Preview" })],
    callouts: [{ on: regenerate, n: 1 }],
  });
  await regenerate.click();
  await expect(regenerate).toBeHidden({ timeout: 480_000 });
  await expect(page.getByRole("button", { name: "Generate pages" })).toBeHidden({
    timeout: 480_000,
  });
  await arrange.click();
  const generate = page.getByRole("button", { name: "Generate pages" });
  await expect(generate).toBeEnabled({ timeout: 120_000 });
  await shot(page, {
    name: "generate-before",
    around: [rail, generate],
    callouts: [{ on: generate, n: 1 }],
  });
  await generate.click();
  await expect(generate).toBeHidden({ timeout: 480_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(10_000);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("That file isn't ready yet.")).toBeHidden();
  await shot(page, {
    name: "generate-done",
    around: [rail, page.getByText("Title page"), page.getByText("Jonah", { exact: true }).last()],
    pad: 120,
  });

  // B7: make a copy.
  const actions = page.getByRole("button", { name: "Release actions", exact: true });
  await actions.click();
  const copy = page.getByRole("menuitem", { name: "Make a copy" });
  await shot(page, {
    name: "copy-menu",
    around: [actions, copy],
    callouts: [
      { on: actions, n: 1 },
      { on: copy, n: 2 },
    ],
    keepFocus: true,
  });
  await copy.click();
  const dialog = page.getByRole("dialog", { name: "Make a copy" });
  await expect(dialog).toBeVisible();
  const name = dialog.getByRole("textbox").first();
  await name.fill("Pocket size");
  const create = dialog.getByRole("button", { name: /^(Create|Copy|Make a copy)$/ });
  await shot(page, {
    name: "copy-dialog",
    around: [dialog],
    callouts: [
      { on: name, n: 3 },
      { on: create, n: 4 },
    ],
  });
  await create.click();
  await expect(page.getByText("Pocket size").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await shot(page, { name: "copy-done", around: [page.locator("main")] });
});
