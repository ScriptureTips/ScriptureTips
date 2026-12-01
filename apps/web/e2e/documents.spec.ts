// cspell:ignore nendobj nstartxref Licence
import { expect as baseExpect, type Locator, type Page, test } from "@playwright/test";
import { arriveFromOwnAddress, shot, signUp } from "./support.ts";

arriveFromOwnAddress();

const expect = baseExpect.configure({ timeout: 15_000 });

/** A PDF of `pages` blank A5 pages, with its cross-reference table's offsets worked out. */
function tinyPdf(pages: number): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(" ")}] /Count ${pages} >>`,
    ...Array.from(
      { length: pages },
      () => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 595] >>",
    ),
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(body));
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) body += `${String(at).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body);
}

/** A PNG of a coloured rectangle, drawn by the browser. */
async function png(page: Page, width: number, height: number): Promise<Buffer> {
  const data = await page.evaluate(
    async ([w, h]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w ?? 1;
      canvas.height = h ?? 1;
      const g = canvas.getContext("2d");
      if (g) {
        g.fillStyle = "#1f4e79";
        g.fillRect(0, 0, canvas.width, canvas.height);
      }
      return canvas.toDataURL("image/png").split(",")[1] ?? "";
    },
    [width, height],
  );
  return Buffer.from(data, "base64");
}

/** A collection's box, by its title. */
const box = (page: Page, title: string) =>
  page
    .locator("section.annotation-box")
    .filter({ has: page.getByRole("heading", { name: new RegExp(`^${title} \\(`) }) });

const head = (b: Locator) => b.getByRole("heading").getByRole("button");

/** Uploads files into an open box, through its *+ Upload* and the file picker. */
async function upload(page: Page, b: Locator, files: { name: string; buffer: Buffer }[]) {
  const chooser = page.waitForEvent("filechooser");
  await b.getByRole("button", { name: /^Upload files into/ }).click();
  await (await chooser).setFiles(
    files.map((f) => ({
      name: f.name,
      mimeType: f.name.endsWith(".pdf") ? "application/pdf" : "image/png",
      buffer: f.buffer,
    })),
  );
}

