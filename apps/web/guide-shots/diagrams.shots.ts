import { writeFileSync } from "node:fs";
import { test } from "@playwright/test";

/**
 * Drawings for the guide, made here so they are redrawn with the rest. Each is an SVG, drawn
 * into a page and saved as a picture in guide/en-NZ/images.
 */

const BLUE = "#0b57a4";
const INK = "#1d2733";
const GREY = "#5b6675";
const PAPER = "#ffffff";
const FONT = "font-family:Helvetica,Arial,sans-serif";

/** A box with a title and, under it, small lines of text. */
function box(
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  lines: string[],
  fill = PAPER,
  stroke = BLUE,
) {
  const text = lines
    .map(
      (l, i) =>
        `<text x="${x + w / 2}" y="${y + 58 + i * 22}" text-anchor="middle" font-size="15" fill="${GREY}">${l}</text>`,
    )
    .join("");
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>
<text x="${x + w / 2}" y="${y + 32}" text-anchor="middle" font-size="19" font-weight="600" fill="${INK}">${title}</text>${text}`;
}

function arrow(x1: number, y1: number, x2: number, y2: number, label: string[], above = true) {
  const mx = (x1 + x2) / 2;
  const ly = above ? y1 - 24 - (label.length - 1) * 18 : y1 + 28;
  const t = label
    .map(
      (l, i) =>
        `<text x="${mx}" y="${ly + i * 18}" text-anchor="middle" font-size="15" fill="${INK}">${l}</text>`,
    )
    .join("");
  return `<line x1="${x1}" y1="${y1}" x2="${x2 - 10}" y2="${y2}" stroke="${INK}" stroke-width="2.5"/>
<polygon points="${x2},${y2} ${x2 - 14},${y2 - 7} ${x2 - 14},${y2 + 7}" fill="${INK}"/>${t}`;
}

const EDITIONS = `<svg xmlns="http://www.w3.org/2000/svg" width="1180" height="380" viewBox="0 0 1180 380" style="${FONT}">
<rect width="1180" height="380" fill="#fdfcf8"/>
${box(30, 120, 200, 110, "Compilation", ["Your text,", "“My Bible”."], "#eef4fb")}
${arrow(230, 175, 380, 175, ["Make an edition:", "a copy, as it", "is now"], true)}
<rect x="380" y="30" width="770" height="320" rx="16" fill="#f6f8fb" stroke="${GREY}" stroke-width="2" stroke-dasharray="8 6"/>
<text x="400" y="62" font-size="20" font-weight="600" fill="${INK}">Edition: “Family Bible”</text>
<text x="400" y="86" font-size="15" fill="${GREY}">A Bible you are preparing to print. It always has at least one release.</text>
${box(410, 130, 200, 110, "Release 1", ["The first release,", "made with the edition."])}
${arrow(610, 185, 690, 185, ["Make", "a copy"], true)}
${box(690, 130, 200, 110, "Release 2", ["Pocket size,", "fewer notes."])}
${arrow(890, 185, 970, 185, ["Make", "a copy"], true)}
${box(970, 130, 150, 110, "Release 3", ["…"])}
<text x="510" y="276" text-anchor="middle" font-size="15" fill="${INK}">Draft: change anything</text>
<text x="790" y="276" text-anchor="middle" font-size="15" fill="${INK}">Published: locked</text>
<text x="1045" y="276" text-anchor="middle" font-size="15" fill="${INK}">Draft</text>
<text x="765" y="324" text-anchor="middle" font-size="15" fill="${GREY}">Each release has its own pages, size and style. Changing one never changes another.</text>
</svg>`;

/** A page rectangle with its number. */
function pageBox(x: number, y: number, w: number, h: number, n: string, fill = PAPER) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${INK}" stroke-width="2"/>
<text x="${x + w / 2}" y="${y + h / 2 + 12}" text-anchor="middle" font-size="34" font-weight="600" fill="${BLUE}">${n}</text>`;
}

/** One side of a sheet: two pages side by side, with a label under it. */
function side(x: number, y: number, left: string, right: string, label: string) {
  return `${pageBox(x, y, 90, 124, left)}${pageBox(x + 90, y, 90, 124, right)}
<line x1="${x + 90}" y1="${y - 6}" x2="${x + 90}" y2="${y + 130}" stroke="${GREY}" stroke-width="1.5" stroke-dasharray="5 4"/>
<text x="${x + 90}" y="${y + 154}" text-anchor="middle" font-size="15" fill="${INK}">${label}</text>`;
}

