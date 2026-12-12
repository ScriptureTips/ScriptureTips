/**
 * The test data seeder (testing.md §2): an account for each address given, as one of the
 * scenario's personas (scenario.ts), with its handle, canon and profile set and its compilations,
 * collections, annotations and links made through the API's own services, so every reference,
 * rule and license is checked as it is for a person. Each also gets an edition of its first
 * compilation, printing a few short books on A5 with picture leaves already designed (`printing`),
 * its full build asked for. Nothing is published.
 * Each account is recorded in `seeded_account`, which the teardown (teardown.ts) requires.
 *
 * The accounts sign in as everyone does, with a code emailed to the address: no session is made
 * here.
 */

import { randomBytes } from "node:crypto";
import {
  type Arrangement,
  DEFAULT_LAYOUT,
  type LeafInsert,
  layoutSettings,
  type PageDesign,
} from "@scripturetips/book";
import { PAGE_LIMITS, PAGE_TEMPLATES } from "@scripturetips/book/page";
import {
  and,
  annotation,
  annotationCollection,
  annotationCollectionItem,
  asc,
  compilation,
  type Database,
  document,
  editionRelease,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  scriptureLink,
  seededAccount,
  sql,
  storedFile,
  translation,
  user,
  verseText,
} from "@scripturetips/db";
import { checkDesign, type Design } from "@scripturetips/designer";
import { parseOsisPassage } from "@scripturetips/passage";
import { formatPassage } from "@scripturetips/reference";
import type { AnnotationsService } from "../annotations/annotations.service.ts";
import type { CollectionsService } from "../annotations/collections.service.ts";
import { isReservedHandle } from "../auth/reserved-handles.ts";
import type { User } from "../auth/session.ts";
import type { CompilationsService } from "../compilations/compilations.service.ts";
import { editableText, type Inline, plainText } from "../compilations/wording.ts";
import type { LinksService } from "../links/links.service.ts";
import type { Anchor } from "../links/words.ts";
import type { ReleaseBuildService } from "../pdf-builds/release-build.service.ts";
import type { ReleasesService } from "../pdf-builds/releases.service.ts";
import {
  PERSONAS,
  type Persona,
  SCENARIO_TRANSLATIONS,
  type SeedEdit,
  type SeedWords,
} from "./scenario.ts";
import {
  planStudy,
  random,
  STUDY_PLANS,
  type StudyPlan,
  type StudyVerse,
  THEMES,
} from "./study.ts";

/** The translation the year of study reads and pins words in. */
const STUDY_TRANSLATION = "eng-kjv";

export interface SeedServices {
  readonly db: Database;
  readonly compilations: CompilationsService;
  readonly annotations: AnnotationsService;
  readonly links: LinksService;
  readonly collections: CollectionsService;
  readonly releases: ReleasesService;
  readonly builds: ReleaseBuildService;
}

export interface SeededAccount {
  readonly email: string;
  readonly handle: string;
  readonly persona: string;
}

/** An address as accounts store it: trimmed and lowercase, its `+tag` kept. */
export const accountEmail = (address: string): string => address.trim().toLowerCase();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Words found in their verse: what a link or an annotation pins. */
interface Pinned {
  readonly source: string;
  readonly quote: string;
  readonly anchor: Anchor;
}

/** The persona for the `n`th address: in turn, again from the first after the last. */
export const personaFor = (n: number): Persona => PERSONAS[n % PERSONAS.length] as Persona;

/** A translation's verse's words, as the reader counts them for an anchor. */
async function verseWords(
  db: Database,
  catalogId: string,
  osis: string,
): Promise<{ canonical: string[]; text: string } | null> {
  const [row] = await db
    .select({ canonical: verseText.canonical, content: verseText.content })
    .from(verseText)
    .innerJoin(translation, eq(translation.id, verseText.translationId))
    .where(
      and(
        eq(translation.catalogId, catalogId),
        sql`${verseText.canonical} @> ARRAY[${osis}]::text[]`,
      ),
    )
    .limit(1);
  if (!row) return null;
  return { canonical: row.canonical, text: plainText(row.content as Inline[]) };
}

/**
 * Everything the scenario needs from the database, checked before any account is made: the
 * translations, and each verse with the words it pins or edits. Throws, naming what's missing.
 */
