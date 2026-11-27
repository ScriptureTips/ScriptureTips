import { expect as baseExpect, type Page, test } from "@playwright/test";
import {
  arriveFromOwnAddress,
  expectModesApartFromStudy,
  openNewCompilation,
  openStudy,
  rememberStudyWindow,
  shot,
  signUp,
} from "./support.ts";

arriveFromOwnAddress();

// The desktop layout; a phone's compare and edit modes are in reading-area-phone.spec.ts.
test.skip(({ isMobile }) => isMobile, "Phones have their own layout and tests.");

// Chapter changes and saves wait on the API, which is slow while the whole suite runs at once.
const expect = baseExpect.configure({ timeout: 15_000 });

async function create(page: Page, title: string, abbreviation: string) {
  await signUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await page.getByRole("textbox", { name: "Abbreviation" }).fill(abbreviation);
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-kjv");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(new RegExp(`/compilations/${abbreviation.toLowerCase()}$`), {
    timeout: 15_000,
  });
}

/** Waits until the page's scripts have run, so a select's change reaches them. */
const settled = (page: Page) => page.waitForLoadState("networkidle");

/** An element's left edge in the window. */
const leftOf = (l: import("@playwright/test").Locator) =>
  l.evaluate((e) => Math.round(e.getBoundingClientRect().left));

const reading = (page: Page) => page.getByRole("region", { name: /\d$/ });

