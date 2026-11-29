/** Shared steps for the end-to-end tests. */

import { expect, type Locator, type Page, test } from "@playwright/test";

/** Mailpit, which catches the stack's email (compose.yaml). */
export const MAILPIT = process.env["MAILPIT_URL"] ?? "http://mailpit:8025";

export const shot = (name: string) => ({
  path: `test-results/screens/${test.info().project.name}-${name}.png`,
  fullPage: true,
  // Hiding the caret styles the focused input, which React reports as a hydration mismatch
  // when the shot is taken before the page has hydrated.
  caret: "initial" as const,
});

/**
 * Each test arrives from its own address (a documentation range), as separate users would, so
 * the per-address limits (apps/api `CODE_REQUESTS_PER_IP_PER_HOUR`) don't add up across runs.
 */
export function arriveFromOwnAddress(): void {
  test.beforeEach(async ({ page }) => {
    const address = `198.51.100.${1 + Math.floor(Math.random() * 254)}`;
    await page.setExtraHTTPHeaders({ "x-forwarded-for": address });
  });
}

/** The sign-in code in the newest email to `to`. */
export async function codeFor(page: Page, to: string): Promise<string> {
  let code: string | undefined;
  await expect
    .poll(async () => {
      const found = await (
        await page.request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)
      ).json();
      const id = found.messages?.[0]?.ID;
      if (!id) return undefined;
      const message = await (await page.request.get(`${MAILPIT}/api/v1/message/${id}`)).json();
      code = /\b(\d{6})\b/.exec(message.Text ?? "")?.[1];
      return code;
    })
    .toBeTruthy();
  return code ?? "";
}

/**
 * Signs up a new account through the pages (email code, handle, display name, canon) and
 * returns its handle.
 */
export async function signUp(page: Page, canon = "Protestant"): Promise<string> {
  // The worker index keeps two tests that start in the same millisecond apart.
  const stamp = `${Date.now()}w${test.info().workerIndex}${test.info().project.name}`;
  const email = `new-${stamp}@example.com`;
  await page.goto("/sign-in");
  // Settled, so the form is hydrated: submitted before that, it reloads the page instead.
  await page.waitForLoadState("networkidle");
  await page.getByRole("textbox", { name: "Email address" }).fill(email);
  await passBotCheck(page);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByRole("textbox", { name: "Code" }).fill(await codeFor(page, email));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
  const handle = `u-${stamp}`.slice(0, 30).replace(/-$/, "");
  await page.getByRole("textbox", { name: "Handle" }).fill(handle);
  await page.getByRole("textbox", { name: "Display name" }).fill("A Reader");
  await page.getByRole("radio", { name: new RegExp(`^${canon}`) }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: `@${handle}` })).toBeVisible();
  return handle;
}

/**
 * Waits for the sign-in form's bot check to pass. It starts when the form gets focus
 * (`auto="onfocus"`) and may finish at once; if the widget loaded too late to see the focus,
 * tick its box.
 */