export async function checkScenario(db: Database, personas: readonly Persona[]): Promise<void> {
  const loaded = await db
    .select({ id: translation.catalogId })
    .from(translation)
    .where(inArray(translation.catalogId, [...SCENARIO_TRANSLATIONS]));
  const missing = SCENARIO_TRANSLATIONS.filter((t) => !loaded.some((l) => l.id === t));
  if (missing.length > 0)
    throw new Error(`These translations aren't loaded: ${missing.join(", ")}`);
  const problems: string[] = [];
  for (const p of personas) {
    for (const c of p.compilations)
      for (const e of c.edits) if (!(await editedText(db, e))) problems.push(describeEdit(e));
    for (const w of wordsOf(p))
      if (!(await pin(db, w))) problems.push(`"${w.quote}" in ${w.in} ${w.verse}`);
  }
  if (problems.length > 0)
    throw new Error(`The scenario's words weren't found: ${[...new Set(problems)].join("; ")}`);
}

const describeEdit = (e: SeedEdit) => `"${e.replace[0]}" in ${e.source} ${e.reference}`;

const wordsOf = (p: Persona): SeedWords[] => [
  ...p.collections.flatMap((c) => [...c.annotations, ...c.links]),
  ...p.loose.annotations,
  ...p.loose.links,
];

/** The source's verse with the edit's words replaced; null if they aren't in it. */
async function editedText(db: Database, e: SeedEdit): Promise<string | null> {
  const words = await verseWords(db, e.source, e.reference);
  if (!words) return null;
  const text = editableText([words.text]);
  return text.includes(e.replace[0]) ? text.replace(e.replace[0], e.replace[1]) : null;
}

/** The words' place in their verse, as the reader would pin them; null if they aren't in it. */
async function pin(db: Database, w: SeedWords): Promise<Pinned | null> {
  const words = await verseWords(db, w.in, w.verse);
  const offset = words?.text.indexOf(w.quote) ?? -1;
  if (!words || offset < 0) return null;
  const verse = words.canonical.join(" ");
  return {
    source: w.verse,
    quote: w.quote,
    anchor: {
      in: w.in,
      compilation: "",
      start: { verse, offset },
      end: { verse, offset: offset + w.quote.length },
    },
  };
}

/** A handle not taken: the persona's name, `test` and four random letters or digits. */
async function freeHandle(db: Database, persona: Persona): Promise<string> {
  for (;;) {
    const tail = randomBytes(4).toString("hex").slice(0, 4);
    const handle = `${persona.id}-test-${tail}`;
    if (isReservedHandle(handle)) continue;
    const [taken] = await db.select({ id: user.id }).from(user).where(eq(user.handle, handle));
    if (!taken) return handle;
  }
}

/**
 * Checks the addresses: well formed, not repeated, and none with an account already (spelled
 * exactly so: a `+tag` makes another address). Throws, naming them.
 */
export async function checkAddresses(
  db: Database,
  addresses: readonly string[],
): Promise<string[]> {
  const emails = addresses.map(accountEmail);
  if (emails.length === 0) throw new Error("Give at least one email address");
  const bad = emails.filter((e) => !EMAIL.test(e));
  if (bad.length > 0) throw new Error(`Not email addresses: ${bad.join(", ")}`);
  if (new Set(emails).size !== emails.length) throw new Error("An address is given twice");
  const taken = await db
    .select({ email: user.email })
    .from(user)
    .where(inArray(user.email, emails));
  if (taken.length > 0)
    throw new Error(
      `These addresses already have an account, so they aren't seeded: ${taken.map((t) => t.email).join(", ")}`,
    );
  return emails;
}

/** Seeds an account for each address; `log` hears what's made. */
export async function seed(
  s: SeedServices,
  addresses: readonly string[],
  log: (line: string) => void = () => {},
): Promise<SeededAccount[]> {
  const emails = await checkAddresses(s.db, addresses);
  await checkScenario(s.db, PERSONAS.slice(0, emails.length));
  const made: SeededAccount[] = [];
  for (const [n, email] of emails.entries()) {
    const persona = personaFor(n);
    const handle = await freeHandle(s.db, persona);
    // The account and its marker together, so a seed that fails later can still be torn down.
    const owner = await s.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(user)
        .values({
          email,
          // As a code sign-in leaves it: the address has been proven by the code.
          emailVerified: true,
          name: persona.name,
          handle,
          canon: persona.canon,
          country: persona.country,
          gender: persona.gender,
          ageBracket: persona.ageBracket,
        })
        .returning();
      if (!row) throw new Error(`No account was made for ${email}`);
      await tx.insert(seededAccount).values({ userId: row.id, persona: persona.id });
      return row;
    });
    log(`${email}: @${handle} (${persona.id})`);
    await fill(s, owner, persona, log);
    await studyYear(s, owner, persona, log);
    await printing(s, { ...owner, handle }, persona, log);
    made.push({ email, handle, persona: persona.id });
  }
  return made;
}