test("vision §3.1: read a compilation a chapter at a time, chosen from its books", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await create(page, "Reading Plan", "Plan");
  // The first chapter of the first book, read.
  await expect(reading(page).getByRole("heading", { name: "Genesis 1", level: 2 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Read" })).toHaveAttribute("aria-current", "page");
  await expect(reading(page)).toContainText("In the beginning God created the heaven");
  await page.screenshot(shot("reading-area-read"));

  // A book from the tabs opens at chapter 1; the chapter controls move through it.
  await page
    .getByRole("tabpanel")
    .locator("li > a")
    .filter({ hasText: /^Exodus / })
    .click();
  await expect(page).toHaveURL(/\?book=Exod&chapter=1&mode=read$/);
  await expect(reading(page).getByRole("heading", { name: "Exodus 1" })).toBeVisible();
  // Moving between chapters swaps the chapter without reloading the page.
  await settled(page);
  await page.evaluate(() => {
    (window as { stayed?: boolean }).stayed = true;
  });
  await page.getByRole("link", { name: "Next: Exodus 2" }).click();
  await expect(page).toHaveURL(/chapter=2/);
  await expect(reading(page).getByRole("heading", { name: "Exodus 2" })).toBeVisible();
  // Hovering the chapter number (or focusing it) lists every chapter.
  const list = page.getByRole("navigation", { name: "Chapters" });
  await expect(list).toBeHidden();
  await reading(page).getByRole("button", { name: "2", exact: true }).hover();
  await expect(list).toBeVisible();
  await expect(list.getByRole("link", { name: "2", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.screenshot(shot("reading-area-chapters"));
  await list.getByRole("link", { name: "20", exact: true }).click();
  await expect(page).toHaveURL(/chapter=20/);
  await expect(reading(page).getByRole("heading", { name: "Exodus 20" })).toBeVisible();
  expect(await page.evaluate(() => (window as { stayed?: boolean }).stayed)).toBe(true);
  await expect(list).toBeHidden();
  await expect(reading(page).getByRole("heading", { name: "Exodus 20" })).toBeVisible();
  await page.getByRole("link", { name: "Previous: Exodus 19" }).click();
  await expect(reading(page).getByRole("heading", { name: "Exodus 19" })).toBeVisible();
  // The address keeps the place.
  await page.reload();
  await expect(reading(page).getByRole("heading", { name: "Exodus 19" })).toBeVisible();
});

test("vision §3.1: compare a chapter verse by verse beside translations remembered with it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await create(page, "Side by Side", "Side");
  await settled(page);
  // While the mode's content loads (held back here), its button spins and the chapter dims.
  let releaseMode = () => {};
  const heldMode = new Promise<void>((r) => {
    releaseMode = r;
  });
  await page.route("**/compilations/side?**", async (route) => {
    if (route.request().headers()["rsc"]) await heldMode;
    // A prefetch still held when the route is removed is already done with.
    await route.continue().catch(() => {});
  });
  const compare = page.getByRole("navigation", { name: "Reading mode" }).getByRole("link", {
    name: "Compare",
  });
  await compare.click();
  await expect(compare.locator(".link-pending")).toBeVisible();
  await expect
    .poll(() => page.locator(".reading-columns").evaluate((e) => getComputedStyle(e).opacity))
    .toBe("0.45");
  await page.screenshot({ ...shot("reading-area-mode-loading"), fullPage: false });
  releaseMode();
  await expect(page).toHaveURL(/mode=compare/, { timeout: 15_000 });
  await expect(page.locator(".link-pending")).toHaveCount(0, { timeout: 15_000 });
  await page.unroute("**/compilations/side?**");
  const table = page.getByRole("table", { name: "Genesis 1" });
  await expect(table.getByRole("columnheader")).toHaveCount(4);
  await expect(table.getByRole("columnheader").first()).toHaveText("Side");

  await settled(page);
  // While the new translation loads (held back here), its column is greyed with a status.
  let release = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/compilations/side**", async (route) => {
    if (route.request().headers()["rsc"]) await held;
    // A prefetch still held when the route is removed is already done with.
    await route.continue().catch(() => {});
  });
  const first = page.getByRole("combobox", { name: "Translation for column 1" });
  await first.selectOption("leb");
  const column = page.getByRole("table").getByRole("columnheader").nth(1);
  await expect(column.getByRole("status")).toHaveText("Loading…");
  await expect(column).toHaveClass(/compare-loading/);
  await expect(first).toHaveValue("leb");
  await expect(table.locator("td.compare-loading").first()).toBeVisible();
  await page.screenshot({ ...shot("reading-area-column-loading"), fullPage: false });
  release();
  await expect(column.getByRole("status")).toBeHidden({ timeout: 15_000 });
  await expect(table.locator(".compare-loading")).toHaveCount(0);
  await page.unroute("**/compilations/side**");
  await expect(first).toHaveValue("leb");
  await expect(column).toContainText("LEB");
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Translation for column 1" })).toHaveValue("leb");

  // Each row starts level across the columns.
  const row = table.getByRole("row").nth(3);
  const tops = await row
    .getByRole("cell")
    .evaluateAll((cells) => cells.map((c) => Math.round(c.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await expect(row.getByRole("cell").nth(1)).toContainText("3");
  await page.screenshot(shot("reading-area-compare"));

  // A fourth translation: the table scrolls sideways, the compilation's column held at the left.
  // Its + adds a column after it, with the first translation not shown yet.
  const plus = table.getByRole("button", { name: /^Add a column after the / }).first();
  await expect(plus).toHaveAttribute("title", "Add a column after this one");
  // The new column is drawn at once, greyed and loading, before it's saved and loaded.
  let releaseAdd = () => {};
  const heldAdd = new Promise<void>((r) => {
    releaseAdd = r;
  });
  await page.route("**/compilations/side**", async (route) => {
    if (route.request().headers()["rsc"]) await heldAdd;
    // A prefetch still held when the route is removed is already done with.
    await route.continue().catch(() => {});
  });
  await plus.click();
  await expect(table.getByRole("columnheader")).toHaveCount(5, { timeout: 1_000 });
  const added = table.getByRole("columnheader").nth(2);
  await expect(added).toHaveClass(/compare-adding/);
  await expect(added.getByRole("status")).toHaveText("Loading…");
  await page.screenshot({ ...shot("reading-area-column-adding"), fullPage: false });
  releaseAdd();
  await expect(table.locator(".compare-adding")).toHaveCount(0, { timeout: 15_000 });
  await page.unroute("**/compilations/side**");
  await expect(table.getByRole("columnheader")).toHaveCount(5);
  await expect(page.getByRole("combobox", { name: "Translation for column 1" })).toHaveValue("leb");
  await expect(page.getByRole("combobox", { name: "Translation for column 2" })).not.toHaveValue(
    "leb",
  );
  const pane = page.locator(".compare-pane");
  const overflows = () =>
    pane.evaluate((e) => (e.querySelector("table")?.offsetWidth ?? 0) > e.clientWidth);
  expect(await overflows()).toBe(true);
  // A scrollbar above the table, always shown, slides it; the compilation's column stays put.
  const scrollbar = page.locator(".compare-scrollbar");
  await expect(scrollbar).toBeVisible();
  const ownLeft = () => leftOf(table.getByRole("columnheader").first());
  const nextLeft = () => leftOf(table.getByRole("columnheader").nth(1));
  const [own, next] = [await ownLeft(), await nextLeft()];
  // (With four columns it slides by at most a quarter of the box: 300px here.)
  await scrollbar.evaluate((e) => e.scrollTo(150, 0));
  await expect.poll(nextLeft).toBe(next - 150);
  expect(await ownLeft()).toBe(own);
  // A sideways wheel over the table slides it too, and the page doesn't scroll down inside it.
  await table.getByRole("row").nth(1).hover();
  await page.mouse.wheel(100, 0);
  await expect.poll(nextLeft).toBe(next - 250);
  expect(await pane.evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
  await page.screenshot({ ...shot("reading-area-compare-four"), fullPage: false });
  await page.reload();
  await expect(table.getByRole("columnheader")).toHaveCount(5);
  await settled(page);
  // Tabbing to the last column slides it into view.
  const lastSelect = table.getByRole("combobox", { name: "Translation for column 4" });
  await lastSelect.focus();
  await expect
    .poll(async () => {
      const r = await lastSelect.boundingBox();
      const box = await pane.boundingBox();
      return r && box ? r.x + r.width <= box.x + box.width : false;
    })
    .toBe(true);
  // Removing it goes back to three, which fit.
  await expect(
    table.getByRole("button", { name: /^Remove the .* column$/ }).last(),
  ).toHaveAttribute("title", "Remove this column");
  await table
    .getByRole("button", { name: /^Remove the .* column$/ })
    .last()
    .click();
  await expect(table.getByRole("columnheader")).toHaveCount(4, { timeout: 15_000 });
  expect(await overflows()).toBe(false);

  // Scrolled down, the modes and the chapter bar stay at the top, the headings under them.
  await table.getByRole("row").nth(20).scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 600);
  const top = (l: import("@playwright/test").Locator) =>
    l.evaluate((e) => Math.round(e.getBoundingClientRect().top));
  const bar = page.locator(".reading-bar");
  expect(await top(page.getByRole("navigation", { name: "Reading mode" }))).toBeLessThan(20);
  expect(await top(bar)).toBeLessThan(80);
  const barBottom = await bar.evaluate((e) => e.getBoundingClientRect().bottom);
  const headTop = await top(table.getByRole("columnheader").first());
  expect(headTop).toBeGreaterThanOrEqual(Math.floor(barBottom));
  expect(headTop - barBottom).toBeLessThan(20);
  await page.screenshot({ ...shot("reading-area-compare-scrolled"), fullPage: false });
});

test("vision §3.1: take verses into the compilation by click and Shift-click", async ({ page }) => {
  test.setTimeout(120_000);
  await create(page, "Taking Verses", "Take");
  await page
    .getByRole("navigation", { name: "Reading mode" })
    .getByRole("link", { name: "Edit" })
    .click();
  await settled(page);
  await page.getByRole("combobox", { name: "Translation for column 1" }).selectOption("leb");
  const table = page.getByRole("table", { name: "Genesis 1" });
  await expect(table.getByRole("button", { name: /^Take from the LEB/ }).first()).toBeVisible();
  const own = (verse: number) => table.getByRole("row").nth(verse).getByRole("cell").first();
  const leb = (verse: number) =>
    table
      .getByRole("row")
      .nth(verse)
      .getByRole("button", { name: /^Take from the LEB/ });

  // A click takes the verse at once.
  await leb(1).click();
  await expect(own(1)).toContainText("LEB", { timeout: 30_000 });
  await expect(reading(page).getByRole("status")).toContainText("Took 1 verse.");

  await leb(3).click();
  await expect(own(3)).toContainText("LEB", { timeout: 30_000 });
  await expect(own(2)).not.toContainText("LEB");

  // With Shift held, the first and last of a run, taken when Shift is let go.
  await page.keyboard.down("Shift");
  await leb(6).click();
  await expect(leb(6)).toHaveAttribute("aria-pressed", "true");
  await expect(own(6)).not.toContainText("LEB");
  await leb(8).click();
  await expect(leb(7)).toHaveAttribute("aria-pressed", "true");
  await page.screenshot(shot("reading-area-edit-picked"));
  await page.keyboard.up("Shift");
  for (const v of [6, 7, 8]) await expect(own(v)).toContainText("LEB", { timeout: 30_000 });
  await expect(own(9)).not.toContainText("LEB");

  // Escape drops what's picked.
  await page.keyboard.down("Shift");
  await leb(10).click();
  await expect(leb(10)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await page.keyboard.up("Shift");
  await expect(leb(10)).toHaveAttribute("aria-pressed", "false");
  await expect(own(10)).not.toContainText("LEB");

  // The composition counts them.
  await expect(page.getByRole("figure").getByRole("listitem")).toHaveText([/^KJV/, /^LEB/], {
    timeout: 30_000,
  });
  await page.screenshot(shot("reading-area-edit"));
});

test("vision §3.1: give the chapter in edit mode a new translation from its menu, after a warning", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Whole Chapter", "Chap");
  await page
    .getByRole("navigation", { name: "Reading mode" })
    .getByRole("link", { name: "Edit" })
    .click();
  const table = page.getByRole("table", { name: "Genesis 1" });
  const own = (verse: number) => table.getByRole("row").nth(verse).getByRole("cell").first();
  const menu = table.getByRole("button", { name: "Options for Genesis 1" });
  await expect(menu).toBeVisible();
  await settled(page);

  // Dismissing the warning changes nothing.
  await menu.click();
  await expect(
    page.getByRole("menu", { name: "Change the translation of Genesis 1" }),
  ).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^KJV:.*\(current\)$/ })).toBeVisible();
  // Nothing covers it, even where it reaches over the sticky headings: each item shown is on top.
  for (const item of await page.getByRole("menuitem").all()) {
    const onTop = await item.evaluate((e) => {
      const r = e.getBoundingClientRect();
      const box = e.closest("[role=menu]")?.getBoundingClientRect();
      const y = r.top + r.height / 2;
      // Items scrolled out of the menu's own box aren't shown.
      if (!box || y <= box.top || y >= box.bottom) return true;
      return e.contains(document.elementFromPoint(r.left + r.width / 2, y));
    });
    expect(onTop).toBe(true);
  }
  // Of the window only: a full-page shot resizes it, which closes the menu.
  await page.screenshot({ ...shot("reading-area-chapter-menu"), fullPage: false });
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("menuitem", { name: /^LEB:/ }).click();
  await expect(own(1)).not.toContainText("LEB");

  // Accepting it gives every verse of the chapter the new translation.
  page.once("dialog", (d) => {
    expect(d.message()).toContain("Use the LEB: Lexham English Bible for the whole of Genesis 1?");
    void d.accept();
  });
  await page.getByRole("menuitem", { name: /^LEB:/ }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  for (const v of [1, 15, 31]) await expect(own(v)).toContainText("LEB", { timeout: 30_000 });
  await menu.click();
  await expect(page.getByRole("menuitem", { name: /^LEB:.*\(current\)$/ })).toBeVisible();
  // The book tabs still show Genesis from its book's source.
  await expect(
    page
      .getByRole("tabpanel")
      .locator("li > a")
      .filter({ hasText: /^Genesis / }),
  ).toHaveText("Genesis KJV");
});

test("vision §3.1: read mode's link under the chapter bar reads another translation whole, and back", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await create(page, "Reading Others", "Others");
  await page.goto("/compilations/others?book=Gen&chapter=1&mode=read");
  // Settled, so the link answers a click.
  await page.waitForLoadState("networkidle");
  const area = reading(page);
  await expect(area).toContainText("In the beginning God created the heaven and the earth.");

  await expectModesApartFromStudy(page);

  // The link names the compilation while it's read.
  const toggle = page.getByRole("button", { name: /^Translation to read/ });
  await expect(toggle).toHaveText("Reading Others (Others)");
  // It looks like a link, under the chapter bar, inset a little from its right edge.
  await expect(toggle).toHaveCSS("text-decoration-line", "underline");
  await expect(toggle).toHaveCSS("border-top-style", "none");
  // A down arrow follows the name, to show it opens a list.
  await expect(toggle.locator("svg")).toBeVisible();
  const [bar, link] = [
    await page.locator(".reading-bar").boundingBox(),
    await toggle.boundingBox(),
  ];
  if (!bar || !link) throw new Error("The bar and the link aren't on screen.");
  expect(link.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(bar.x + bar.width - (link.x + link.width)).toBeCloseTo(12, 0);
  await toggle.click();
  const menu = page.getByRole("menu", { name: "Read" });
  await expect(
    menu.getByRole("menuitemradio", { name: /^Others: Reading Others/ }),
  ).toHaveAttribute("aria-checked", "true");
  await page.screenshot(shot("reading-area-read-choice"));
  // Held back a moment, so the spinner can be seen while it loads.
  await page.route(/read=bsb/, async (route) => {
    await new Promise((done) => setTimeout(done, 1_000));
    // A prefetch still held when the route is removed is already done with.
    await route.continue().catch(() => {});
  });
  await menu.getByRole("menuitemradio", { name: /^BSB:/ }).click();
  await expect(menu).toBeHidden();
  await expect(toggle.locator(".spinner")).toBeVisible();
  await expect(page).toHaveURL(/book=Gen&chapter=1&mode=read&read=bsb/);
  await expect(toggle.locator(".spinner")).toBeHidden();
  await page.unroute(/read=bsb/);
  await expect(area).toContainText("In the beginning God created the heavens and the earth.");
  // The link names it.
  await expect(
    page.getByRole("button", {
      name: "Translation to read: reading Berean Standard Bible (BSB)",
    }),
  ).toHaveText("Berean Standard Bible (BSB)");

  // The chapter links and the book tabs keep reading it; compare and edit don't.
  await page.getByRole("link", { name: "Next: Genesis 2" }).click();
  await expect(page).toHaveURL(/chapter=2&mode=read&read=bsb/);
  await expect(page.getByRole("link", { name: /^Exodus/ }).first()).toHaveAttribute(
    "href",
    /read=bsb/,
  );
  await expect(
    page.getByRole("navigation", { name: "Reading mode" }).getByRole("link", { name: "Compare" }),
  ).not.toHaveAttribute("href", /read=/);

  // Back to the compilation.
  await page.getByRole("button", { name: /^Translation to read/ }).click();
  await menu.getByRole("menuitemradio", { name: /^Others:/ }).click();
  await expect(page).toHaveURL(/chapter=2&mode=read$/);
  await expect(
    page.getByRole("button", { name: "Translation to read: reading Reading Others (Others)" }),
  ).toHaveText("Reading Others (Others)");
});

test("vision §3.1: in edit mode, a click on the compilation's verse changes its wording in place", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await create(page, "In Place", "Place");
  await page.goto("/compilations/place?book=Gen&chapter=1&mode=edit");
  const own = page.locator("td.compare-own");
  await own.first().getByRole("button").click();
  const box = page.getByRole("textbox", { name: "The wording of Genesis 1:1" });
  await expect(box).toHaveValue("In the beginning God created the heaven and the earth.");
  await expect(box).toBeFocused();
  // The other verses fade while it's changed, and come back after.
  const rows = page.locator(".compare-grid tbody tr");
  await expect(rows.first()).toHaveCSS("opacity", "1");
  await expect(rows.nth(1)).toHaveCSS("opacity", "0.5");
  // Its number stays, and the first line starts after it.
  await expect(own.first().locator(".verse-in-place-number")).toHaveText(/^1/);
  expect(
    await box.evaluate((el) => Number.parseFloat(getComputedStyle(el).textIndent)),
  ).toBeGreaterThan(0);
  await page.screenshot(shot("reading-area-edit-in-place"));

  // Escape leaves it as it was.
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(rows.nth(1)).toHaveCSS("opacity", "1");

  // Unchanged, leaving it saves nothing.
  await own.first().getByRole("button").click();
  await expect(box).toBeFocused();
  await page.getByRole("heading", { name: "Genesis 1" }).click();
  await expect(box).toBeHidden();
  await expect(own.first()).not.toContainText("Corrected");

  // A one-word change, saved by leaving it, is a correction of the KJV.
  await own.first().getByRole("button").click();
  await box.fill("In the beginning God created the heavens and the earth.");
  await page.getByRole("heading", { name: "Genesis 1" }).click();
  await expect(box).toBeHidden();
  await expect(own.first()).toContainText("created the heavens and the earth.");
  await expect(own.first()).toContainText("Corrected from the KJV");

  await own.nth(2).getByRole("button").click();
  const third = page.getByRole("textbox", { name: "The wording of Genesis 1:3" });
  // A bigger change, saved with Enter, is an adaptation.
  await third.fill("Then God spoke: Let light shine out, and light shone.");
  await third.press("Enter");
  await expect(own.nth(2)).toContainText("Let light shine out");
  await expect(own.nth(2)).toContainText("Adapted from the KJV");

  // Compare mode only reads.
  await page.goto("/compilations/place?book=Gen&chapter=1&mode=compare");
  await expect(own.first().getByRole("button")).toHaveCount(0);
});

test("vision §3.2: study mode paints each tagged word by its kind, and moves nothing", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Study Words", "Lexis");
  await page.goto("/compilations/lexis?book=Gen&chapter=4&mode=compare");
  await settled(page);
  await rememberStudyWindow(page);
  const own = page.locator("td.compare-own");
  await expect(own.first()).toContainText("Adam knew Eve his wife");
  await expect(page.locator("td .study-word")).toHaveCount(0);

  // Where everything is, before.
  const boxes = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("td.compare-own, .compare-grid")].map((e) => {
        const r = e.getBoundingClientRect();
        // Where it is on the page, not in the window: the click may scroll.
        return [
          Math.round(r.x + window.scrollX),
          Math.round(r.y + window.scrollY),
          Math.round(r.width),
          Math.round(r.height),
        ];
      }),
    );
  const before = await boxes();

  // The Study button turns study mode on, with its window: the button goes blue and stays.
  const toggle = page.getByRole("button", { name: "Study", exact: true });
  await expect(page.locator(".study-toggle.on")).toHaveCount(0);
  await toggle.click();
  const menu = page.getByRole("dialog", { name: "Study" });
  await expect(menu).toBeVisible();
  // It starts as a bar; expanded, it is the window.
  await menu.getByRole("button", { name: "Expand the study window" }).click();
  await expect(menu).not.toHaveClass(/moving/);
  await expect(page).toHaveURL(/mode=compare&study=1/);
  await expect(page.locator(".study-toggle.on")).toHaveCount(1);
  // The footer's checkbox is for the word types (the colors), on to start with.
  const studySwitch = menu.getByRole("switch", { name: "Show word types" });
  await expect(studySwitch).toBeChecked();
  // The compilation's own column has its tagged words as pieces, by kind.
  const words = own.first().locator(".study-word");
  await expect(words.first()).toBeVisible();
  await expect(own.first().locator('.study-word[data-category="person"]').first()).toContainText(
    "Eve",
  );
  await expect(own.first().locator('.study-word[data-category="verb"]').first()).toBeVisible();
  await expect(page.locator('.study-word[data-category="conjunction"]').first()).toBeVisible();
  // A word carries what it is: its number, and the word in the original language.
  await expect(own.first().locator('.study-word[data-strong="H3045"]').first()).toHaveAttribute(
    "title",
    /יָדַע · H3045/,
  );
  // What the colors mean is the tooltip of the footer's Word types: its words flow along in a row.
  await menu.getByText("Word types", { exact: true }).hover();
  const legend = menu.getByRole("list", { name: /^What the .{6,7} mean$/ });
  await expect(legend).toBeVisible();
  const chips = legend.getByRole("listitem");
  const [first, second] = [await chips.nth(0).boundingBox(), await chips.nth(1).boundingBox()];
  if (!first || !second) throw new Error("The legend isn't on screen.");
  expect(Math.abs(first.y - second.y)).toBeLessThan(3);
  expect(second.x).toBeGreaterThan(first.x);
  // It stays open until it's closed: moving away or clicking elsewhere doesn't close it.
  await page.mouse.move(5, 400);
  await page.mouse.click(5, 400);
  await expect(menu).toBeVisible();
  // Only the KJV family's words are marked: the ASV's tags don't line up with the original.
  const asv = page.locator("td").filter({ hasText: "the man knew Eve" }).first();
  await expect(asv).toBeVisible();
  await expect(asv.locator(".study-word")).toHaveCount(0);

  // Only paint: no text, row or column moved.
  expect(await boxes()).toEqual(before);
  // The colors are backgrounds, not the text's.
  const verb = own.first().locator('.study-word[data-category="verb"]').first();
  expect(await verb.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(
    "rgba(0, 0, 0, 0)",
  );
  expect(await verb.evaluate((e) => getComputedStyle(e).color)).toBe(
    await own.first().evaluate((e) => getComputedStyle(e).color),
  );
  await page.screenshot(shot("reading-area-study"));

  // Words that are one piece of the Hebrew ("freely eat") share a dashed outline.
  await page.goto("/compilations/lexis?book=Gen&chapter=2&mode=compare&study=1");
  const unit = page.locator("td.compare-own .c-study-unit").first();
  await expect(unit).toContainText("freely eat");
  expect(await unit.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("dashed");
  // The chapter links and the modes keep study mode.
  await expect(page.getByRole("link", { name: "Next: Genesis 3" })).toHaveAttribute(
    "href",
    /study=1/,
  );
  await expect(
    page.getByRole("navigation", { name: "Reading mode" }).getByRole("link", { name: "Edit" }),
  ).toHaveAttribute("href", /mode=edit&study=1/);
  await expect(
    page.getByRole("navigation", { name: "Reading mode" }).getByRole("link", { name: "Read" }),
  ).toHaveAttribute("href", /mode=read&study=1/);

  // The checkbox shows and hides the word types only: the words stay marked, study mode stays on.
  await page.goto("/compilations/lexis?book=Gen&chapter=2&mode=compare");
  const again = await openStudy(page);
  const types = again.getByRole("switch", { name: "Show word types" });
  const marked = page.locator("td.compare-own .study-word").first();
  await expect(types).toBeChecked();
  expect(await marked.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(
    "rgba(0, 0, 0, 0)",
  );
  await types.uncheck();
  await expect(marked).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator("td .study-word").first()).toBeVisible();
  await expect(page).toHaveURL(/study=1/);
  await expect(page.locator(".study-toggle.on")).toHaveCount(1);
  // The key goes grey and faded.
  await expect(again.locator(".study-legend .study-word").first()).toHaveCSS("opacity", "0.45");
  // It's remembered: after a reload the word types are still off.
  await page.goto("/compilations/lexis?book=Gen&chapter=2&mode=compare");
  const reopened = await openStudy(page);
  await expect(reopened.getByRole("switch", { name: "Show word types" })).not.toBeChecked();
  await reopened.getByRole("switch", { name: "Show word types" }).check();
  await expect(marked).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

  // The window's × only minimizes it; study mode stays on until the Study button turns it off.
  const studyWindow = page.getByRole("dialog", { name: "Study" });
  await studyWindow.getByRole("button", { name: "Minimise" }).click();
  await expect(studyWindow.getByRole("button", { name: "Expand the study window" })).toBeVisible();
  await expect(studyWindow.getByRole("switch")).toBeHidden();
  await expect(page.locator(".study-toggle.on")).toHaveCount(1);
  await page.getByRole("button", { name: "Study", exact: true }).click();
  await expect(page).not.toHaveURL(/study=1/);
  await expect(page.locator("td .study-word")).toHaveCount(0);
  await expect(page.locator(".study-toggle.on")).toHaveCount(0);
});

/** Drags the mouse across a locator's text, as a person selects it. */
async function dragAcross(page: Page, target: import("@playwright/test").Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Nothing to select.");
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, y, { steps: 6 });
  await page.mouse.up();
}

