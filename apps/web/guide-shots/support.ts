import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Locator, Page } from "@playwright/test";

/**
 * Shared steps for the guide's screenshots. A picture is cropped to what its lesson is about,
 * with numbered circles drawn on the controls the steps name, in the page itself before the
 * shot (so a picture can always be taken again, never edited afterwards). The same numbers are
 * in the lesson's steps, and its caption is real text in the topic (a `figcaption`).
 */

export const IMAGES = join(import.meta.dirname, "../guide/en-NZ/images");

interface Callout {
  /** The control the step is about. */
  readonly on: Locator;
  /** The number the lesson's step has. */
  readonly n: number;
}

interface Shot {
  /** The file, without `.png`, in the guide's images. */
  readonly name: string;
  /** What the picture must hold (the callouts' controls are always held). */
  readonly around: readonly Locator[];
  readonly callouts?: readonly Callout[];
  /** Space kept around it all, in CSS pixels. */
  readonly pad?: number;
  /** Leaves the focused field focused (a box that closes when it loses focus). */
  readonly keepFocus?: boolean;
}

const ORANGE = "#e8590c";

/** Draws the circles, takes the picture cropped to its contents, and takes the circles away. */
export async function shot(page: Page, spec: Shot): Promise<void> {
  const pad = spec.pad ?? 6;
  const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  // Nothing shows as focused: the pictures show the page at rest.
  if (!spec.keepFocus) {
    // The pointer rests nowhere, so nothing shows as hovered.
    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }
  const callouts: {
    n: number;
    x: number;
    y: number;
    width: number;
    height: number;
    inDialog: boolean;
  }[] = [];
  for (const c of spec.callouts ?? []) {
    const box = await c.on.boundingBox();
    if (!box) throw new Error(`${spec.name}: the control for step ${c.n} isn't on the page`);
    // A modal is above the page, so its controls' circles are drawn inside it.
    const inDialog = await c.on.evaluate((el) => el.closest("dialog[open]") !== null);
    callouts.push({ n: c.n, ...box, x: box.x + scroll.x, y: box.y + scroll.y, inDialog });
  }
  await page.evaluate(
    ({ items, orange }) => {
      // The last one opened is the one on top, when modals are stacked.
      const dialog = [...document.querySelectorAll("dialog[open]")].at(-1);
      const at = dialog?.getBoundingClientRect();
      for (const raw of items) {
        // In a dialog, positions are from its corner (it is fixed); otherwise from the page's.
        const b =
          raw.inDialog && at
            ? { ...raw, x: raw.x - window.scrollX - at.left, y: raw.y - window.scrollY - at.top }
            : raw;
        const ring = document.createElement("div");
        ring.className = "guide-shot-mark";
        ring.style.cssText = `position:absolute;z-index:2147483647;pointer-events:none;box-sizing:border-box;left:${
          b.x - 4
        }px;top:${b.y - 4}px;width:${b.width + 8}px;height:${
          b.height + 8
        }px;border:3px solid ${orange};border-radius:8px;`;
        const badge = document.createElement("div");
        badge.textContent = String(b.n);
        badge.style.cssText = `position:absolute;left:-14px;top:-14px;width:26px;height:26px;border-radius:50%;background:${orange};color:#fff;font:700 15px/26px sans-serif;text-align:center;box-shadow:0 0 0 2px #fff;`;
        ring.append(badge);
        (raw.inDialog && dialog ? dialog : document.documentElement).append(ring);
      }
    },
    { items: callouts, orange: ORANGE },
  );
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = 0;
  let bottom = 0;
  const held = [...spec.around, ...(spec.callouts ?? []).map((c) => c.on)];
  for (const locator of held) {
    const box = await locator.boundingBox();
    if (!box) throw new Error(`${spec.name}: something to show isn't on the page`);
    left = Math.min(left, box.x + scroll.x - (callouts.length ? 14 : 0));
    top = Math.min(top, box.y + scroll.y - (callouts.length ? 14 : 0));
    right = Math.max(right, box.x + scroll.x + box.width);
    bottom = Math.max(bottom, box.y + scroll.y + box.height);
  }
  const x = Math.max(0, Math.floor(left - pad));
  const y = Math.max(0, Math.floor(top - pad));
  const path = join(IMAGES, `${spec.name}.png`);
  mkdirSync(dirname(path), { recursive: true });
  await page.screenshot({
    path,
    fullPage: true,
    clip: { x, y, width: Math.ceil(right + pad) - x, height: Math.ceil(bottom + pad) - y },
    animations: "disabled",
    caret: "hide",
  });
  await page.evaluate(() => {
    for (const el of document.querySelectorAll(".guide-shot-mark")) el.remove();
  });
}

