import { DesignerEngine, type DesignerOptions } from "./engine.ts";

/**
 * The designers on a page, by name. Elements with the same `instance` share one engine, and a
 * page script gets the same one by that name, even when the script and the elements came in
 * separate bundles (the registry lives on `globalThis`).
 */
const KEY = Symbol.for("scripturetips.designer.registry");

type Registry = Map<string, DesignerEngine>;

function registry(): Registry {
  const root = globalThis as unknown as Record<symbol, Registry | undefined>;
  let found = root[KEY];
  if (!found) {
    found = new Map();
    root[KEY] = found;
  }
  return found;
}

/** The name an element uses when it has no `instance`. */
export const DEFAULT_INSTANCE = "default";

/** The designer with this name, made at once if there isn't one yet; options given configure it. */
export function getDesigner(
  name: string = DEFAULT_INSTANCE,
  options?: DesignerOptions,
): DesignerEngine {
  const all = registry();
  let engine = all.get(name);
  if (!engine) {
    engine = new DesignerEngine(name, options);
    all.set(name, engine);
  } else if (options) {
    engine.configure(options);
  }
  return engine;
}

/** The names of the designers on this page. */
export const designerNames = (): string[] => [...registry().keys()];

/** Ends a named designer (committing what's only shown) and forgets it. */
export function removeDesigner(name: string): void {
  const all = registry();
  all.get(name)?.destroy();
  all.delete(name);
}

/** What a page script reaches as `ScriptureTipsDesigner`. */
export const ScriptureTipsDesigner = {
  get: getDesigner,
  names: designerNames,
  remove: removeDesigner,
} as const;