test("vision §3.2: study mode in the read tab marks the words, moves nothing, and selecting opens the tooltip", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Read Study", "Chapter");
  await page.goto("/compilations/chapter?book=Gen&chapter=4&mode=read");
  await settled(page);
  const columns = page.locator(".reading-columns");
  await expect(columns).toContainText("Adam knew Eve");
  await expect(columns.locator(".study-word")).toHaveCount(0);
  const box = () => columns.evaluate((e) => JSON.stringify(e.getBoundingClientRect().toJSON()));
  const before = await box();

  // The Study button is there in read mode too, and keeps the mode.
  await page.getByRole("button", { name: "Study", exact: true }).click();
  await expect(page).toHaveURL(/mode=read&study=1/);
  await expect(page.locator(".study-toggle.on")).toHaveCount(1);
  const marked = columns.locator('.study-word[data-strong="H2332"]').first();
  await expect(marked).toBeVisible();
  expect(await box()).toEqual(before);

  // Selecting words opens the tooltip, as in the compare table.
  await dragAcross(page, marked);
  const tip = page.getByRole("dialog", { name: "The selected words" });
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("H2332");
  await page.screenshot(shot("reading-area-read-study"));

  // Turning study mode off removes the marks.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Study", exact: true }).click();
  await expect(page).not.toHaveURL(/study=1/);
  await expect(columns.locator(".study-word")).toHaveCount(0);
});

