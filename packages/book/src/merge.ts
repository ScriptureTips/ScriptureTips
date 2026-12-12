/**
 * Merging two devices' changes to one release (docs/book-designer.md §8, *Two devices*). A save
 * says what it started from (`base`), so what it changed (`mine`) is told apart from what changed
 * on the server since (`theirs`): changes to different items both stand, and a change to the same
 * item on both sides is a conflict, never one silently over the other.
 */
export type Merged<T> = { readonly ok: true; readonly value: T } | { readonly ok: false };

const CONFLICT = { ok: false } as const;

const text = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  ) ?? "";

/** Equal as saved: an object's keys in any order, an undefined one as if absent. */
export const same = (a: unknown, b: unknown): boolean => text(a) === text(b);

type Item = Record<string, unknown> & { readonly id: string };

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const isItems = (v: unknown): v is Item[] =>
  Array.isArray(v) && v.every((x) => isObject(x) && typeof x["id"] === "string");
const isPlain = (v: unknown): v is (string | number)[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string" || typeof x === "number");

/**
 * Merges objects key by key, lists of things with an `id` item by item, and plain lists as sets
 * (the books left out, say). `whole` names the keys, by their path, never merged inside: a page's
 * design is one item.
 */
export function merge3<T>(
  base: T,
  mine: T,
  theirs: T,
  whole: (path: readonly string[]) => boolean = () => false,
): Merged<T> {
  return merge(base, mine, theirs, [], whole) as Merged<T>;
}

function merge(
  base: unknown,
  mine: unknown,
  theirs: unknown,
  path: readonly string[],
  whole: (path: readonly string[]) => boolean,
): Merged<unknown> {
  if (same(mine, base)) return { ok: true, value: theirs };
  if (same(theirs, base) || same(mine, theirs)) return { ok: true, value: mine };
  if (whole(path)) return CONFLICT;
  const lists = [base ?? [], mine ?? [], theirs ?? []];
  if (Array.isArray(mine) || Array.isArray(theirs)) {
    const [b, m, t] = lists;
    if (isPlain(b) && isPlain(m) && isPlain(t)) return { ok: true, value: sets(b, m, t) };
    if (isItems(b) && isItems(m) && isItems(t)) return items(b, m, t, path, whole);
    return CONFLICT;
  }
  const before = base ?? {};
  if (!isObject(before) || !isObject(mine) || !isObject(theirs)) return CONFLICT;
  const out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const merged = merge(before[key], mine[key], theirs[key], [...path, key], whole);
    if (!merged.ok) return CONFLICT;
    if (merged.value !== undefined) out[key] = merged.value;
  }
  return { ok: true, value: out };
}

/** What either side added, without what either took out. */
function sets(base: (string | number)[], mine: (string | number)[], theirs: (string | number)[]) {
  const had = new Set(base);
  const kept = new Set(mine);
  return [
    ...theirs.filter((x) => kept.has(x) || !had.has(x)),
    ...mine.filter((x) => !had.has(x) && !theirs.includes(x)),
  ];
}

function items(
  base: Item[],
  mine: Item[],
  theirs: Item[],
  path: readonly string[],
  whole: (path: readonly string[]) => boolean,
): Merged<unknown> {
  const of = (list: Item[]) => new Map(list.map((x) => [x.id, x]));
  const [b, m, t] = [of(base), of(mine), of(theirs)];
  const merged = new Map<string, unknown>();
  for (const id of new Set([...t.keys(), ...m.keys()])) {
    // Taken out on one side: gone, unless the other side changed it since.
    if (b.has(id) && (!m.has(id) || !t.has(id))) {
      if (!same(m.get(id) ?? t.get(id), b.get(id))) return CONFLICT;
      continue;
    }
    const x = merge(b.get(id), m.get(id), t.get(id), [...path, "*"], whole);
    if (!x.ok) return CONFLICT;
    merged.set(id, x.value);
  }
  // In my order where I reordered, else theirs; the other side's new ones after their neighbor.
  const common = (list: Item[]) =>
    list.map((x) => x.id).filter((id) => b.has(id) && merged.has(id));
  const reordered = !same(
    common(mine),
    common(base).filter((id) => m.has(id)),
  );
  const [lead, follow] = reordered ? [mine, theirs] : [theirs, mine];
  const order = lead.map((x) => x.id).filter((id) => merged.has(id));
  follow.forEach((x, i) => {
    if (!merged.has(x.id) || order.includes(x.id)) return;
    const previous = follow.slice(0, i).findLast((p) => order.includes(p.id))?.id;
    order.splice(previous === undefined ? 0 : order.indexOf(previous) + 1, 0, x.id);
  });
  return { ok: true, value: order.map((id) => merged.get(id)) };
}