export async function passBotCheck(page: Page): Promise<void> {
  const solution = page.locator('input[name="altcha"]');
  await expect(async () => {
    if ((await solution.inputValue({ timeout: 500 }).catch(() => "")) === "") {
      const box = page.getByText("I'm not a robot");
      if (await box.isVisible()) await box.click({ timeout: 1_000 }).catch(() => undefined);
    }
    await expect(solution).not.toHaveValue("", { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
}

/** Opens the compilations page's *New compilation* dialog (its **+** card), with the form to fill. */
export async function openNewCompilation(page: Page) {
  await page.getByRole("button", { name: "New compilation" }).click();
  await expect(page.getByRole("dialog", { name: "New compilation" })).toBeVisible();
}

/** Opens one of the compilation editor's dialogs (Publish) and returns it. */
export async function openEditorDialog(page: Page, button: string, title: string) {
  await page.locator(".compilation-actions").getByRole("button", { name: button }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Chooses from the compilation editor's ☰ menu and returns the dialog it opens. */
export async function openCompilationMenu(page: Page, item: string, title: string) {
  await page.getByRole("button", { name: "Compilation menu" }).click();
  await page.getByRole("menuitem", { name: item }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** A finger resting on `target` (real touch events), as a phone's long press. */
export async function longPress(page: Page, target: Locator, ms = 800): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const r = await target.boundingBox();
  if (!r) throw new Error("It isn't on screen.");
  const cdp = await page.context().newCDPSession(page);
  const at = [{ x: r.x + Math.min(r.width / 2, 40), y: r.y + r.height / 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at });
  await page.waitForTimeout(ms);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** A quick tap at a point on the screen (real touch events). */
export async function tapAt(page: Page, x: number, y: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** A finger put down at one point, dragged to another and lifted (real touch events). */
export async function touchDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, at: { x: number; y: number }) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [at],
    });
  await touch("touchStart", from);
  for (let i = 1; i <= 8; i++)
    await touch("touchMove", {
      x: from.x + ((to.x - from.x) * i) / 8,
      y: from.y + ((to.y - from.y) * i) / 8,
    });
  await touch("touchEnd", to);
  await cdp.detach();
}

/**
 * Turns study mode on and opens its window out of the bar it starts as. Returns the window.
 * Study mode starts with the window minimized, to a bar at the far left of the reading head.
 */
/**
 * Remembers a place for the study window, as for someone who has moved it before: study mode then
 * starts it as the bar. Without one (a new browser, or a compilation just opened from the list),
 * it starts expanded. Call it once the page has loaded.
 */
export async function rememberStudyWindow(page: Page): Promise<void> {
  await page.evaluate(() =>
    localStorage.setItem("study-menu-box", JSON.stringify({ x: 120, y: 180, w: 384, h: null })),
  );
}

/**
 * Scrolls the reading head to the top of the screen, where it sticks, as it is for a reader who
 * has scrolled into the chapter. The ⋮ menus in it open below their button: with the head at the
 * foot of a phone's screen (where a reload's restored scroll can leave it) they'd open out of
 * view (testing.md §11).
 */
export async function headAtTop(page: Page): Promise<void> {
  await page
    .locator(".reading-head")
    .evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().top));
}

/** The reading head's top row: the modes at its left, Study at its right, with room between. */
export async function expectModesApartFromStudy(page: Page): Promise<void> {
  const head = page.locator(".reading-head");
  const [row, modes, study] = [
    await head.locator(".reading-tools").boundingBox(),
    await head.getByRole("navigation", { name: "Reading mode" }).boundingBox(),
    await head.getByRole("button", { name: "Study", exact: true }).boundingBox(),
  ];
  if (!row || !modes || !study) throw new Error("The reading head's buttons aren't on screen.");
  expect(Math.abs(modes.x - row.x)).toBeLessThan(2);
  expect(Math.abs(study.x + study.width - (row.x + row.width))).toBeLessThan(2);
  expect(study.x - (modes.x + modes.width)).toBeGreaterThan(16);
}

export async function openStudy(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Study", exact: true }).click();
  const study = page.getByRole("dialog", { name: "Study" });
  await expect(study).toBeVisible();
  // It starts as the bar where a place is remembered, else expanded.
  const expand = study.getByRole("button", { name: "Expand the study window" });
  await expect(expand.or(study.getByRole("button", { name: "Minimise" }))).toBeVisible();
  if (await expand.isVisible()) await expand.click();
  await expect(study.getByRole("button", { name: "Minimise" })).toBeVisible();
  // Its size settles once it has traveled out of the bar.
  await expect(study).not.toHaveClass(/moving/);
  return study;
}

/**
 * A page that restyles everything it can reach: its root size, and its fonts, colors, spacing,
 * text transform and direction on every element, and the box model, position, visibility and
 * transforms of every `div`. The tooltip's host is a `div` in the page's tree, so each rule
 * matches it. (Inside the tooltip's shadow root, no page selector matches.)
 */
export const HOSTILE_STYLES = `html { font-size: 4px !important; }
  * { font-family: "Comic Sans MS", cursive !important; font-size: 33px !important;
    color: red !important; letter-spacing: 4px !important; word-spacing: 9px !important;
    text-transform: uppercase !important; font-style: italic !important; font-weight: 900 !important;
    line-height: 3 !important; text-align: right !important; text-indent: 50px !important;
    text-shadow: 2px 2px blue !important; direction: rtl !important; }
  div { display: none !important; transform: scale(0.3) !important; filter: blur(3px) !important;
    opacity: 0.4 !important; margin: 80px !important; padding: 80px !important; zoom: 0.5 !important;
    position: relative !important; width: 10px !important; height: 10px !important;
    overflow: hidden !important; visibility: hidden !important; contain: strict !important; }`;

/** The custom properties a site's own styles may set to theme the website plugin's tooltip. */
export const HOSTILE_THEME = `html { --st-accent: hotpink; --st-ink: lime; --st-paper: black;
    --st-muted: yellow; --st-rule: red; --st-radius: 40px; --st-font: "Comic Sans MS", cursive;
    --st-text-scale: 6; }`;

/** What a tooltip looks like, as the browser works it out: its box, heading, verse and link. */
export const tooltipLooks = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector(".st-host")?.shadowRoot;
    const keys = [
      "fontFamily",
      "fontSize",
      "fontWeight",
      "fontStyle",
      "lineHeight",
      "color",
      "letterSpacing",
      "wordSpacing",
      "textTransform",
      "textAlign",
      "textIndent",
      "textShadow",
      "direction",
      "backgroundColor",
      "borderRadius",
      "borderTopColor",
      "paddingTop",
      "paddingLeft",
      "width",
      "boxShadow",
      "opacity",
      "filter",
      "transform",
    ] as const;
    const pick = (el: Element | null | undefined) => {
      if (!el) return null;
      const css = getComputedStyle(el);
      return Object.fromEntries(keys.map((k) => [k, css[k]]));
    };
    return {
      box: pick(root?.querySelector(".box")),
      heading: pick(root?.querySelector("h2")),
      verse: pick(root?.querySelector(".box p")),
      link: pick(root?.querySelector("a")),
    };
  });

/**
 * The edition pages' layout (apps/web AGENTS.md, Breakpoints): under 72rem (the phone) one column,
 * the breadcrumbs, the edition's name, its menu across the page, then the page; wider, the menu is
 * a column at the left with the page beside it.
 */
export async function expectEditionLayout(page: Page): Promise<void> {
  const boxOf = async (selector: string) => {
    const b = await page.locator(selector).first().boundingBox();
    if (!b) throw new Error(`${selector} isn't shown`);
    return b;
  };
  const crumbs = await boxOf(".edition-editor > .breadcrumbs");
  const name = await boxOf(".edition-name");
  const menu = await boxOf(".edition-aside");
  const main = await boxOf(".edition-main");
  const across = await page
    .locator(".edition-menu, .toolbox-frame")
    .first()
    .evaluate((el) => getComputedStyle(el).flexDirection === "row");
  if (test.info().project.name === "phone") {
    expect(crumbs.y + crumbs.height).toBeLessThanOrEqual(name.y + 1);
    expect(menu.y + menu.height).toBeLessThanOrEqual(main.y + 1);
    if (await page.locator(".edition-menu").count()) expect(across).toBe(true);
  } else {
    expect(menu.x + menu.width).toBeLessThan(main.x);
    expect(crumbs.x).toBeGreaterThanOrEqual(main.x - 1);
    expect(crumbs.y + crumbs.height).toBeLessThanOrEqual(main.y + 1);
  }
}

/**
 * The edition pages' cards: the page's width under 72rem (the phone), one to a row; the card
 * width (27rem) wider.
 */
export async function expectCardWidths(page: Page, cards: Locator): Promise<void> {
  const main = await page.locator(".edition-main").first().boundingBox();
  const card = await cards.first().boundingBox();
  if (!main || !card) throw new Error("no card or page");
  if (test.info().project.name === "phone")
    expect(Math.abs(card.width - main.width)).toBeLessThan(2);
  else expect(Math.abs(card.width - 27 * 16)).toBeLessThan(2);
}