test("vision §3.2: selecting words in study mode opens a tooltip with what they are", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Pick Words", "Pickup");
  // The window starts as the bar, off the columns dragged across below.
  await rememberStudyWindow(page);
  await page.goto("/compilations/pickup?book=Gen&chapter=4&mode=compare&study=1");
  await settled(page);
  const own = page.locator("td.compare-own").first();
  const tip = page.getByRole("dialog", { name: "The selected words" });
  await expect(tip).toBeHidden();

  // Let go of the mouse after selecting a word: the tooltip opens by it.
  await dragAcross(page, own.locator('.study-word[data-strong="H2332"]').first());
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("Eve");
  await expect(tip).toContainText("H2332");
  await expect(tip).toContainText(/[\u0590-\u05FF]{3}/);
  await expect(tip).toContainText(/Used \d+ times? in the original text/);
  await page.screenshot(shot("reading-area-study-tip"));
  // The dictionaries' entries open from it, and a click in it keeps the selection.
  await tip.getByRole("button", { name: "Dictionary" }).click();
  await expect(tip.locator("dt").first()).toBeVisible();
  await expect(tip).toBeVisible();
  // Escape, or a click elsewhere, closes it.
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();

  // Words that aren't marked (another translation's column) say so.
  const asv = page.locator("td").filter({ hasText: "the man knew Eve" }).first();
  // Words in another translation's column, dragged across on its first line.
  const box = await asv.boundingBox();
  if (!box) throw new Error("No ASV column.");
  await page.mouse.move(box.x + 24, box.y + 14);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 24, box.y + 14, { steps: 6 });
  await page.mouse.up();
  await expect(tip).toContainText("No marked words in this selection");
  await page.mouse.click(5, 5);
  await expect(tip).toBeHidden();

  // In edit mode, selecting the compilation's text isn't a click that changes its wording.
  await page.goto("/compilations/pickup?book=Gen&chapter=4&mode=edit&study=1");
  await settled(page);
  const verse = page.locator("td.compare-own").first();
  await dragAcross(page, verse.locator('.study-word[data-strong="H2332"]').first());
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("Eve");
  await expect(page.getByRole("textbox", { name: /^The wording of/ })).toHaveCount(0);
  // With the tooltip open, a click on a verse only closes it: it isn't a take or an edit.
  const asvCell = page.locator("td").filter({ hasText: "the man knew Eve" }).first();
  await asvCell.getByRole("button").first().click();
  await expect(tip).toBeHidden();
  // And it stays closed: the old selection doesn't open it again a moment later.
  await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));
  await expect(tip).toBeHidden();
  await expect(verse).toContainText("Adam knew Eve");
  await expect(page.getByRole("textbox", { name: /^The wording of/ })).toHaveCount(0);
  await dragAcross(page, verse.locator('.study-word[data-strong="H2332"]').first());
  await expect(tip).toBeVisible();
  await verse.getByRole("button").first().click();
  await expect(tip).toBeHidden();
  await expect(page.getByRole("textbox", { name: /^The wording of/ })).toHaveCount(0);
  // With it closed, a plain click still changes the wording.
  await verse.getByRole("button").first().click();
  await expect(page.getByRole("textbox", { name: /^The wording of/ })).toBeVisible();
});

test("vision §3.14: the study window's search finds passages, words and original-language words", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Search Words", "Seek");
  await page.goto("/compilations/seek?book=Gen&chapter=4&mode=compare");
  await settled(page);
  const study = await openStudy(page);
  const field = study.getByRole("combobox", { name: "Search" });
  await expect(field).toBeVisible();

  // Words: the verses that have them (and their other forms), the matched words flagged.
  await field.fill("forgave");
  await field.press("Enter");
  const verses = study.getByRole("heading", { name: "Verses" });
  await expect(verses).toBeVisible();
  await expect(study.locator("mark").first()).toHaveText(/forgave/i);
  await expect(study.getByRole("button", { name: /Luke 7:42/ }).first()).toBeVisible();

  // A reference goes straight to the passage.
  await field.fill("jn 3:16");
  await field.press("Enter");
  await expect(study.getByRole("heading", { name: "Passages" })).toBeVisible();
  await expect(study.getByRole("button", { name: /John 3:16/ }).first()).toContainText(
    "For God so loved the world",
  );

  // A Strong's number, and a gloss, find the original-language word.
  await field.fill("H430");
  await field.press("Enter");
  const words = study.getByRole("heading", { name: "Hebrew and Greek words" });
  await expect(words).toBeVisible();
  await expect(study.getByRole("button", { name: /H0430/ }).first()).toContainText("God");
  await field.fill("mercy");
  await field.press("Enter");
  await expect(study.getByRole("button", { name: /G1656/ }).first()).toContainText("mercy");
  await page.screenshot(shot("reading-area-study-search"));

  // Picking a result marks it, and does nothing more for now.
  const first = study.getByRole("button", { name: /G1656/ }).first();
  await first.click();
  await expect(first).toHaveAttribute("aria-current", "true");
});

test("vision §3.14: an integration drives the search through its API and subscribes to its events", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Drive Search", "Drive");
  await page.goto("/compilations/drive?book=Gen&chapter=4&mode=compare");
  await settled(page);
  const study = await openStudy(page);
  await expect(study.getByRole("combobox", { name: "Search" })).toBeVisible();

  // Subscribe, set the words, and search: the field shows them, and the events arrive.
  await page.evaluate(() => {
    const w = window as unknown as {
      ScriptureTipsSearch: { get(name: string): Record<string, (...a: unknown[]) => unknown> };
      seen: string[];
    };
    const engine = w.ScriptureTipsSearch.get("study");
    w.seen = [];
    engine["onType"]?.((e: unknown) =>
      w.seen.push(`type ${(e as { query: string; source: string }).source}`),
    );
    engine["onResults"]?.((e: unknown) =>
      w.seen.push(`results ${(e as { results: unknown[] }).results.length > 0}`),
    );
    engine["onResultsSelect"]?.((e: unknown) =>
      w.seen.push(`select ${(e as { result: { id: string } }).result.id}`),
    );
    engine["setQuery"]?.("H430");
  });
  await expect(study.getByRole("combobox", { name: "Search" })).toHaveValue("H430");
  await page.evaluate(() =>
    (
      window as unknown as {
        ScriptureTipsSearch: { get(n: string): { doSearch(): Promise<unknown> } };
      }
    ).ScriptureTipsSearch.get("study").doSearch(),
  );
  await expect(study.getByRole("button", { name: /H0430/ }).first()).toBeVisible();
  await study.getByRole("button", { name: /H0430/ }).first().click();
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen).toEqual(["type api", "results true", "select original:H0430"]);
});

test("vision §3.14: the tooltip's Search for this opens the study window and searches the words", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Tip Search", "Tipper");
  await page.goto("/compilations/tipper?book=Gen&chapter=4&mode=compare&study=1");
  await settled(page);
  // The window is closed: select a word, and ask the tooltip to search for it.
  const own = page.locator("td.compare-own").first();
  await dragAcross(page, own.locator('.study-word[data-strong="H2332"]').first());
  const tip = page.getByRole("dialog", { name: "The selected words" });
  await tip.getByRole("button", { name: "Search", exact: true }).click();
  await expect(tip).toBeHidden();
  const study = page.getByRole("dialog", { name: "Study" });
  await expect(study).toBeVisible();
  await expect(study.getByRole("combobox", { name: "Search" })).toHaveValue("Eve");
  await expect(study.getByRole("button", { name: /H2332/ }).first()).toContainText("Eve");
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("");
  // The words stay held (drawn as a highlight), until the text is pressed again.
  const held = () =>
    page.evaluate(() =>
      [...(CSS.highlights.get("study-selection") ?? [])].map((range) => range.toString()),
    );
  expect(await held()).toEqual(["Eve"]);
  await own.click({ position: { x: 3, y: 3 } });
  expect(await held()).toEqual([]);
  await expect(study.getByRole("heading", { name: "Verses" })).toBeVisible();
});

