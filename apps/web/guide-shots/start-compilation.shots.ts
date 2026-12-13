import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress, openNewCompilation } from "../e2e/support.ts";
import { guideSignUp, shot } from "./support.ts";

arriveFromOwnAddress();

/** Lesson A2, "Start a compilation" (guide/en-NZ/start-compilation.html), step by step. */
test("start a compilation and choose its base translation", async ({ page }) => {
  await guideSignUp(page);

  // 1. The compilations page, with nothing made yet.
  await page.goto("/compilations");
  await expect(page.getByText("You haven't made a compilation yet.")).toBeVisible();
  const add = page.getByRole("button", { name: "New compilation" });
  await shot(page, {
    name: "compilation-new-card",
    around: [page.getByRole("heading", { level: 1 }), add],
    callouts: [{ on: add, n: 1 }],
  });

  // 2. The form: a title, an abbreviation and the translation it starts from.
  await openNewCompilation(page);
  const dialog = page.getByRole("dialog", { name: "New compilation" });
  const title = dialog.getByRole("textbox", { name: "Title" });
  await title.fill("My Bible");
  const abbreviation = dialog.getByRole("textbox", { name: "Abbreviation" });
  await abbreviation.fill("MYB");
  const base = dialog.getByRole("combobox", { name: "Base translation" });
  await base.selectOption("eng-web");
  const create = dialog.getByRole("button", { name: "Create" });
  await shot(page, {
    name: "compilation-new-form",
    around: [dialog],
    callouts: [
      { on: title, n: 2 },
      { on: abbreviation, n: 3 },
      { on: base, n: 4 },
      { on: create, n: 5 },
    ],
  });
  await create.click();

  // The editor, with the whole Bible in the translation chosen.
  await expect(page).toHaveURL(/\/compilations\/myb$/, { timeout: 15_000 });
  const heading = page.getByRole("heading", { name: "My Bible", level: 1 });
  await expect(heading).toBeVisible();
  await expect(page.getByRole("tabpanel")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, {
    name: "compilation-editor",
    around: [heading, page.getByRole("tab", { name: "Old Testament" }), page.getByRole("tabpanel")],
    pad: 12,
  });
});
