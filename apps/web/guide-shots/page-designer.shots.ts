// cspell:ignore spinbutton
import { expect, test } from "@playwright/test";
import { arriveFromOwnAddress } from "../e2e/support.ts";
import { openPicturePage, shot } from "./support.ts";

arriveFromOwnAddress();

/**
 * The page designer in detail: guide/en-NZ/designer-tabs.html, place-and-resize.html and
 * layers-and-align.html. One picture page, with the "Picture with caption" template, is worked.
 */
test("the page designer: its tabs, placing and resizing, layers and aligning", async ({ page }) => {
  test.setTimeout(900_000);
  const { canvas, controls, frame, caption, heading } = await openPicturePage(page);
  // A wider left column, so the tabs' names stay on one line.
  await page.addStyleTag({
    content: ".edition-editor { grid-template-columns: 30rem minmax(0, 1fr) !important; }",
  });
  const tab = (name: string) => controls.getByRole("tab", { name });
  const mid = { position: { x: 40, y: 40 }, force: true } as const;

  // Tabs at a glance.
  await tab("Elements").click();
  await shot(page, {
    name: "pd-tabs",
    around: [controls],
    callouts: [
      { on: tab("Elements"), n: 1 },
      { on: tab("Layers"), n: 2 },
      { on: tab("Align"), n: 3 },
    ],
  });

  // Place and resize: choose a frame; its handles.
  await frame.click(mid);
  await page.waitForTimeout(600);
  const handles = canvas.locator(".handle");
  // The handle at the frame's bottom right corner (the others are its other corners and sides).
  const frameBox = await frame.boundingBox();
  if (!frameBox) throw new Error("no frame");
  let corner = handles.first();
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < (await handles.count()); i++) {
    const b = await handles.nth(i).boundingBox();
    if (!b) continue;
    const d = Math.hypot(
      b.x + b.width / 2 - (frameBox.x + frameBox.width),
      b.y + b.height / 2 - (frameBox.y + frameBox.height),
    );
    if (d < nearest) {
      nearest = d;
      corner = handles.nth(i);
    }
  }
  await shot(page, {
    name: "pd-select",
    around: [frame],
    callouts: [
      { on: frame, n: 1 },
      { on: corner, n: 2 },
    ],
    pad: 40,
  });

  // Size and position, from the pencil's menu.
  const pencil = canvas.getByRole("button", { name: /^Picture options/ });
  await pencil.click();
  const sizeItem = canvas.getByRole("menuitem", { name: "Size and position" });
  await shot(page, {
    name: "pd-menu",
    around: [frame],
    callouts: [
      { on: pencil, n: 3 },
      { on: sizeItem, n: 4 },
    ],
    pad: 40,
    keepFocus: true,
  });
  await sizeItem.click();
  await page.waitForTimeout(600);
  const width = canvas.getByRole("spinbutton", { name: /^Width/ });
  const left = canvas.getByRole("spinbutton", { name: /^From the left/ });
  const keep = canvas.getByRole("button", { name: /^Keep width and height/ });
  await shot(page, {
    name: "pd-size-fields",
    around: [frame],
    callouts: [
      { on: left, n: 5 },
      { on: width, n: 6 },
      { on: keep, n: 7 },
    ],
    pad: 40,
    keepFocus: true,
  });
  await page.keyboard.press("Escape");

  // Fit.
  if (!(await pencil.isVisible())) await frame.click(mid);
  await pencil.click();
  const fit = canvas.getByRole("menuitem", { name: "Fit" });
  await fit.click();
  await page.waitForTimeout(500);
  await shot(page, {
    name: "pd-fit",
    around: [frame],
    callouts: [{ on: fit, n: 8 }],
    pad: 40,
    keepFocus: true,
  });
  await page.keyboard.press("Escape");

  // Layers.
  await tab("Layers").click();
  await page.waitForTimeout(500);
  const layerHandle = controls.getByRole("button", { name: /^Move Picture/ });
  await shot(page, {
    name: "pd-layers",
    around: [controls],
    callouts: [
      { on: tab("Layers"), n: 1 },
      { on: layerHandle, n: 2 },
    ],
  });

  // The caption is moved a little to the right, so that lining it up shows.
  await caption.click({ position: { x: 20, y: 10 }, force: true });
  const at = await caption.boundingBox();
  if (!at) throw new Error("no caption");
  await page.mouse.move(at.x + at.width / 4, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 4 + 70, at.y + at.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(400);

  // Two chosen, then the Align tab.
  await heading.click({ position: { x: 20, y: 10 }, force: true });
  await caption.click({ position: { x: 20, y: 10 }, modifiers: ["ControlOrMeta"], force: true });
  await page.waitForTimeout(500);
  await shot(page, {
    name: "pd-two-chosen",
    around: [page.locator(".page-editor:visible st-designer-canvas")],
  });
  await tab("Align").click();
  const relative = controls.getByRole("radio", { name: "First chosen" });
  const move = controls.getByRole("radio", { name: "Individually" });
  const leftEdges = controls.getByRole("button", { name: "Left edges" });
  await shot(page, {
    name: "pd-align",
    around: [tab("Elements"), controls.getByRole("group", { name: "Line up down" })],
    callouts: [
      { on: tab("Align"), n: 4 },
      { on: relative, n: 5 },
      { on: move, n: 6 },
      { on: leftEdges, n: 7 },
    ],
  });
  await relative.check();
  await move.check();
  await leftEdges.click();
  await page.waitForTimeout(800);
  await expect(heading).toBeVisible();
  await shot(page, {
    name: "pd-aligned",
    around: [page.locator(".page-editor:visible st-designer-canvas")],
  });
});