test("domain-model §3.1: the tooltip's Link adds a link from the selected words to a typed passage, and lists it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Link Words", "Linker");
  await page.goto("/compilations/linker?book=Gen&chapter=4&mode=compare&study=1");
  await settled(page);
  const own = page.locator("td.compare-own").first();
  const eve = own.locator('.study-word[data-strong="H2332"]').first();
  const tip = page.getByRole("dialog", { name: "The selected words" });
  await dragAcross(page, eve);
  await expect(tip).toBeVisible();
  await expect(tip.getByRole("list", { name: "Links" })).toHaveCount(0);

  // Link swaps the buttons for a search field (an instance of the search widget); the tooltip
  // stays open.
  await tip.getByRole("button", { name: "Link", exact: true }).click();
  const field = tip.getByRole("combobox", { name: "Passage to link these words to" });
  await expect(field).toBeFocused();
  await expect(tip).toBeVisible();

  // A passage that doesn't exist finds nothing, and the field stays.
  await field.fill("Gen 4:99");
  await expect(tip.getByText("No results.")).toBeVisible();
  await expect(field).toBeVisible();

  // The results are the field's list: a verse picked from it is linked.
  await field.fill("Gen 4:25");
  const option = tip.getByRole("option", { name: /^Genesis 4:25 / });
  await expect(option.first()).toBeVisible();
  await page.screenshot(shot("reading-area-study-link-form"));
  await option.first().click();
  const links = tip.getByRole("list", { name: "Links" });
  await expect(links).toContainText("4:25");
  await expect(field).toBeHidden();
  await expect(tip.getByRole("button", { name: "Link", exact: true })).toBeVisible();
  await page.screenshot(shot("reading-area-study-link-listed"));
  // The label of a link is a passage link: hovering it shows the verse (the website plugin's
  // tooltip, on our own page), and using that pop-up doesn't close the study tooltip.
  const passagePop = page.getByRole("dialog", { name: "Scripture passage" });
  await links.getByRole("link", { name: "Genesis 4:25" }).hover();
  await expect(passagePop).toContainText(/Adam knew.*his wife again/s);
  // The pointer goes into the pop-up to use its select, as a person's would.
  const translation = passagePop.getByRole("combobox", { name: "Translation" });
  await translation.hover();
  await translation.focus();
  await translation.selectOption({ label: "BSB" });
  await expect(passagePop.getByRole("heading", { name: "Genesis 4:25" })).toBeVisible();
  // The choice is kept for that passage, in the browser.
  const kept = JSON.parse(
    (await page.evaluate(() => localStorage.getItem("scripturetips:translations"))) ?? "{}",
  ) as Record<string, string>;
  // Under the link's own identity (its ID), not its place on the page.
  expect(Object.entries(kept)).toEqual([[expect.stringMatching(/^key\|[0-9a-f-]{36}$/), "bsb"]]);
  await expect(tip).toBeVisible();
  await page.screenshot(shot("reading-area-study-link-passage"));
  // The pop-up stays after the choice; a press elsewhere in the study tooltip puts it away, and
  // the study tooltip stays.
  await page.waitForTimeout(500);
  await expect(passagePop).toBeVisible();
  await tip.locator(".study-tip-text").click();
  await expect(passagePop).toBeHidden();
  await expect(tip).toBeVisible();
  // The words are quoted in the list, and drawn in the wording they were pinned to.
  await expect(links).toContainText("Eve");
  const pinnedWords = () =>
    page.evaluate(() =>
      [...(CSS.highlights.get("study-link") ?? [])].map((range) => range.toString()),
    );
  await expect.poll(pinnedWords).toEqual(["Eve"]);

  // Selected again, even after a reload, the words show it; so does the other end.
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await page.reload();
  await settled(page);
  await expect.poll(pinnedWords).toEqual(["Eve"]);
  await dragAcross(page, eve);
  await expect(tip.getByRole("list", { name: "Links" })).toContainText("4:25");

  // A click on the marked words opens the tooltip with the links pinned to them; a click on
  // other words in the verse doesn't.
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await own.getByText("conceived").first().click();
  await expect(tip).toBeHidden();
  const centre = await eve.boundingBox();
  if (!centre) throw new Error("No Eve.");
  await page.mouse.click(centre.x + centre.width / 2, centre.y + centre.height / 2);
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("Eve");
  await expect(tip.getByRole("list", { name: "Links" })).toContainText("4:25");
  await page.screenshot(shot("reading-area-study-link-clicked"));
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  // Pressing on selected text would drag it: let the selection go first.
  await page.mouse.click(5, 5);
  await dragAcross(page, eve);
  await expect(tip).toBeVisible();

  // It can be removed, and its words are no longer drawn.
  await tip.getByRole("button", { name: /^Remove the link to/ }).click();
  await expect(tip.getByRole("list", { name: "Links" })).toHaveCount(0);
  await expect.poll(pinnedWords).toEqual([]);

  // Two links on overlapping words: a click on a shared word selects both links' words, and
  // lists both links.
  const linkSelected = async (words: string, target: string) => {
    await page.mouse.click(5, 5);
    await page.evaluate((text) => {
      getSelection()?.removeAllRanges();
      (window as unknown as { find: (s: string) => boolean }).find(text);
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    }, words);
    await tip.getByRole("button", { name: "Link", exact: true }).click();
    await tip.getByRole("combobox", { name: "Passage to link these words to" }).fill(target);
    await tip
      .getByRole("option", { name: new RegExp(`^${target.replace("Gen", "Genesis")} `) })
      .first()
      .click();
    await expect(tip.getByRole("list", { name: "Links" })).toContainText(
      target.replace("Gen ", ""),
    );
  };
  await linkSelected("Eve", "Gen 4:2");
  await linkSelected("knew Eve", "Gen 4:3");
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  // Overlapping links are drawn as one run.
  await expect.poll(pinnedWords).toEqual(["knew Eve"]);
  await own.screenshot(shot("reading-area-study-link-overlap"));
  const shared = await eve.boundingBox();
  if (!shared) throw new Error("No Eve.");
  await page.mouse.click(shared.x + shared.width / 2, shared.y + shared.height / 2);
  await expect(tip).toBeVisible();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("knew Eve");
  await expect(tip.getByRole("list", { name: "Links" }).getByRole("listitem")).toHaveCount(2);

  // The marked words under the mouse are drawn stronger: "knew" is in one link, "Eve" in both.
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  const hovered = () =>
    page.evaluate(() =>
      [...(CSS.highlights.get("study-link-hover") ?? [])].map((range) => range.toString()),
    );
  const knew = await own.locator('.study-word[data-strong="H3045"]').first().boundingBox();
  if (!knew) throw new Error("No knew.");
  await page.mouse.move(knew.x + knew.width / 2, knew.y + knew.height / 2);
  await expect.poll(hovered).toEqual(["knew Eve"]);
  await page.mouse.move(shared.x + shared.width / 2, shared.y + shared.height / 2);
  await expect.poll(hovered).toEqual(["knew Eve"]);
  await own.screenshot(shot("reading-area-study-link-hover"));
  await page.mouse.move(5, 5);
  await expect.poll(hovered).toEqual([]);
});

test("vision §3.6: two links to one passage in the study tooltip each keep their own translation", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Two Labels", "Pair");
  // Two links from the same verse to the same passage, from different words.
  await page.evaluate(async () => {
    for (const quote of ["Adam", "Eve"])
      await fetch("/api/links", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          compilation: "pair",
          source: "Gen.4.1",
          target: { reference: "Gen.3.20", translation: "eng-kjv" },
          quote,
        }),
      });
  });
  await page.goto("/compilations/pair?book=Gen&chapter=4&mode=compare&study=1");
  await settled(page);
  await dragAcross(
    page,
    page.locator("td.compare-own").first().locator('.study-word[data-strong="H2332"]').first(),
  );
  const tip = page.getByRole("dialog", { name: "The selected words" });
  const labels = tip.getByRole("list", { name: "Links" }).getByRole("link");
  await expect(labels).toHaveCount(2);
  const pop = page.getByRole("dialog", { name: "Scripture passage" });
  const select = pop.getByRole("combobox", { name: "Translation" });
  const at = async (i: number) => {
    const box = await labels.nth(i).boundingBox();
    if (!box) throw new Error("No label.");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  };
  await at(0);
  await expect(pop).toBeVisible();
  await expect(labels.nth(0)).toHaveAttribute("aria-expanded", "true");
  await select.selectOption({ label: "BSB" });
  await expect(select).toHaveValue("bsb");
  await at(1);
  await expect(labels.nth(1)).toHaveAttribute("aria-expanded", "true");
  await select.selectOption({ label: "KJV" });
  await expect(select).toHaveValue("eng-kjv");
  await at(0);
  await expect(labels.nth(0)).toHaveAttribute("aria-expanded", "true");
  await expect(select).toHaveValue("bsb");
  await at(1);
  await expect(labels.nth(1)).toHaveAttribute("aria-expanded", "true");
  await expect(select).toHaveValue("eng-kjv");
  await expect(tip).toBeVisible();
});