const ORDER = `<svg xmlns="http://www.w3.org/2000/svg" width="1320" height="640" viewBox="0 0 1320 640" style="${FONT}">
<rect width="1320" height="640" fill="#fdfcf8"/>
<text x="30" y="40" font-size="21" font-weight="600" fill="${INK}">One sheet, folded once: four pages</text>
${side(30, 70, "4", "1", "The front of the sheet")}
${side(250, 70, "2", "3", "The back of the sheet")}
<text x="475" y="150" font-size="34" fill="${INK}">→</text>
<text x="520" y="105" font-size="15" fill="${INK}">Fold on the dashed line</text>
<text x="520" y="127" font-size="15" fill="${INK}">and the pages fall in order:</text>
${pageBox(520, 145, 80, 108, "1")}${pageBox(604, 145, 80, 108, "2")}${pageBox(688, 145, 80, 108, "3")}${pageBox(772, 145, 80, 108, "4")}
<text x="30" y="330" font-size="21" font-weight="600" fill="${INK}">Two sheets, one inside the other, folded once: eight pages</text>
<text x="30" y="358" font-size="15" fill="${GREY}">Outer sheet</text>
${side(30, 372, "8", "1", "Front")}
${side(250, 372, "2", "7", "Back")}
<text x="500" y="358" font-size="15" fill="${GREY}">Inner sheet, laid inside the outer one</text>
${side(500, 372, "6", "3", "Front")}
${side(720, 372, "4", "5", "Back")}
<text x="960" y="430" font-size="16" fill="${INK}">Look at any side:</text>
<text x="960" y="456" font-size="16" fill="${INK}">8 + 1 = 9, 2 + 7 = 9,</text>
<text x="960" y="482" font-size="16" fill="${INK}">6 + 3 = 9, 4 + 5 = 9.</text>
<text x="960" y="518" font-size="16" fill="${GREY}">The pages on a side add up to</text>
<text x="960" y="542" font-size="16" fill="${GREY}">one more than the booklet's pages.</text>
</svg>`;

const BLEED = `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="520" viewBox="0 0 1100 520" style="${FONT}">
<rect width="1100" height="520" fill="#fdfcf8"/>
<rect x="60" y="40" width="360" height="440" fill="#cfe8f6" stroke="${BLUE}" stroke-width="2"/>
<rect x="84" y="64" width="312" height="392" fill="#ffffff" stroke="${INK}" stroke-width="2"/>
<rect x="116" y="96" width="248" height="328" fill="none" stroke="${GREY}" stroke-width="2" stroke-dasharray="7 5"/>
<text x="240" y="268" text-anchor="middle" font-size="18" fill="${GREY}">Text and pictures</text>
<text x="240" y="292" text-anchor="middle" font-size="18" fill="${GREY}">live in here</text>
<line x1="420" y1="52" x2="500" y2="52" stroke="${BLUE}" stroke-width="2"/>
<text x="510" y="58" font-size="17" fill="${INK}"><tspan font-weight="600">Bleed</tspan>: paper printed beyond the page,</text>
<text x="510" y="80" font-size="17" fill="${INK}">so cutting a little off never leaves a white edge.</text>
<line x1="396" y1="150" x2="500" y2="150" stroke="${INK}" stroke-width="2"/>
<text x="510" y="156" font-size="17" fill="${INK}"><tspan font-weight="600">Trim line</tspan>: where the paper is cut.</text>
<text x="510" y="178" font-size="17" fill="${INK}">This is the finished page.</text>
<line x1="364" y1="250" x2="500" y2="250" stroke="${GREY}" stroke-width="2" stroke-dasharray="7 5"/>
<text x="510" y="256" font-size="17" fill="${INK}"><tspan font-weight="600">Margin</tspan>: the space kept clear inside the</text>
<text x="510" y="278" font-size="17" fill="${INK}">trim, so nothing is cut or lost in the binding.</text>
</svg>`;