/**
 * Signs up a new account whose handle and email read as a person's, as the guide's pictures show
 * them: `demo-user-` and five digits, which keeps the accounts of one stack apart.
 */
export async function guideSignUp(page: Page): Promise<string> {
  const { signUp } = await import("../e2e/support.ts");
  const n = String(Math.floor(10_000 + Math.random() * 90_000));
  return signUp(page, "Protestant", {
    handle: `demo-user-${n}`,
    email: `demo-user-${n}@example.com`,
  });
}

/**
 * Signs up, makes a compilation "My Bible" (WEB) and an edition "Family Bible" from it, and
 * opens the edition's first release. For the lessons from the release editor on.
 */
export async function makeEdition(page: Page): Promise<void> {
  const { openNewCompilation } = await import("../e2e/support.ts");
  await guideSignUp(page);
  await page.goto("/compilations");
  await openNewCompilation(page);
  await page.getByRole("textbox", { name: "Title" }).fill("My Bible");
  await page.getByRole("textbox", { name: "Abbreviation" }).fill("MYB");
  await page.getByRole("combobox", { name: "Base translation" }).selectOption("eng-web");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/compilations\/myb$/, { timeout: 15_000 });
  await page.goto("/bible-printing");
  await page.getByRole("button", { name: "Get started" }).click();
  const choose = page.getByRole("dialog", { name: "Choose compilation" });
  await choose.getByRole("button", { name: "Select" }).click();
  const dialog = page.getByRole("dialog", { name: "New edition" });
  await dialog.getByRole("radio", { name: "Perfect-bound" }).check();
  await dialog.getByRole("textbox", { name: "Edition name" }).fill("Family Bible");
  await dialog.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/bible-printing\/[0-9a-f-]{36}\/releases\/[0-9a-f-]{36}$/, {
    timeout: 60_000,
  });
  await page.waitForLoadState("networkidle");
}

/**
 * Makes the example edition with only Ruth, generates its pages, adds a leaf of picture pages
 * before the first book and opens the first of them in the page editor, with the "Picture with
 * caption" template on it: a heading, a picture frame and a caption.
 */
export async function openPicturePage(page: Page) {
  const { expect } = await import("@playwright/test");
  await makeEdition(page);
  const tool = (name: string) => page.getByRole("button", { name, exact: true });
  await tool("Content").click();
  await tool("Books").click();
  for (const section of ["Old Testament", "New Testament", "Additional writings"]) {
    await page.getByRole("checkbox", { name: `All of ${section}` }).uncheck();
  }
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
  await page
    .getByRole("button", { name: /^Add pictures before/ })
    .first()
    .click();
  await page
    .getByRole("dialog", { name: "Add pictures" })
    .getByRole("button", { name: "Add", exact: true })
    .click();
  await page.locator(".shelf-page").first().click();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(3_000);
  const editor = page.locator(".page-editor:visible");
  const canvas = editor.locator("st-designer-canvas");
  await page
    .locator(".page-templates")
    .getByRole("button", { name: "Picture with caption" })
    .click();
  await page.waitForTimeout(2_500);
  return {
    editor,
    canvas,
    controls: page.getByRole("region", { name: "Image", exact: true }),
    frame: canvas.getByRole("button", { name: /^Picture \d/ }).first(),
    caption: canvas.getByRole("button", { name: /^Text \d: Caption/ }),
    heading: canvas.getByRole("button", { name: /^Text \d: Heading/ }),
  };
}