test("vision §3.6: links in two verses to one passage each keep their own translation, though only one label shows at a time", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Two Verses", "Verses");
  // A link from each of two verses to John 1:5.
  await page.evaluate(async () => {
    for (const [source, quote] of [
      ["Gen.4.1", "Eve"],
      ["Gen.4.2", "Abel"],
    ])
      await fetch("/api/links", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          compilation: "verses",
          source,
          target: { reference: "John.1.5", translation: "eng-kjv" },
          quote,
        }),
      });
  });
  await page.goto("/compilations/verses?book=Gen&chapter=4&mode=compare&study=1");
  await settled(page);
  const tip = page.getByRole("dialog", { name: "The selected words" });
  const pop = page.getByRole("dialog", { name: "Scripture passage" });
  const select = pop.getByRole("combobox", { name: "Translation" });
  const wordIn = (verse: number) =>
    page.locator("td.compare-own").nth(verse).locator(".study-word").first();
  /** Selects a verse's words, so the tooltip lists that verse's link, and shows its passage. */
  const open = async (verse: number) => {
    await page.mouse.click(5, 5);
    await dragAcross(page, wordIn(verse));
    const label = tip.getByRole("list", { name: "Links" }).getByRole("link");
    await expect(label).toHaveCount(1);
    const box = await label.boundingBox();
    if (!box) throw new Error("No label.");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(pop).toBeVisible();
  };

  await open(0);
  const first = await select.inputValue();
  await select.selectOption({ label: "BSB" });
  await expect(select).toHaveValue("bsb");
  await open(1);
  // The other verse's link hasn't been chosen for: it opens as the first one did.
  await expect(select).toHaveValue(first);
  await select.selectOption({ label: "YLT" });
  await expect(select).toHaveValue("engylt");
  await open(0);
  await expect(select).toHaveValue("bsb");
  await open(1);
  await expect(select).toHaveValue("engylt");
  await open(0);
  await select.selectOption({ label: "JPS" });
  await expect(select).toHaveValue("jps1917");
  await open(1);
  await expect(select).toHaveValue("engylt");
  const kept = JSON.parse(
    (await page.evaluate(() => localStorage.getItem("scripturetips:translations"))) ?? "{}",
  ) as Record<string, string>;
  expect(Object.values(kept).sort()).toEqual(["engylt", "jps1917"]);
});

test("vision §3.14: picking a verse in the study window's results puts it in the field and shows its text", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Pick Show", "Shower");
  await page.goto("/compilations/shower?book=Gen&chapter=4&mode=compare&study=1");
  await settled(page);
  const own = page.locator("td.compare-own").first();
  const eve = own.locator('.study-word[data-strong="H2332"]').first();
  const linksOn = (ref: string) =>
    page.evaluate(
      async (r) =>
        (
          (await (await fetch(`/api/links?ref=${r}`)).json()) as {
            links: { other: { osis: string } }[];
          }
        ).links.map((l) => l.other.osis),
      ref,
    );

  // Search for the held words, and pick Genesis 3:20 from what's found.
  await dragAcross(page, eve);
  const tip = page.getByRole("dialog", { name: "The selected words" });
  await tip.getByRole("button", { name: "Search", exact: true }).click();
  const study = page.getByRole("dialog", { name: "Study" });
  const field = study.getByRole("combobox", { name: "Search" });
  const verse = study.getByRole("button", { name: /Genesis 3:20/ }).first();
  await expect(verse).toBeVisible();
  await verse.click();

  // The search field holds the verse, and its text is shown where the results were.
  await expect(field).toHaveValue("Genesis 3:20");
  const passage = study.locator("st-search-results").getByRole("region", { name: "Genesis 3:20" });
  await expect(passage).toBeVisible();
  await expect(passage).toContainText("Eve");
  await expect(passage.getByText("20", { exact: true })).toBeVisible();
  await expect(verse).toBeHidden();
  await page.screenshot(shot("reading-area-study-pick-show"));
  // The window stays open, and the held words weren't linked to anything.
  await expect(study.getByRole("button", { name: "Expand the study window" })).toBeHidden();
  expect(await linksOn("Gen.4.1")).toEqual([]);

  // Typing goes back to the results.
  await field.pressSequentially(" ");
  await expect(passage).toBeHidden();
  await expect(verse).toBeVisible();

  // A run of verses is shown whole; a Hebrew or Greek word is only marked.
  await field.fill("Gen 4:1-2");
  await field.press("Enter");
  const run = study.getByRole("button", { name: /Genesis 4:1[–-]2/ }).first();
  await expect(run).toBeVisible();
  await run.click();
  await expect(field).toHaveValue(/Genesis 4:1[–-]2/);
  await expect(study.locator("st-search-results").getByRole("region")).toContainText("Cain");
  await expect(study.locator("st-search-results").getByRole("region")).toContainText("Abel");
});

test("vision §3.14: several searches on one page keep their own scope, and their parts share state", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Many Searches", "Many");
  await page.goto("/compilations/many?book=Gen&chapter=4&mode=compare");
  await settled(page);
  await openStudy(page);
  await expect(page.getByRole("dialog", { name: "Study" }).getByRole("combobox")).toBeVisible();

  // A big field in one place, its results in another, one search (as a home page might have);
  // and a second, composite widget searching only the original language.
  await page.evaluate(() => {
    const top = document.createElement("div");
    top.id = "top";
    top.innerHTML =
      '<st-search-input instance="main" size="large" kinds="text" translations="eng-kjv"></st-search-input>';
    const side = document.createElement("div");
    side.id = "side";
    side.innerHTML = '<st-search-results instance="main"></st-search-results>';
    const words = document.createElement("div");
    words.id = "words";
    words.innerHTML = '<st-search instance="words" kinds="original"></st-search>';
    document.body.append(top, side, words);
  });
  const main = page.locator("#top").getByRole("combobox", { name: "Search" });
  await main.fill("forgave");
  await main.press("Enter");
  // The results appear in the other element, only verses, only the KJV.
  const side = page.locator("#side");
  await expect(side.getByRole("heading", { name: "Verses" })).toBeVisible();
  await expect(side.getByRole("heading", { name: "Hebrew and Greek words" })).toHaveCount(0);
  await expect(side.getByRole("button").first()).toContainText("KJV");
  for (const abbreviation of await side.getByRole("button").locator(".source").allTextContents())
    expect(abbreviation).toBe("KJV");

  // The other widget has its own scope and its own results.
  const words = page.locator("#words").getByRole("combobox", { name: "Search" });
  await words.fill("mercy");
  await words.press("Enter");
  const mine = page.locator("#words");
  await expect(mine.getByRole("heading", { name: "Hebrew and Greek words" })).toBeVisible();
  await expect(mine.getByRole("heading", { name: "Verses" })).toHaveCount(0);
  // Neither touched the other, nor the study window's.
  await expect(main).toHaveValue("forgave");
  await expect(side.getByRole("heading", { name: "Verses" })).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Study" }).getByRole("combobox", { name: "Search" }),
  ).toHaveValue("");
});

test("vision §3.1: stepping to another chapter starts it at its first verse, in every mode", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await create(page, "Chapter Steps", "Step");
  for (const mode of ["read", "compare", "edit"]) {
    await page.goto(`/compilations/step?book=Ps&chapter=119&mode=${mode}`);
    await expect(reading(page).getByRole("heading", { name: /^Psalms? 119$/u })).toBeVisible();
    await settled(page);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    expect(await page.evaluate(() => window.scrollY), mode).toBeGreaterThan(500);
    await page.getByRole("link", { name: /^Next: Psalms? 120$/u }).click();
    await expect(reading(page).getByRole("heading", { name: /^Psalms? 120$/u })).toBeVisible();
    // The chapter's text starts right under the sticky head, not at the foot of the last one.
    await expect
      .poll(
        async () => {
          const head = await page.locator(".reading-head").boundingBox();
          const body = await page.locator(".reading-head + *").boundingBox();
          return !!head && !!body && Math.abs(body.y - (head.y + head.height)) < 40;
        },
        { message: mode },
      )
      .toBe(true);
    // And back.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.getByRole("link", { name: /^Previous: Psalms? 119$/u }).click();
    await expect(reading(page).getByRole("heading", { name: /^Psalms? 119$/u })).toBeVisible();
    await expect
      .poll(
        async () => {
          const head = await page.locator(".reading-head").boundingBox();
          const body = await page.locator(".reading-head + *").boundingBox();
          return !!head && !!body && Math.abs(body.y - (head.y + head.height)) < 40;
        },
        { message: mode },
      )
      .toBe(true);
  }
});