/** The persona's compilations, collections, annotations and links. */
async function fill(
  s: SeedServices,
  owner: User,
  persona: Persona,
  log: (line: string) => void,
): Promise<void> {
  for (const c of persona.compilations) {
    const { slug } = await s.compilations.create(owner, {
      title: c.title,
      abbreviation: c.abbreviation,
      base: c.base,
    });
    for (const r of c.rules) await s.compilations.addRule(owner, slug, r);
    if (c.verses.length > 0) await s.compilations.takeVerses(owner, slug, [...c.verses]);
    for (const e of c.edits) {
      const text = await editedText(s.db, e);
      if (!text) throw new Error(`The edit's words weren't found: ${describeEdit(e)}`);
      await s.compilations.saveVerse(owner, slug, {
        reference: e.reference,
        source: e.source,
        text,
        changeNote: e.changeNote,
      });
    }
    for (const n of c.notes)
      await s.compilations.changeNote(owner, slug, n.reference, {
        add: { text: n.text, after: n.after },
      });
    log(`  compilation ${c.abbreviation}: ${c.title}`);
  }

  const pinned = async (w: SeedWords): Promise<Pinned> => {
    const p = await pin(s.db, w);
    if (!p) throw new Error(`The words weren't found: "${w.quote}" in ${w.in} ${w.verse}`);
    return p;
  };
  const items = async (
    group: Pick<Persona["loose"], "annotations" | "links">,
    collections: string[],
  ) => {
    for (const a of group.annotations)
      await s.annotations.create(owner, { ...(await pinned(a)), body: a.body, collections });
    for (const l of group.links)
      await s.links.create(owner, {
        ...(await pinned(l)),
        target: { reference: l.target, translation: l.in },
        note: l.note,
        collections,
      });
  };
  for (const c of persona.collections) {
    const { id } = await s.collections.create(owner, c.title, c.description);
    await items(c, [id]);
    log(`  collection: ${c.title} (${c.annotations.length + c.links.length} items)`);
  }
  await items(persona.loose, []);
}