test.describe("vision §3.9.1: the documents page", () => {
  test("is in the account menu, makes collections and uploads files with their metadata", async ({
    page,
  }) => {
    const handle = await signUp(page);
    await page.goto("/");
    const item = page.getByRole("menuitem", { name: "Documents" });
    // The page has just loaded, so a first press can come before its script has run: press again
    // until the menu is open.
    await expect(async () => {
      await page.getByRole("button", { name: `@${handle}` }).click();
      await expect(item).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await item.click();
    await expect(page).toHaveURL(/\/documents$/);
    await expect(page.getByRole("heading", { level: 1, name: "Documents" })).toBeVisible();
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: "New collection" }).click();
    const making = page.getByRole("dialog", { name: "New collection" });
    await making.getByRole("textbox", { name: "Title" }).fill("Maps");
    await making.getByRole("button", { name: "Create" }).click();
    await expect(making).toBeHidden();

    const maps = box(page, "Maps");
    await head(maps).click();
    await upload(page, maps, [
      { name: "Exodus route.pdf", buffer: tinyPdf(3) },
      { name: "Jerusalem.png", buffer: await png(page, 400, 300) },
    ]);
    await expect(page.getByRole("status")).toHaveText("2 documents uploaded.");
    const pdfLine = maps.locator("li.document-row", { hasText: "Exodus route.pdf" });
    const pngLine = maps.locator("li.document-row", { hasText: "Jerusalem.png" });
    // Read by the PDF worker: the page count and the thumbnail appear.
    await expect(pdfLine).toContainText("PDF · ", { timeout: 5_000 });
    await expect(pdfLine).toContainText("3 pages", { timeout: 45_000 });
    // Its pages are 420 × 595 pt: A5.
    await expect(pdfLine).toContainText("A5");
    await expect(pdfLine.locator("img.document-thumb")).toBeVisible({ timeout: 45_000 });
    await expect(pngLine.locator("img.document-thumb")).toBeVisible({ timeout: 45_000 });
    await expect(pngLine).toContainText("1 page");
    await page.screenshot(shot("documents-list"));

    // A file that isn't a PDF, PNG or JPEG is refused, whatever it's called.
    await upload(page, maps, [{ name: "notes.pdf", buffer: Buffer.from("Just some text") }]);
    // By its text: Next.js's route announcer is an alert too.
    await expect(page.getByRole("alert").filter({ hasText: "notes.pdf" })).toContainText(
      "notes.pdf wasn't uploaded: Only PDF, PNG and JPEG files can be uploaded.",
    );
  });

  test("opens a document to give it a title, caption, rights and credit, and download it", async ({
    page,
  }) => {
    await signUp(page);
    await page.goto("/documents");
    await page.waitForLoadState("networkidle");
    const unsorted = box(page, "Default collection");
    await head(unsorted).click();
    await upload(page, unsorted, [{ name: "plan.png", buffer: await png(page, 300, 600) }]);
    // A new account's only document (once titled, its line shows the title, not the file name).
    const line = unsorted.locator("li.document-row").first();
    await expect(line).toContainText("plan.png");
    await expect(line.locator("img.document-thumb")).toBeVisible({ timeout: 45_000 });

    await line.locator("button.annotation-open").click();
    const modal = page.getByRole("dialog", { name: "plan.png" });
    await expect(modal).toContainText("300 × 600");
    // Too small for any named size at 300 dpi: its size in mm.
    await expect(modal).toContainText("25.4 × 50.8 mm at 300 dpi");
    await page.screenshot(shot("documents-modal"));
    const download = page.waitForEvent("download");
    await modal.getByRole("link", { name: "Download the file" }).click();
    expect((await download).suggestedFilename()).toBe("plan.png");

    await modal.getByRole("textbox", { name: "Title" }).fill("The temple plan");
    await modal.getByRole("textbox", { name: "Caption" }).fill("After Ezekiel 40–42");
    await modal.getByRole("combobox", { name: "Rights" }).selectOption("licensed");
    await modal.getByRole("textbox", { name: "Licence" }).fill("CC BY 4.0");
    await modal.getByRole("textbox", { name: "Credit line" }).fill("Drawn by a friend");
    await modal.getByRole("button", { name: "Save" }).click();
    await expect(modal).toBeHidden();
    await expect(page.getByRole("status")).toHaveText("Saved.");
    await expect(line).toContainText("The temple plan After Ezekiel 40–42");
  });

  test("copies, links and moves a document between collections, and deletes it from its last", async ({
    page,
  }) => {
    await signUp(page);
    await page.goto("/documents");
    await page.waitForLoadState("networkidle");
    for (const title of ["Pocket", "Study"])
      await page.evaluate(
        (t) =>
          fetch("/api/document-collections", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title: t }),
          }),
        title,
      );
    await page.reload();
    await page.waitForLoadState("networkidle");
    const pocket = box(page, "Pocket");
    await head(pocket).click();
    await upload(page, pocket, [{ name: "map.pdf", buffer: tinyPdf(1) }]);
    await expect(page.getByRole("status")).toHaveText("Document uploaded.");

    // Its handle pressed, then a collection chosen: linked there as well.
    await pocket.getByRole("button", { name: "Copy, link or move map.pdf" }).click();
    await head(box(page, "Study")).click();
    const choose = page.getByRole("dialog", { name: "Copy, link or move into “Study”?" });
    await choose.getByRole("button", { name: /^Link/ }).click();
    await expect(page.getByRole("status")).toHaveText("Linked.");
    await expect(head(box(page, "Study"))).toHaveAccessibleName("Study (1 document)");

    // Taken out of Pocket (still open from before the carry), it stays in Study.
    await expect(pocket.locator("li.document-row")).toHaveCount(1);
    await pocket.getByRole("button", { name: "Remove map.pdf from “Pocket”" }).click();
    await expect(page.getByRole("status")).toHaveText("Removed from “Pocket”.");

    // From its last collection, it's deleted once confirmed.
    const study = box(page, "Study");
    await head(study).click();
    await study.getByRole("button", { name: "Delete map.pdf" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Deleted.");
    await expect(head(study)).toHaveAccessibleName("Study (0 documents)");
  });
});