test("vision §3.2: study mode starts its window as a bar, which expands to a window and minimizes back to where it was", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Study Dock", "Dock");
  await page.goto("/compilations/dock?book=Gen&chapter=4&mode=compare");
  await settled(page);
  await rememberStudyWindow(page);
  const study = page.getByRole("dialog", { name: "Study" });
  await expect(study).toHaveCount(0);

  // Study mode starts the window as a bar: its header only, at the far left of the reading head,
  // with the modes to its right.
  await page.getByRole("button", { name: "Study", exact: true }).click();
  await expect(study).toBeVisible();
  const expand = study.getByRole("button", { name: "Expand the study window" });
  await expect(expand).toBeVisible();
  await expect(study.getByRole("combobox")).toBeHidden();
  await expect(study.getByRole("switch")).toBeHidden();
  const head = page.locator(".reading-head");
  const modes = page.getByRole("navigation", { name: "Reading mode" });
  await expect
    .poll(async () => {
      const [bar, area, buttons] = [
        await study.boundingBox(),
        await head.boundingBox(),
        await modes.boundingBox(),
      ];
      return (
        !!bar &&
        !!area &&
        !!buttons &&
        Math.abs(bar.x - area.x) < 3 &&
        Math.round(bar.width) === 176 &&
        buttons.x >= bar.x + bar.width - 1
      );
    })
    .toBe(true);
  await page.screenshot(shot("study-bar"));

  // Expanded, it is the window, with the search field and a tip: our logo, then "Tip" and its text.
  await expand.click();
  const field = study.getByRole("combobox", { name: "Search" });
  await expect(field).toBeVisible();
  await expect(study).not.toHaveClass(/moving/);
  await expect(study.getByRole("switch")).toBeVisible();
  await expect(study.getByText("Tip", { exact: true })).toBeVisible();
  await expect(study.getByText("Select some verse text to see the study tools")).toBeVisible();
  await page.screenshot(shot("study-window-tip"));
  const icon = study.locator(".study-hint-icon");
  await expect(icon).toHaveAttribute("src", /logo-128/);
  const [row, iconBox, textBox, results] = [
    await study.locator(".study-hint").boundingBox(),
    await icon.boundingBox(),
    await study.locator(".study-hint-text").boundingBox(),
    await study.locator("st-search-results").boundingBox(),
  ];
  if (!row || !iconBox || !textBox || !results) throw new Error("The tip isn't on screen.");
  // The logo is on the left, the text on its right; the row is as wide as its content, in the middle.
  expect(iconBox.x + iconBox.width).toBeLessThanOrEqual(textBox.x);
  expect(row.width).toBeLessThanOrEqual(results.width);
  expect(Math.abs(row.x + row.width / 2 - (results.x + results.width / 2))).toBeLessThan(3);

  // Moved, it goes to the bar and comes back to where it was left.
  const header = study.locator(".study-menu-header");
  const grip = await header.boundingBox();
  if (!grip) throw new Error("No header.");
  await page.mouse.move(grip.x + 30, grip.y + 10);
  await page.mouse.down();
  await page.mouse.move(grip.x - 90, grip.y + 150, { steps: 8 });
  await page.mouse.up();
  const left = await study.boundingBox();
  if (!left) throw new Error("No window.");
  expect(left.x).toBeLessThan(grip.x - 60);
  await study.getByRole("button", { name: "Minimise" }).click();
  await expect(study.getByRole("button", { name: "Expand the study window" })).toBeVisible();
  await expect(field).toBeHidden();
  await study.getByRole("button", { name: "Expand the study window" }).click();
  await expect(field).toBeVisible();
  await expect(study).not.toHaveClass(/moving/);
  await expect
    .poll(async () => {
      const back = await study.boundingBox();
      return (
        !!back &&
        Math.abs(back.x - left.x) < 2 &&
        Math.abs(back.y - left.y) < 2 &&
        Math.abs(back.width - left.width) < 2
      );
    })
    .toBe(true);

  // Starting study mode again clears the last session's search, and shows the tip.
  await field.fill("forgave");
  await field.press("Enter");
  await expect(study.getByRole("heading", { name: "Verses" })).toBeVisible();
  await expect(study.getByText("Select some verse text to see the study tools")).toBeHidden();
  await page.getByRole("button", { name: "Study", exact: true }).click();
  await expect(page).not.toHaveURL(/study=1/);
  await expect(study).toHaveCount(0);
  await page.getByRole("button", { name: "Study", exact: true }).click();
  await expect(study).toBeVisible();
  await study.getByRole("button", { name: "Expand the study window" }).click();
  await expect(field).toHaveValue("");
  await expect(study.getByRole("heading", { name: "Verses" })).toBeHidden();
  await expect(study.getByText("Select some verse text to see the study tools")).toBeVisible();

  // A page loaded with study mode on starts with the bar too.
  await page.goto("/compilations/dock?book=Gen&chapter=4&mode=compare&study=1");
  await expect(
    page
      .getByRole("dialog", { name: "Study" })
      .getByRole("button", { name: "Expand the study window" }),
  ).toBeVisible();
});

/** The four default sizes of the study window, by the viewport's width (study/box.ts). */
const defaultStudySize = (width: number) =>
  width >= 1920
    ? { w: 1000, h: 600 }
    : width >= 1280
      ? { w: 720, h: 440 }
      : width >= 768
        ? { w: 480, h: 360 }
        : { w: 320, h: 280 };

test("vision §3.2: opening a compilation from the list starts the study window expanded, centered, at its default size", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await create(page, "Study Fresh", "Fresh");
  await settled(page);
  // A place remembered from before is forgotten when the compilation is opened from the list.
  await rememberStudyWindow(page);
  await page.goto("/compilations");
  // The card's link forgets the place once the page's scripts have run.
  await settled(page);
  await page.getByRole("link", { name: "Study Fresh" }).click();
  await expect(page).toHaveURL(/\/compilations\/fresh$/);
  await settled(page);
  expect(await page.evaluate(() => localStorage.getItem("study-menu-box"))).toBeNull();

  await page.getByRole("button", { name: "Study", exact: true }).click();
  const study = page.getByRole("dialog", { name: "Study" });
  await expect(study.getByRole("button", { name: "Minimise" })).toBeVisible();
  await expect(study.getByRole("combobox", { name: "Search" })).toBeVisible();
  const view = page.viewportSize();
  const box = await study.boundingBox();
  if (!view || !box) throw new Error("No window.");
  const size = defaultStudySize(view.width);
  expect(Math.round(box.width)).toBe(size.w);
  expect(Math.round(box.height)).toBe(Math.min(size.h, view.height - 16));
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThan(2);
  await page.screenshot(shot("study-window-centered"));
});

test("vision §3.2: a smaller viewport pulls the study window in, and it's as it was once the viewport grows again", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await create(page, "Study Resize", "Resize");
  await page.goto("/compilations/resize?book=Gen&chapter=4&mode=compare&study=1");
  await settled(page);
  const study = page.getByRole("dialog", { name: "Study" });
  await expect(study.getByRole("button", { name: "Minimise" })).toBeVisible();
  const before = await study.boundingBox();
  if (!before) throw new Error("No window.");

  // Smaller than the window: it's drawn inside.
  await page.setViewportSize({ width: 400, height: 320 });
  await expect
    .poll(async () => (await study.boundingBox())?.width ?? 0)
    .toBeLessThanOrEqual(400 - 16);
  // Back to the size it had (as after a full-page screenshot, which briefly makes it tiny).
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(async () => await study.boundingBox()).toEqual(before);
});

test("vision §3.2: the study window's footer shows or hides word types, translator's notes and your notes, with a tooltip for each", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await create(page, "Study Layers", "Layers");
  // The LEB read whole: its notes are marked in the verses and listed under the passage.
  await page.goto("/compilations/layers?book=Gen&chapter=1&mode=read&read=leb&study=1");
  await settled(page);
  const study = page.getByRole("dialog", { name: "Study" });
  await expect(study).toBeVisible();
  const expand = study.getByRole("button", { name: "Expand the study window" });
  if (await expand.isVisible()) await expand.click();
  await expect(study).not.toHaveClass(/moving/);
  const marks = page.locator(".reading .note-mark");
  const list = page.locator(".reading .notes").first();
  await expect(marks.first()).toBeVisible();
  await expect(list).toBeVisible();

  // Word types: hovering the label shows what the colors mean.
  await study.getByText("Word types", { exact: true }).hover();
  await expect(page.locator(".layer-tip .study-legend")).toBeVisible();
  await page.screenshot(shot("study-footer-word-types"));

  // Translator's notes: the translations with notes in view, each with its own checkbox.
  await page.mouse.move(5, 5);
  await study.getByText("Translator's notes", { exact: true }).hover();
  const leb = page.locator(".layer-tip").getByRole("checkbox", { name: "LEB" });
  await expect(leb).toBeVisible();
  await expect(leb).toBeChecked();
  await page.screenshot(shot("study-footer-translators-notes"));
  // Unchecked, the LEB's marks and its list go; checked, they come back.
  await leb.uncheck();
  await expect(marks.first()).toBeHidden();
  await expect(list).toBeHidden();
  await leb.check();
  await expect(marks.first()).toBeVisible();
  await expect(list).toBeVisible();
  // The footer's own checkbox hides them all.
  const notes = study.getByRole("checkbox", { name: "Translator's notes" });
  await expect(notes).toBeEnabled();
  await notes.uncheck();
  await expect(marks.first()).toBeHidden();
  await expect(list).toBeHidden();
  // It's remembered.
  await page.reload();
  await settled(page);
  await expect(marks.first()).toBeHidden();
  // Study mode is in the address: the window is back (expanded, since no place is remembered).
  await page
    .getByRole("dialog", { name: "Study" })
    .getByRole("checkbox", { name: "Translator's notes" })
    .check();
  await expect(marks.first()).toBeVisible();

  // A note's tooltip has no indent of its paragraph's. (Whose note it is shows where a compilation
  // takes verses from translations; a translation read whole names none.)
  await marks.first().hover();
  const tip = page.locator(".note-tip").first();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveCSS("text-indent", "0px");

  // Your notes: the collections, for now the default one.
  await page.mouse.move(5, 5);
  await page
    .getByRole("dialog", { name: "Study" })
    .getByText("Your notes", { exact: true })
    .hover();
  await expect(
    page.locator(".layer-tip").getByRole("checkbox", { name: "Default collection" }),
  ).toBeChecked();
  await page.screenshot(shot("study-footer-your-notes"));
});

