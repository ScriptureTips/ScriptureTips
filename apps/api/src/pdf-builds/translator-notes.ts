/**
 * Which translator's notes go with an edition's verses (domain-model §2.6, §8). The same rule
 * makes what the edition's page shows and what its PDF builds print.
 */

/** The parts of a compilation's verse the rule reads and changes. */
export interface NoteVerse {
  /** The catalog ID of the translation its words are from; none for the user's own wording. */
  readonly source?: string;
  readonly canonical: readonly string[];
  /** Inline markup (a list). */
  readonly content: unknown;
  readonly notes: readonly unknown[];
}

/** A note of a translation the compilation takes no text from. */
export interface OtherNote {
  /** Its translation's abbreviation. */
  readonly from: string;
  /** The canonical verses it's on. */
  readonly canonical: readonly string[];
  readonly kind: string;
  /** The publisher's own category ("screen"), if it gives one. */
  readonly category: string | null;
  readonly body: readonly unknown[];
}

/** Added notes are numbered from here, clear of any a verse already has or marks. */
const ADDED = 1_000_000;

const isBreak = (node: unknown) => {
  const type = (node as { type?: unknown } | null)?.type;
  return type === "block" || type === "heading";
};

/**
 * The verses with the notes the edition has. A verse keeps the compilation's own notes, and its
 * source's (reworded ones too) only if that source is `included`. Each of `others` is added to
 * the first verse it's on, marked at the end of its words.
 */
export function withEditionNotes<V extends NoteVerse>(
  verses: readonly V[],
  included: ReadonlySet<string>,
  others: readonly OtherNote[],
): V[] {
  const added = new Map<number, OtherNote[]>();
  const first = new Map<string, number>();
  verses.forEach((v, i) => {
    for (const c of v.canonical) if (!first.has(c)) first.set(c, i);
  });
  for (const note of others) {
    const at = note.canonical.map((c) => first.get(c)).find((i) => i !== undefined);
    if (at !== undefined) added.set(at, [...(added.get(at) ?? []), note]);
  }
  let position = ADDED;
  return verses.map((v, i) => {
    const kept = v.notes.filter(
      (n) =>
        (n as { origin?: string }).origin === "own" ||
        (v.source !== undefined && included.has(v.source)),
    );
    const extra = (added.get(i) ?? []).map((n) => ({
      position: position++,
      kind: n.kind,
      caller: "+",
      category: n.category,
      span: null,
      body: n.body,
      from: n.from,
    }));
    // Before any paragraph or heading that ends the verse: those open what follows it.
    const content = v.content as readonly unknown[];
    let end = content.length;
    while (end > 0 && isBreak(content[end - 1])) end--;
    const marks = extra.map((n) => ({ type: "note", position: n.position }));
    return {
      ...v,
      notes: [...kept, ...extra],
      content: [...content.slice(0, end), ...marks, ...content.slice(end)],
    };
  });
}

/**
 * The verses with `others` added, as `withEditionNotes` adds them, keeping every note they have:
 * a release's notes imported from another translation (book-designer.md §8, the Content tool).
 * Each verse's added notes are numbered past those it has. Says how many were added.
 */
export function addNotes<V extends NoteVerse>(
  verses: readonly V[],
  others: readonly OtherNote[],
): { verses: V[]; added: number } {
  const first = new Map<string, number>();
  verses.forEach((v, i) => {
    for (const c of v.canonical) if (!first.has(c)) first.set(c, i);
  });
  const onto = new Map<number, OtherNote[]>();
  for (const note of others) {
    const at = note.canonical.map((c) => first.get(c)).find((i) => i !== undefined);
    if (at !== undefined) onto.set(at, [...(onto.get(at) ?? []), note]);
  }
  let added = 0;
  const out = verses.map((v, i) => {
    const notes = onto.get(i);
    if (!notes) return v;
    let position = Math.max(
      ADDED,
      ...v.notes.map((n) => ((n as { position?: number }).position ?? 0) + 1),
    );
    const extra = notes.map((n) => ({
      position: position++,
      kind: n.kind,
      caller: "+",
      category: n.category,
      span: null,
      body: n.body,
      from: n.from,
    }));
    added += extra.length;
    const content = v.content as readonly unknown[];
    let end = content.length;
    while (end > 0 && isBreak(content[end - 1])) end--;
    const marks = extra.map((n) => ({ type: "note", position: n.position }));
    return {
      ...v,
      notes: [...v.notes, ...extra],
      content: [...content.slice(0, end), ...marks, ...content.slice(end)],
    };
  });
  return { verses: out, added };
}

/** `all` cut back into runs as long as each of `like`, in order. */
export function regroup<T>(all: readonly T[], like: readonly { readonly length: number }[]): T[][] {
  let next = 0;
  return like.map(({ length }) => {
    const run = all.slice(next, next + length);
    next += length;
    return run;
  });
}