const BINDINGS = `<svg xmlns="http://www.w3.org/2000/svg" width="1180" height="360" viewBox="0 0 1180 360" style="${FONT}">
<rect width="1180" height="360" fill="#fdfcf8"/>
<!-- saddle stitch -->
<rect x="40" y="70" width="110" height="150" fill="#fff" stroke="${INK}" stroke-width="2"/>
<rect x="150" y="70" width="110" height="150" fill="#fff" stroke="${INK}" stroke-width="2"/>
<rect x="144" y="105" width="12" height="8" fill="${BLUE}"/><rect x="144" y="175" width="12" height="8" fill="${BLUE}"/>
<text x="150" y="40" text-anchor="middle" font-size="19" font-weight="600" fill="${INK}">Saddle stitch</text>
<text x="150" y="255" text-anchor="middle" font-size="15" fill="${GREY}">Folded sheets, stapled</text>
<text x="150" y="276" text-anchor="middle" font-size="15" fill="${GREY}">through the fold.</text>
<text x="150" y="297" text-anchor="middle" font-size="15" fill="${GREY}">Thin books only.</text>
<!-- perfect bound -->
<rect x="340" y="70" width="14" height="150" fill="${BLUE}"/>
<rect x="354" y="70" width="100" height="150" fill="#fff" stroke="${INK}" stroke-width="2"/>
<rect x="340" y="70" width="114" height="150" fill="none" stroke="${INK}" stroke-width="2"/>
<line x1="360" y1="90" x2="448" y2="90" stroke="#bbb"/><line x1="360" y1="110" x2="448" y2="110" stroke="#bbb"/><line x1="360" y1="130" x2="448" y2="130" stroke="#bbb"/>
<text x="400" y="40" text-anchor="middle" font-size="19" font-weight="600" fill="${INK}">Perfect bound</text>
<text x="400" y="255" text-anchor="middle" font-size="15" fill="${GREY}">Pages cut square and</text>
<text x="400" y="276" text-anchor="middle" font-size="15" fill="${GREY}">glued into a soft cover</text>
<text x="400" y="297" text-anchor="middle" font-size="15" fill="${GREY}">at the spine.</text>
<!-- coil -->
<rect x="650" y="70" width="110" height="150" fill="#fff" stroke="${INK}" stroke-width="2"/>
${[0, 1, 2, 3, 4, 5, 6].map((k) => `<ellipse cx="650" cy="${90 + k * 20}" rx="14" ry="7" fill="none" stroke="${BLUE}" stroke-width="3"/>`).join("")}
<text x="705" y="40" text-anchor="middle" font-size="19" font-weight="600" fill="${INK}">Coil-bound</text>
<text x="705" y="255" text-anchor="middle" font-size="15" fill="${GREY}">Holes along the edge, a</text>
<text x="705" y="276" text-anchor="middle" font-size="15" fill="${GREY}">coil threaded through.</text>
<text x="705" y="297" text-anchor="middle" font-size="15" fill="${GREY}">Opens flat.</text>
<!-- hardcover -->
<rect x="950" y="62" width="130" height="166" fill="#1d3a5f" stroke="${INK}" stroke-width="2"/>
<rect x="958" y="70" width="114" height="150" fill="#fff" stroke="${INK}" stroke-width="2"/>
<rect x="950" y="62" width="14" height="166" fill="#16294a"/>
<text x="1015" y="40" text-anchor="middle" font-size="19" font-weight="600" fill="${INK}">Hardcover</text>
<text x="1015" y="255" text-anchor="middle" font-size="15" fill="${GREY}">Sewn or glued pages in a</text>
<text x="1015" y="276" text-anchor="middle" font-size="15" fill="${GREY}">stiff cover, made apart</text>
<text x="1015" y="297" text-anchor="middle" font-size="15" fill="${GREY}">and joined to it.</text>
</svg>`;

async function draw(
  page: import("@playwright/test").Page,
  svg: string,
  w: number,
  h: number,
  name: string,
) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<body style="margin:0">${svg}</body>`);
  writeFileSync(`guide/en-NZ/images/${name}.png`, await page.locator("svg").screenshot());
}

test("the drawings of printing order, bleed and the bindings", async ({ page }) => {
  await draw(page, ORDER, 1320, 640, "printing-order");
  await draw(page, BLEED, 1100, 520, "trim-and-bleed");
  await draw(page, BINDINGS, 1180, 360, "bindings");
});

test("the drawing of a compilation, an edition and its releases", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 380 });
  await page.setContent(`<body style="margin:0">${EDITIONS}</body>`);
  const png = await page.locator("svg").screenshot();
  writeFileSync("guide/en-NZ/images/editions-and-releases.png", png);
});
