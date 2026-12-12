/**
 * Placed pictures cut down to what a page shows of them, before the arranged print is set: a
 * picture zoomed in on uses a small part of its pixels, but Typst would embed them all. Each
 * picture layer's visible part is cropped and, where it has more pixels than the PDF needs
 * (`ppi` at its printed size), scaled down, with libvips (`vips`); stamp.typ then places the
 * crop where that part of the whole picture would have been. The geometry mirrors stamp.typ's
 * `canvas-of` and `picture-layer`: change one, change the other.
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** The resolution of the print PDF's pictures: enough for print at any viewing distance. */
export const PRINT_PPI = 300;
/** The reading PDF's: it's only ever read on a screen. */
export const READ_PPI = 150;
/** JPEG quality of a crop. */
const QUALITY = 90;
/** Pixels kept around the visible part, so scaling down has the edge's neighbors to blend. */
const PAD = 2;

/** The page a design is drawn on, in mm: its trimmed size and its bleed (0 for reading). */
export interface Sheet {
  readonly width: number;
  readonly height: number;
  readonly bleed: number;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A picture layer as stamp.json gives it to stamp.typ. */
export interface StampImageLayer {
  readonly type: "image";
  readonly box: Box;
  readonly file: string | null;
  readonly page: number;
  readonly fit: "fill" | "fit";
  readonly zoom: number;
  readonly focus: { readonly x: number; readonly y: number };
  readonly rotation?: number;
  /** Drawn this many times wider than its own shape (absent: 1). */
  readonly stretch?: number;
  readonly crop?: Crop;
}

/**
 * A picture's crop: its file, and the part of the whole picture it is, as fractions of the whole
 * (`sw` × `sh` pixels), where stamp.typ places it.
 */
export interface Crop {
  readonly file: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly sw: number;
  readonly sh: number;
}

/** A design's spread, as stamp.json carries it: the half this page shows, and the inner bleed. */
interface Spread {
  readonly half: "left" | "right";
  readonly bleed: number;
}

/** Where a design's canvas lies across the page, in mm (stamp.typ `canvas-of`). */
export function canvasOf(sheet: Sheet, spread?: Spread | null): { ox: number; cw: number } {
  if (!spread) return { ox: sheet.bleed, cw: sheet.width };
  const cw = 2 * sheet.width + 2 * spread.bleed;
  return {
    ox: spread.half === "left" ? sheet.bleed : sheet.bleed - sheet.width - 2 * spread.bleed,
    cw,
  };
}

/**
 * A picture layer's frame size in mm (stamp.typ `picture-layer`): its box, carried out to the bleed
 * edge on each side it reaches the page's edge, unless it's turned.
 */
export function frameOf(
  layer: Pick<StampImageLayer, "box" | "rotation">,
  sheet: Sheet,
  canvas: { ox: number; cw: number },
): { fw: number; fh: number } {
  const r = layer.box;
  const near = 1e-9;
  let x0 = canvas.ox + r.x * canvas.cw;
  let y0 = sheet.bleed + r.y * sheet.height;
  let x1 = x0 + r.w * canvas.cw;
  let y1 = y0 + r.h * sheet.height;
  const flat = !layer.rotation;
  if (flat && r.x <= near) x0 = Math.min(x0, 0);
  if (flat && r.y <= near) y0 = Math.min(y0, 0);
  if (flat && r.x + r.w >= 1 - near) x1 = Math.max(x1, sheet.width + 2 * sheet.bleed);
  if (flat && r.y + r.h >= 1 - near) y1 = Math.max(y1, sheet.height + 2 * sheet.bleed);
  return { fw: x1 - x0, fh: y1 - y0 };
}

/** The pixels of a picture a frame shows, and how much to scale them by for `ppi`. */
export interface CropPlan {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** 1, or less where the crop has more pixels than `ppi` needs at its printed size. */
  readonly scale: number;
}

/**
 * What a frame (`fw` × `fh` mm) shows of a picture of `sw` × `sh` pixels, drawn as stamp.typ
 * draws it: scaled to cover the frame (`fill`) or fit in it, times `zoom`, placed by `focus`.
 * Null where the whole picture is needed as it is.
 */
export function cropPlan(
  layer: Pick<StampImageLayer, "fit" | "zoom" | "focus" | "stretch">,
  frame: { fw: number; fh: number },
  source: { sw: number; sh: number },
  ppi: number,
): CropPlan | null {
  const { fw, fh } = frame;
  const { sw, sh } = source;
  const stretch = layer.stretch ?? 1;
  if (!(fw > 0 && fh > 0 && sw > 0 && sh > 0 && layer.zoom > 0 && stretch > 0)) return null;
  const across = fw / (sw * stretch);
  const down = fh / sh;
  // mm a pixel, down; across, `stretch` times that.
  const mm = (layer.fit === "fill" ? Math.max(across, down) : Math.min(across, down)) * layer.zoom;
  const mmx = mm * stretch;
  const dx = (fw - sw * mmx) * layer.focus.x;
  const dy = (fh - sh * mm) * layer.focus.y;
  // A hair's tolerance, so a division that lands a whisker off a whole pixel doesn't add one.
  const hair = 1e-6;
  const span = (offset: number, frame: number, size: number, per: number) => {
    const from = Math.max(0, Math.floor(-offset / per + hair) - PAD);
    const to = Math.min(size, Math.ceil((frame - offset) / per - hair) + PAD);
    return { from, length: to - from };
  };
  const x = span(dx, fw, sw, mmx);
  const y = span(dy, fh, sh, mm);
  if (x.length <= 0 || y.length <= 0) return null;
  // The pixels the printed crop needs at `ppi`: across, or (a picture stretched narrower) down,
  // whichever needs more, as it's scaled alike both ways.
  const needed =
    stretch >= 1
      ? Math.ceil(((x.length * mmx) / 25.4) * ppi) / x.length
      : Math.ceil(((y.length * mm) / 25.4) * ppi) / y.length;
  const scale = Math.min(1, needed);
  const whole = x.from === 0 && y.from === 0 && x.length === sw && y.length === sh;
  if (whole && scale >= 1) return null;
  return { left: x.from, top: y.from, width: x.length, height: y.length, scale };
}

/**
 * A picture as it's seen, to crop from, and its size in pixels and whether it has an alpha band.
 * Its file is made ready first where needed: turned upright where EXIF says it's turned (a
 * phone's photo: Typst shows it turned, as browsers do), and its colors converted to sRGB where it
 * carries a color profile, since a crop is saved without metadata (an orientation carried over
 * would turn it again), and Typst reads an untagged picture as sRGB.
 */
interface Header {
  readonly file: string;
  readonly width: number;
  readonly height: number;
  readonly alpha: boolean;
}

async function header(dir: string, file: string): Promise<Header | null> {
  const read = async (f: string) => {
    const out = await run("vipsheader", ["-a", f], { cwd: dir }).catch(() => null);
    const field = (name: string) =>
      out ? new RegExp(`^${name}: (.*)$`, "m").exec(out.stdout)?.[1]?.trim() : undefined;
    const width = Number(field("width"));
    const height = Number(field("height"));
    const bands = Number(field("bands"));
    if (!(width > 0 && height > 0)) return null;
    return {
      file: f,
      width,
      height,
      alpha: bands === 2 || bands === 4,
      turned: Number(field("orientation") ?? "1") > 1,
      profile: field("icc-profile-data") !== undefined,
    };
  };
  let head = await read(file);
  const id = createHash("sha256").update(file).digest("hex").slice(0, 16);
  // Each step reads the last one's file; a step that fails leaves the picture whole.
  const step = async (operation: string, ...options: string[]) => {
    if (!head) return;
    const to = `${operation}-${id}.v`;
    const done = await run("vips", [operation, head.file, to, ...options], { cwd: dir }).catch(
      () => null,
    );
    head = done ? await read(to) : null;
  };
  if (head?.turned) await step("autorot");
  if (head?.profile) await step("icc_transform", "srgb", "--embedded");
  return head
    ? { file: head.file, width: head.width, height: head.height, alpha: head.alpha }
    : null;
}

/** What one build's crops share between its runs: each picture read (and made ready) once, each crop made once. */
export interface CropCache {
  readonly headers: Map<string, Promise<Header | null>>;
  readonly made: Map<string, Crop | null>;
}

export const cropCache = (): CropCache => ({ headers: new Map(), made: new Map() });

/** A page as stamp.json has it: its design (a picture or `back` page's), maybe a spread's layers. */
interface StampPage {
  readonly kind: string;
  readonly design?: unknown;
}

/**
 * The pages with each picture layer cut down for `sheet` at `ppi`: its crop made in `dir` and
 * named on the layer. A picture that can't be read is kept whole. A PDF page is drawn as it is (it's not pixels). Runs that share
 * a `cache` read each picture and make each crop once.
 */
export async function cropPictures<P extends StampPage>(
  pages: readonly P[],
  dir: string,
  sheet: Sheet,
  ppi: number,
  cache: CropCache = cropCache(),
): Promise<P[]> {
  const { headers, made } = cache;
  const out: P[] = [];
  for (const page of pages) {
    const design = page.design as
      | { layers?: readonly ({ type: string } | StampImageLayer)[]; spread?: Spread }
      | null
      | undefined;
    if ((page.kind !== "picture" && page.kind !== "back") || !design?.layers) {
      out.push(page);
      continue;
    }
    const canvas = canvasOf(sheet, design.spread);
    const layers = [];
    for (const layer of design.layers) {
      if (layer.type !== "image") {
        layers.push(layer);
        continue;
      }
      const l = layer as StampImageLayer;
      if (!l.file || l.file.endsWith(".pdf")) {
        layers.push(l);
        continue;
      }
      const file = l.file;
      if (!headers.has(file)) headers.set(file, header(dir, file));
      const head = await headers.get(file);
      const plan = head
        ? cropPlan(l, frameOf(l, sheet, canvas), { sw: head.width, sh: head.height }, ppi)
        : null;
      const crop = head && plan ? await cropOnce(dir, head, plan, made) : null;
      layers.push(crop ? { ...l, crop } : l);
    }
    out.push({ ...page, design: { ...design, layers } });
  }
  return out;
}

/** A crop of `file`, made once: a JPEG, or a PNG where it has an alpha band. Null if vips fails. */
async function cropOnce(
  dir: string,
  head: Header,
  plan: CropPlan,
  made: Map<string, Crop | null>,
): Promise<Crop | null> {
  const file = head.file;
  const key = JSON.stringify([file, plan]);
  if (made.has(key)) return made.get(key) ?? null;
  const name = `crop-${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;
  const target = head.alpha ? `${name}.png` : `${name}.jpg`;
  // Without metadata: an EXIF orientation carried over would turn the crop again, when it's
  // upright already.
  const options = head.alpha ? "[compression=6,strip]" : `[Q=${QUALITY},strip]`;
  const area = [plan.left, plan.top, plan.width, plan.height].map(String);
  try {
    if (plan.scale < 1) {
      const part = `${name}.v`;
      await run("vips", ["crop", file, part, ...area], { cwd: dir });
      await run("vips", ["resize", part, `${target}${options}`, String(plan.scale)], { cwd: dir });
      await rm(join(dir, part), { force: true });
    } else {
      await run("vips", ["crop", file, `${target}${options}`, ...area], { cwd: dir });
    }
  } catch (e) {
    console.warn(`crop ${file}: kept whole: ${e instanceof Error ? e.message : String(e)}`);
    made.set(key, null);
    return null;
  }
  const crop = {
    file: target,
    x: plan.left / head.width,
    y: plan.top / head.height,
    w: plan.width / head.width,
    h: plan.height / head.height,
    sw: head.width,
    sh: head.height,
  };
  made.set(key, crop);
  return crop;
}
