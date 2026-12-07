import type { LayerPatch } from "../engine.ts";
import type { Box, Design, Layer } from "../format.ts";
import type { ElementIcon } from "./icons.ts";
import { DEFAULT_STRINGS, type Strings } from "./strings.ts";

/**
 * What a host gives the elements beside the engine (designer.md §6, §7): how its pictures are
 * fetched and named, notes on a layer, overlays and guides drawn over the canvas, the starting
 * values of new text, the unit its fields are in, and its words. Kept by instance name on
 * `globalThis`, as the engines are, so elements from separate bundles find it.
 */

/** A picture ready to draw: where it is and its pixel size. */
export interface AssetImage {
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

/** What `resolveAsset` gives: the image, "waiting" while the host makes it, or "missing". */
export type AssetState = AssetImage | "waiting" | "missing";

/** What the toolbox says about a picture. */
export interface AssetInfo {
  readonly name: string;
  /** A PDF's pages, so its page can be chosen; 1 or absent for an image. */
  readonly pages?: number;
  /** A small image of it. */
  readonly thumbnail?: string;
}

/** A note on a layer in the toolbox (a picture printing at a low resolution). */
export interface LayerNote {
  readonly text: string;
  /** Marked in the layer list and shown as a warning. */
  readonly warning?: boolean;
}

/** Text drawn over the canvas, not part of the design (a picture's required credit). */
export interface Overlay {
  readonly text: string;
  /** Its center across, and its foot above the canvas's bottom, as fractions of the canvas. */
  readonly x: number;
  readonly bottom: number;
  /** In the canvas's text unit (pt on a canvas in mm). */
  readonly size: number;
}

/** A line or area drawn over the canvas, never saved (a margin, the bleed, the fold). */
export interface Guide {
  readonly kind: "margin" | "bleed" | "fold";
  readonly box: Box;
}

/** A button that adds text with these starting values (Heading, Caption). */
export interface TextPreset {
  readonly label: string;
  readonly init: LayerPatch;
  /** Its tile's icon: plain text without it. */
  readonly icon?: Exclude<ElementIcon, "picture">;
}

export interface DesignerHost {
  readonly resolveAsset?: (asset: string, page: number) => Promise<AssetState>;
  readonly describeAsset?: (asset: string) => Promise<AssetInfo | null>;
  readonly notes?: (layer: Layer, design: Design) => readonly LayerNote[];
  readonly overlays?: (design: Design) => readonly Overlay[];
  readonly guides?: () => readonly Guide[];
  /** The text tiles; one *Text* tile without them. */
  readonly textPresets?: readonly TextPreset[];
  /** The unit the place and size fields are in: the canvas's own without it. */
  readonly displayUnit?: "mm" | "in" | "px";
  readonly strings?: Partial<Strings>;
}

interface HostEntry {
  host: DesignerHost;
  listeners: Set<() => void>;
  images: Map<string, AssetState | "loading">;
  infos: Map<string, AssetInfo | null | "loading">;
  timers: Set<ReturnType<typeof setTimeout>>;
}

const KEY = Symbol.for("scripturetips.designer.hosts");

function entries(): Map<string, HostEntry> {
  const root = globalThis as unknown as Record<symbol, Map<string, HostEntry> | undefined>;
  let found = root[KEY];
  if (!found) {
    found = new Map();
    root[KEY] = found;
  }
  return found;
}

function entry(name: string): HostEntry {
  const all = entries();
  let e = all.get(name);
  if (!e) {
    e = { host: {}, listeners: new Set(), images: new Map(), infos: new Map(), timers: new Set() };
    all.set(name, e);
  }
  return e;
}

const notify = (e: HostEntry) => {
  for (const l of [...e.listeners]) {
    try {
      l();
    } catch (error) {
      console.error(error);
    }
  }
};

/** Sets an instance's host; its pictures are fetched again. */
export function setHost(name: string, host: DesignerHost): void {
  const e = entry(name);
  e.host = host;
  e.images.clear();
  e.infos.clear();
  notify(e);
}

export const hostOf = (name: string): DesignerHost => entry(name).host;

/** Calls `fn` when the host changes or one of its pictures arrives. */
export function onHost(name: string, fn: () => void): () => void {
  const e = entry(name);
  e.listeners.add(fn);
  return () => e.listeners.delete(fn);
}

/**
 * Each instance's toolbox tab, kept apart from the toolbox element: a host that draws the toolbox
 * again (moving it, or showing its panel again after a save) finds it on the tab it was on.
 * Forgotten with the host, so the next design starts on the first tab.
 */
export const openTabs = new Map<string, string>();

/**
 * Each instance's layers whose proportions have been locked or unlocked (the size bar's chain), by
 * layer ID: kept apart from the canvas element for the same reason, and forgotten with the host.
 */
export const ratioLocks = new Map<string, Map<string, boolean>>();

/** Forgets an instance's host. */
export function removeHost(name: string): void {
  openTabs.delete(name);
  ratioLocks.delete(name);
  const e = entries().get(name);
  if (!e) return;
  for (const t of e.timers) clearTimeout(t);
  entries().delete(name);
}

export const stringsOf = (name: string): Strings => ({
  ...DEFAULT_STRINGS,
  ...entry(name).host.strings,
});

/** How long to wait before asking again for a picture the host is still making. */
const RETRY_MS = 3000;

/** A picture as far as it's known; asked of the host the first time (again while "waiting"). */
export function assetImage(name: string, asset: string, page: number): AssetState | "loading" {
  const e = entry(name);
  const key = `${asset}:${page}`;
  const known = e.images.get(key);
  if (known) return known;
  const resolve = e.host.resolveAsset;
  if (!resolve) return "missing";
  e.images.set(key, "loading");
  const host = e.host;
  const ask = () => {
    resolve(asset, page).then(
      (state) => {
        if (entry(name).host !== host) return;
        e.images.set(key, state);
        notify(e);
        if (state === "waiting") {
          const timer = setTimeout(() => {
            e.timers.delete(timer);
            ask();
          }, RETRY_MS);
          e.timers.add(timer);
        }
      },
      () => {
        e.images.set(key, "missing");
        notify(e);
      },
    );
  };
  ask();
  return "loading";
}

/** What the host says about a picture; undefined until it has answered. */
export function assetInfo(name: string, asset: string): AssetInfo | null | undefined {
  const e = entry(name);
  const known = e.infos.get(asset);
  if (known === "loading") return undefined;
  if (known !== undefined) return known;
  const describe = e.host.describeAsset;
  if (!describe) return null;
  e.infos.set(asset, "loading");
  const host = e.host;
  describe(asset).then(
    (info) => {
      if (entry(name).host !== host) return;
      e.infos.set(asset, info);
      notify(e);
    },
    () => {
      e.infos.set(asset, null);
      notify(e);
    },
  );
  return undefined;
}