test("vision §3.2: your notes are lettered marks with a list, pinned to the compilation, in read, compare and edit", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await create(page, "Your Notes", "Mine");
  await page.goto("/compilations/mine?book=Gen&chapter=4&mode=compare&study=1");
  await settled(page);
  const own = page.locator("td.compare-own").first();
  const eve = own.locator('.study-word[data-strong="H2332"]').first();
  const tip = page.getByRole("dialog", { name: "The selected words" });
  await dragAcross(page, eve);
  await tip.getByRole("button", { name: "Link", exact: true }).click();
  await tip.getByRole("combobox", { name: "Passage to link these words to" }).fill("Gen 4:25");
  await tip
    .getByRole("option", { name: /^Genesis 4:25 / })
    .first()
    .click();
  await expect(tip.getByRole("list", { name: "Links" })).toContainText("4:25");
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);

  // Made in the compilation's column, the link is pinned to the compilation, though the verse
  // is the KJV's unchanged.
  const anchors = await page.evaluate(async () => {
    const res = await fetch("/api/links?ref=Gen.4.1");
    const body = (await res.json()) as { links: { anchor: { in: string } | null }[] };
    return body.links.map((l) => l.anchor?.in);
  });
  expect(anchors).toEqual(["@compilation"]);

  // A lettered mark at the end of the verse, in the compilation's column only.
  // (The phone's list is in the page too, hidden at this width.)
  const mark = page.locator(".user-note-mark").filter({ visible: true });
  await expect(mark).toHaveCount(1);
  await expect(mark.locator(":scope > a")).toHaveText("A");
  await expect(own.locator(".user-note-mark")).toHaveCount(1);
  // Its tooltip quotes the words and links the passage, beside its mark.
  await mark.hover();
  const markTip = mark.locator(".note-tip");
  await expect(markTip).toBeVisible();
  await expect(markTip).toContainText("Eve");
  await expect(markTip.getByRole("link", { name: "Genesis 4:25" })).toBeVisible();
  const [m, t] = [await mark.boundingBox(), await markTip.boundingBox()];
  if (!m || !t) throw new Error("No tooltip.");
  expect(Math.abs(t.x + t.width / 2 - (m.x + m.width / 2))).toBeLessThan(t.width / 2 + 2);
  expect(t.y + t.height).toBeLessThanOrEqual(m.y + 1);

  // Listed under the table: your notes, by collection, then by the compilation's abbreviation.
  await page.mouse.move(5, 5);
  const yours = page.getByRole("region", { name: "Your notes" });
  await expect(yours.getByRole("heading", { name: "Default collection" })).toBeVisible();
  await expect(yours.getByRole("heading", { name: "Mine" })).toBeVisible();
  const entry = yours.getByRole("listitem").first();
  await expect(entry).toContainText("4:1");
  await expect(entry).toContainText("Eve");
  await page.screenshot(shot("study-your-notes-compare"));
  // Its letter goes to the verse, and the verse flashes.
  await entry.getByRole("link", { name: "A", exact: true }).click();
  await expect(own.locator(".verse-words.verse-flash")).toHaveCount(1);

  // The footer hides them: marks and list. (Study mode is on: its window is open.)
  const study = page.getByRole("dialog", { name: "Study" });
  const expandIt = study.getByRole("button", { name: "Expand the study window" });
  if (await expandIt.isVisible()) await expandIt.click();
  await study.getByRole("checkbox", { name: "Your notes" }).uncheck();
  await expect(mark).toHaveCount(0);
  await expect(yours).toHaveCount(0);
  await study.getByRole("checkbox", { name: "Your notes" }).check();
  await expect(mark).toHaveCount(1);

  // Edit mode draws the mark again in its rebuilt cells.
  await page
    .getByRole("navigation", { name: "Reading mode" })
    .getByRole("link", { name: "Edit" })
    .click();
  await expect(page).toHaveURL(/mode=edit/);
  await settled(page);
  await expect(page.locator("td.compare-own .user-note-mark")).toHaveCount(1);

  // Read mode: the mark at the end of the verse, and the list under the passage.
  await page
    .getByRole("navigation", { name: "Reading mode" })
    .getByRole("link", { name: "Read" })
    .click();
  await expect(page).toHaveURL(/mode=read/);
  await settled(page);
  await expect(page.locator(".reading .user-note-mark").filter({ visible: true })).toHaveCount(1);
  const readList = page.locator(".passage .user-notes");
  await expect(readList.getByRole("heading", { name: "Your notes" })).toBeVisible();
  await expect(readList.getByRole("listitem")).toHaveCount(1);
  await page.screenshot(shot("study-your-notes-read"));
});

test("vision §3.1: the base translation can be a compare column beside the compilation", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await create(page, "Base Column", "Beside");
  await page.goto("/compilations/beside?book=Gen&chapter=1&mode=compare");
  await settled(page);
  const first = page.getByRole("combobox", { name: "Translation for column 1" });
  await first.selectOption("eng-kjv");
  await expect(
    page.getByRole("table", { name: "Genesis 1" }).getByRole("columnheader").nth(1),
  ).toContainText("KJV");
});

test("vision §3.2: the notes of translations not on the page can be shown: at the end of each verse when reading, under the compilation's verse when comparing", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await create(page, "Other Notes", "Others");
  await rememberStudyWindow(page);
  await page.goto("/compilations/others?book=Gen&chapter=1&mode=read&study=1");
  await settled(page);
  const study = await (async () => {
    const dialog = page.getByRole("dialog", { name: "Study" });
    const expand = dialog.getByRole("button", { name: "Expand the study window" });
    await expect(expand).toBeVisible();
    await expand.click();
    await expect(dialog.getByRole("button", { name: "Minimise" })).toBeVisible();
    await expect(dialog).not.toHaveClass(/moving/);
    return dialog;
  })();

  // The footer's tooltip lists the translations with notes on the chapter; those not on the page
  // start unchecked. The LEB isn't on the page (the compilation is the KJV's).
  await study.getByText("Translator's notes", { exact: true }).hover();
  const leb = page.locator(".layer-tip").getByRole("checkbox", { name: "LEB", exact: true });
  await expect(leb).toBeVisible();
  await expect(leb).not.toBeChecked();
  await expect(page.locator('[data-note-source="leb"]')).toHaveCount(0);
  await leb.check();

  // Read: a mark at the end of each verse with an LEB note, and a list under the passage.
  const marks = page.locator('.passage [data-note-source="leb"] .note-mark');
  await expect(marks.first()).toBeVisible();
  const list = page.locator(".passage .other-notes-list");
  await expect(list.getByRole("heading", { name: "LEB" })).toBeVisible();
  await expect(list.getByRole("listitem").first()).toContainText("1:");
  await marks.first().hover();
  await expect(marks.first().locator(".note-tip")).toContainText("(LEB)");
  await page.screenshot(shot("study-other-notes-read"));
  // The letters run on with the page's own marks: no letter twice in the passage.
  const letters = await page
    .locator(".passage .note-mark > a")
    .evaluateAll((as) => as.filter((a) => a.getClientRects().length > 0).map((a) => a.textContent));
  expect(new Set(letters).size).toBe(letters.length);

  // Compare: under a rule below the verse in the compilation's column.
  await page.mouse.move(5, 5);
  await page
    .getByRole("navigation", { name: "Reading mode" })
    .getByRole("link", { name: "Compare" })
    .click();
  await expect(page).toHaveURL(/mode=compare/);
  await settled(page);
  // A translation with notes that isn't a column here: the first unchecked in the tooltip.
  const dialog = page.getByRole("dialog", { name: "Study" });
  await dialog.getByText("Translator's notes", { exact: true }).hover();
  // The KJV 2006 isn't a column here (the default columns are the ASV, BSB and DRA).
  const name = "KJV2006";
  const other = page.locator(".layer-tip").getByRole("checkbox", { name, exact: true });
  await expect(other).not.toBeChecked();
  await other.check();
  const under = page.locator("td.compare-own .other-notes .note-mark");
  await expect(under.first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Translator's notes" })).toContainText(`(${name})`);
  await page.mouse.move(5, 5);
  // Under the verse, after switching view too (not left above a re-rendered verse).
  const underLast = () =>
    page
      .locator("td.compare-own .other-notes")
      .evaluateAll((boxes) => boxes.every((b) => b.parentElement?.lastElementChild === b));
  await expect.poll(underLast).toBe(true);
  await page.screenshot(shot("study-other-notes-compare"));
  // Each note once (not again for the layout hidden at this width).
  const entries = await page
    .getByRole("region", { name: "Translator's notes" })
    .getByRole("listitem")
    .allTextContents();
  expect(new Set(entries).size).toBe(entries.length);
  // Lettered through the table, so each letter names one note.
  const lettersInList = await page
    .getByRole("region", { name: "Translator's notes" })
    .locator(".note-letter")
    .allTextContents();
  expect(new Set(lettersInList).size).toBe(lettersInList.length);

  await page
    .getByRole("navigation", { name: "Reading mode" })
    .getByRole("link", { name: "Edit" })
    .click();
  await expect(page).toHaveURL(/mode=edit/);
  await expect(under.first()).toBeVisible();
  await expect.poll(underLast).toBe(true);

  // Unchecked, its notes go (the LEB's, chosen in the read tab, stay where it isn't a column);
  // the footer's own checkbox takes them all.
  const before = await under.count();
  await dialog.getByText("Translator's notes", { exact: true }).hover();
  await page.locator(".layer-tip").getByRole("checkbox", { name, exact: true }).uncheck();
  await expect.poll(() => under.count()).toBeLessThan(before);
  await page.mouse.move(5, 5);
  await dialog.getByRole("checkbox", { name: "Translator's notes" }).uncheck();
  await expect(under).toHaveCount(0);
});