/** The KJV's verses for a year of study: the themes' (by canonical OSIS) and the reading's, in order. */
async function studyVerses(db: Database, plan: StudyPlan) {
  const [kjv] = await db
    .select({ id: translation.id })
    .from(translation)
    .where(eq(translation.catalogId, STUDY_TRANSLATION));
  if (!kjv) throw new Error(`The study's translation (${STUDY_TRANSLATION}) isn't loaded`);
  const verse = (
    osis: string,
    row: { canonical: string[]; chapter: number; content: unknown },
  ) => ({
    osis,
    canonical: row.canonical.join(" "),
    book: osis.slice(0, osis.indexOf(".")),
    chapter: row.chapter,
    text: plainText(row.content as Inline[]),
    name: formatPassage(parseOsisPassage(osis)),
  });
  const columns = {
    canonical: verseText.canonical,
    chapter: verseText.chapter,
    content: verseText.content,
  };
  const wanted = [...new Set(plan.themes.flatMap((t) => THEMES[t]?.verses ?? []))];
  const themes = new Map<string, StudyVerse>();
  for (const row of await db
    .select(columns)
    .from(verseText)
    .where(
      and(
        eq(verseText.translationId, kjv.id),
        sql`${verseText.canonical} && ARRAY[${sql.join(
          wanted.map((w) => sql`${w}`),
          sql`, `,
        )}]::text[]`,
      ),
    ))
    for (const osis of row.canonical) if (wanted.includes(osis)) themes.set(osis, verse(osis, row));
  const reading: StudyVerse[] = [];
  for (const r of plan.reading) {
    const rows = await db
      .select(columns)
      .from(verseText)
      .where(
        and(
          eq(verseText.translationId, kjv.id),
          eq(verseText.book, r.book),
          r.from === undefined ? undefined : gte(verseText.chapter, r.from),
          r.to === undefined ? undefined : lte(verseText.chapter, r.to),
        ),
      )
      .orderBy(asc(verseText.chapter), asc(verseText.verse));
    for (const row of rows) {
      const osis = row.canonical[0];
      // Not a psalm's title (verse 0): the reader counts its words apart.
      if (osis && !osis.endsWith(".0")) reading.push(verse(osis, row));
    }
  }
  return { themes, reading };
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * A year of study (study.ts): the plan's annotations and links, made in the order they were
 * studied and dated through the past year, in the evenings, as the account and its compilations
 * are dated to its start.
 */
async function studyYear(
  s: SeedServices,
  owner: User,
  persona: Persona,
  log: (line: string) => void,
): Promise<void> {
  const plan = STUDY_PLANS[persona.id];
  if (!plan) return;
  const actions = planStudy(plan, await studyVerses(s.db, plan), `${persona.id}:${owner.handle}`);
  const rng = random(`${owner.handle}:times`);
  const start = Date.now() - 366 * DAY;
  const at = (day: number) =>
    new Date(start + day * DAY + (18 + rng() * 4) * 60 * 60 * 1000 + rng() * 60_000);

  await s.db
    .update(user)
    .set({ createdAt: new Date(start) })
    .where(eq(user.id, owner.id));
  await s.db
    .update(compilation)
    .set({ createdAt: new Date(start + DAY), updatedAt: at(360) })
    .where(eq(compilation.ownerId, owner.id));

  const collections = new Map<string, string>();
  const collectionOf = async (title: string | undefined, when: Date) => {
    if (title === undefined) return [];
    let id = collections.get(title);
    if (!id) {
      const description = Object.values(THEMES).find((t) => t.title === title)?.description;
      id = (await s.collections.create(owner, title, description)).id;
      await s.db
        .update(annotationCollection)
        .set({ createdAt: when, updatedAt: when })
        .where(eq(annotationCollection.id, id));
      collections.set(title, id);
    }
    return [id];
  };
  let annotations = 0;
  let links = 0;
  for (const a of actions) {
    const when = at(a.day);
    const pinned = {
      source: a.verse.osis,
      quote: a.verse.text.slice(a.start, a.end),
      anchor: {
        in: STUDY_TRANSLATION,
        compilation: "",
        start: { verse: a.verse.canonical, offset: a.start },
        end: { verse: a.verse.canonical, offset: a.end },
      },
      collections: await collectionOf(a.collection, when),
    };
    if (a.kind === "annotation") {
      const { id } = await s.annotations.create(owner, { ...pinned, body: a.body });
      await s.db
        .update(annotation)
        .set({ createdAt: when, updatedAt: when })
        .where(eq(annotation.id, id));
      await s.db
        .update(annotationCollectionItem)
        .set({ createdAt: when })
        .where(eq(annotationCollectionItem.annotationId, id));
      annotations++;
    } else {
      const { id } = await s.links.create(owner, {
        ...pinned,
        target: { reference: a.target, translation: STUDY_TRANSLATION },
        note: a.note,
      });
      await s.db
        .update(scriptureLink)
        .set({ createdAt: when, updatedAt: when })
        .where(eq(scriptureLink.id, id));
      await s.db
        .update(annotationCollectionItem)
        .set({ createdAt: when })
        .where(eq(annotationCollectionItem.linkId, id));
      links++;
    }
  }
  log(
    `  a year of study: ${annotations} annotations, ${links} links, ${collections.size} more collections`,
  );
}

/** The books a seeded edition prints, where its compilation has them: short ones, quick to build. */
export const SEED_BOOKS = ["Ruth", "Jonah", "Phlm"] as const;

/** The paper a seeded edition is printed on: A5. */
const A5 = { width: 148, height: 210 } as const;

/** Where its picture leaves go: after this many text pages (each follows its verse once built). */
const LEAF_PLACES = [2, 6, 8, 9] as const;

/** A picture the library holds (domain-model §8.1): a document with no owner, ready to print. */
interface LibraryPicture {
  readonly id: string;
  readonly title: string | null;
  readonly caption: string | null;
}

/** Up to `n` of the library's pictures, by title; none where `./dev library` hasn't loaded it. */
async function libraryPictures(db: Database, n: number): Promise<LibraryPicture[]> {
  return db
    .select({ id: document.id, title: document.title, caption: document.caption })
    .from(document)
    .innerJoin(storedFile, eq(storedFile.id, document.fileId))
    .where(
      and(
        isNull(document.ownerId),
        eq(storedFile.status, "ready"),
        inArray(storedFile.type, ["png", "jpeg"]),
      ),
    )
    .orderBy(asc(document.title), asc(document.id))
    .limit(n);
}

/** A base template's design (packages/book `PAGE_TEMPLATES`), its layers changed by `fill`. */
function fromTemplate(
  id: string,
  fill: (layer: Design["layers"][number]) => Design["layers"][number],
): PageDesign {
  const template = PAGE_TEMPLATES.find((t) => t.id === id);
  if (!template) throw new Error(`No page template ${id}`);
  const design = checkDesign(
    { ...template.design, layers: template.design.layers.map(fill) },
    PAGE_LIMITS,
  );
  if (!design) throw new Error(`The seeded design from ${id} isn't valid`);
  return design;
}

/**
 * The designs of a seeded edition's picture pages: a library picture with its title as the
 * heading and its caption, a page each; or, with no library, a heading and a line of text.
 */
export function seedDesigns(
  pictures: readonly LibraryPicture[],
  count: number,
  books: readonly string[],
): PageDesign[] {
  return Array.from({ length: count }, (_, i) => {
    const picture = pictures[i];
    if (picture)
      return fromTemplate("picture-caption", (l) =>
        l.type === "image"
          ? { ...l, asset: picture.id }
          : l.type === "text" && l.id === "heading"
            ? { ...l, text: picture.title ?? "A picture" }
            : l.type === "text"
              ? { ...l, text: (picture.caption ?? "").slice(0, 200) }
              : l,
      );
    const book = books[i % Math.max(books.length, 1)] ?? "";
    return fromTemplate("title", (l) =>
      l.type === "text" && l.id === "heading"
        ? { ...l, text: book ? `The book of ${book}` : "Pictures" }
        : l.type === "text"
          ? { ...l, text: `Picture page ${i + 1}` }
          : l,
    );
  });
}

/**
 * An edition of the persona's first compilation (book-designer.md §8), printing only a few short
 * books (the Content tool's choices) on A5, with picture leaves designed and placed through it
 * (anchored to their verses once it's built), and its full build asked for.
 */
async function printing(
  s: SeedServices,
  owner: User,
  persona: Persona,
  log: (line: string) => void,
): Promise<void> {
  const first = persona.compilations[0];
  if (!first) return;
  const [c] = await s.db
    .select({ slug: compilation.slug })
    .from(compilation)
    .where(and(eq(compilation.ownerId, owner.id), eq(compilation.title, first.title)));
  if (!c) return;
  const { release } = await s.releases.createEdition(owner, {
    compilation: c.slug,
    title: `${first.title}: pictures`,
    page: A5,
  });
  const held = release.books.map((b) => b.osis);
  const wanted = SEED_BOOKS.filter((b) => held.includes(b));
  const books = wanted.length > 0 ? wanted : held.slice(0, 1);
  const settings = layoutSettings({
    ...DEFAULT_LAYOUT,
    format: { ...DEFAULT_LAYOUT.format, ...A5 },
    content: { books: held.filter((b) => !books.includes(b)) },
  });
  const pictures = await libraryPictures(s.db, LEAF_PLACES.length);
  const designs = seedDesigns(pictures, LEAF_PLACES.length, books);
  const inserts: LeafInsert[] = LEAF_PLACES.map((after, i) => ({
    id: `seed-${i + 1}`,
    after,
    leaves: 1,
    paper: { kind: "silk", gsm: 150 },
    // Its verse is the one ending the page before it, once the text is set (`reanchor`).
    anchor: null,
    designs: { "0": designs[i] as PageDesign },
  }));
  const arrangement: Arrangement = { fixed: {}, inserts };
  await s.db
    .update(editionRelease)
    .set({
      settings,
      arrangement,
      designWidth: A5.width,
      // Made with it once it's built.
      arrangementRevision: 1,
    })
    .where(eq(editionRelease.id, release.id));
  await s.builds.build(owner, release.id);
  log(
    `  edition: ${books.join(", ")} on A5, ${inserts.length} picture leaves${pictures.length ? " with library pictures" : ""}, build asked for`,
  );
}
