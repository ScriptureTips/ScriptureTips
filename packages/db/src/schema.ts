/**
 * Scripture text (domain-model §2): translations, their books, verse text and translator's
 * notes, as the import loads them. Then accounts (domain-model §5). Keys are UUIDv7 (§1.1), made by PostgreSQL 18's
 * `uuidv7()`. Generate a migration after every change (`pnpm generate`).
 */

import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** An inclusive integer range `[start, end]` of passage ordinals (domain-model §2.2). */
export const int4range = customType<{
  data: { start: number; end: number };
  driverData: string;
}>({
  dataType: () => "int4range",
  toDriver: ({ start, end }) => `[${start},${end}]`,
  // PostgreSQL returns a discrete range in canonical form, with an exclusive upper bound.
  fromDriver: (value) => {
    const [, start = "", end = ""] = /^\[(-?\d+),(-?\d+)\)$/.exec(value) ?? [];
    return { start: Number(start), end: Number(end) - 1 };
  },
});

/** PostgreSQL full-text search's document type, kept up to date by the database itself. */
export const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

const id = () => uuid("id").primaryKey().default(sql`uuidv7()`);

export const translation = pgTable("translation", {
  id: id(),
  /** The import catalog's ID (`eng-kjv`, `leb`): stable across imports. */
  catalogId: text("catalog_id").notNull().unique(),
  abbreviation: text("abbreviation").notNull(),
  name: text("name").notNull(),
  /** BCP 47 language tag. */
  language: text("language").notNull(),
  direction: text("direction", { enum: ["ltr", "rtl"] }).notNull(),
  /** Versification scheme ID (`kjv`, `hebrew`, …), from @scripturetips/versification. */
  scheme: text("scheme").notNull(),
  /** The license module's key (domain-model §7); what it allows is never stored here. */
  licenseKey: text("license_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Each load of a translation: where it came from and what the import reported. */
export const translationImport = pgTable("translation_import", {
  id: id(),
  translationId: uuid("translation_id")
    .notNull()
    .references(() => translation.id, { onDelete: "cascade" }),
  /** The source file or folder, under source-texts. */
  source: text("source").notNull(),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  /** Normalizations, peripheral files, skipped verse numbers: the import report's section. */
  report: jsonb("report").notNull(),
  verseCount: integer("verse_count").notNull(),
  noteCount: integer("note_count").notNull(),
});

export const translationBook = pgTable(
  "translation_book",
  {
    translationId: uuid("translation_id")
      .notNull()
      .references(() => translation.id, { onDelete: "cascade" }),
    /** OSIS book ID. */
    book: text("book").notNull(),
    usfm: text("usfm").notNull(),
    /** Order in the translation. */
    position: integer("position").notNull(),
    /** The translation's own names: header, long, short, abbreviation. */
    names: jsonb("names").notNull(),
  },
  (t) => [primaryKey({ columns: [t.translationId, t.book] })],
);

/**
 * One verse as the translation numbers it, with its markup (`content`, `headings`: the
 * import's inline nodes). Translator's notes are in `translator_note`; the content keeps a
 * `{ type: "note", position }` mark where each note's mark is printed.
 */
export const verseText = pgTable(
  "verse_text",
  {
    id: id(),
    translationId: uuid("translation_id")
      .notNull()
      .references(() => translation.id, { onDelete: "cascade" }),
    book: text("book").notNull(),
    chapter: integer("chapter").notNull(),
    /** 0 for a Psalm heading or the prologue to Sirach (domain-model §2.1). */
    verse: integer("verse").notNull(),
    /** The last verse of a bridged verse ("3-4"). */
    toVerse: integer("to_verse"),
    /** The number as printed, where it differs. */
    published: text("published"),
    /** Canonical verses (OSIS) this verse holds; empty where the canonical scheme lacks it. */
    canonical: text("canonical").array().notNull(),
    /** From the versification mapping: `same`, `renumbered`, `merged`, … */
    mapping: text("mapping").notNull(),
    /** The canonical verses as ordinals, for overlap queries; null where there are none. */
    canonicalRange: int4range("canonical_range"),
    headings: jsonb("headings").notNull(),
    content: jsonb("content").notNull(),
    /**
     * The verse's words as plain text (no notes or headings), for search: written by the import,
     * and by `tools/scripture-import`'s `index` for text loaded before it existed.
     */
    plain: text("plain"),
    /**
     * `plain` for full-text search: English stemming ("forgiving" finds "forgiven") with every
     * word kept, none left out as a stop word, so a quoted phrase matches word for word. The
     * `scripture` configuration is made in migration 0021; the words a plain query leaves out are
     * ScriptureTips's own (`apps/api/src/search/stop-words.ts`).
     */
    search: tsvector("search").generatedAlwaysAs(
      sql`to_tsvector('scripture', coalesce(plain, ''))`,
    ),
  },
  (t) => [
    unique().on(t.translationId, t.book, t.chapter, t.verse),
    index().using("gist", t.canonicalRange),
    index("verse_text_search_idx").using("gin", t.search),
    check("verse_bridge", sql`${t.toVerse} IS NULL OR ${t.toVerse} > ${t.verse}`),
  ],
);

/**
 * A translator's note (domain-model §2.6): anchored at its mark in the verse (`position`,
 * counted through the verse's headings, then its content), and to a span of words when
 * `span` names one (the content's `{ type: "span", span }` nodes).
 */
export const translatorNote = pgTable(
  "translator_note",
  {
    id: id(),
    verseTextId: uuid("verse_text_id")
      .notNull()
      .references(() => verseText.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: text("kind", { enum: ["footnote", "endnote", "cross_reference"] }).notNull(),
    /** The USFM marker (`f`, `fe`, `x` …) and caller, as the source has them. */
    marker: text("marker").notNull(),
    caller: text("caller").notNull(),
    /** The publisher's category, e.g. `screen`: shown on screen, left out of print. */
    category: text("category"),
    span: text("span"),
    body: jsonb("body").notNull(),
  },
  (t) => [unique().on(t.verseTextId, t.position)],
);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/**
 * Accounts (domain-model §5), in the shape Better Auth expects (apps/api/src/auth). Sign-in is a
 * one-time code sent by email, with no passwords (vision §11, Decided), so `email_verified` is
 * true for everyone who has signed in.
 */
export const user = pgTable("user", {
  id: id(),
  /** Display name, in any script. Empty until the user chooses one. */
  name: text("name").notNull().default(""),
  /** Private: never shown to other users. Stored lowercase. */
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  /** `@handle` (domain-model §1.6): lowercase ASCII letters, digits and hyphens. Chosen after the first sign-in. */
  handle: text("handle").unique(),
  /** BCP 47 tag for the interface language. */
  locale: text("locale").notNull().default("en-NZ"),
  /** Canon profile (`@scripturetips/canon`): no default, chosen after the first sign-in. */
  canon: text("canon"),
  /** 0–4 (vision §4): what the account may do beyond private study. */
  trustLevel: integer("trust_level").notNull().default(0),
  /** The country (`@scripturetips/countries`: ISO 3166-1 alpha-2, and `XK`); null until chosen. */
  country: text("country"),
  /** `female` · `male` · `both`; null until chosen, and not cleared once chosen. */
  gender: text("gender"),
  /** `child` · `teen` · `adult` · `senior`, as the person judges; null until chosen. Not a legal declaration. */
  ageBracket: text("age_bracket"),
  /**
   * Translation catalog IDs (public ones that can be a base) the person favors, in their order.
   * A new account starts with LEB, NET, GNV, KJV and YLT; an ID that isn't loaded is ignored by menus.
   */
  favoriteTranslations: text("favorite_translations")
    .array()
    .notNull()
    .default(sql`'{leb,engnet,enggnv,eng-kjv,engylt}'`),
  /** The order they gave the rest; any not listed (new ones) follow, by name. */
  otherTranslations: text("other_translations").array().notNull().default(sql`'{}'`),
  /** Menus list only the favorites (when there are any). */
  favoritesOnly: boolean("favorites_only").notNull().default(false),
  /** The unit measurements are shown in: `mm` (millimeters) or `in` (inches). */
  unit: text("unit").notNull().default("mm"),
  ...timestamps,
});

/**
 * A person's claim that their country isn't on the list (`@scripturetips/countries`), as they
 * wrote it. **Never shown to anyone until it has been reviewed.** The review, and appeals against
 * its outcome, aren't built yet (vision §11, "Countries not on the list"): until then every claim
 * stays `pending`. One claim per account; a new one replaces the old.
 */
export const countryClaim = pgTable(
  "country_claim",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** What they wrote. */
    name: text("name").notNull(),
    /** `pending` · `accepted` · `declined` (the last two come with the review). */
    status: text("status").notNull().default("pending"),
    ...timestamps,
  },
  (t) => [uniqueIndex("country_claim_user_idx").on(t.userId)],
);

export const session = pgTable(
  "session",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    ...timestamps,
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

/**
 * Better Auth's "account": a way of signing in linked to a user. Named `auth_account` so it
 * isn't mistaken for the user's account.
 */
export const authAccount = pgTable(
  "auth_account",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    /** Unused: there are no passwords. Better Auth's schema has the column. */
    password: text("password"),
    ...timestamps,
  },
  (t) => [index("auth_account_user_idx").on(t.userId)],
);

/** Short-lived values, such as sign-in codes (stored hashed). */
export const verification = pgTable(
  "verification",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/** What became of a request for a sign-in code. */
export const CODE_REQUEST_OUTCOMES = [
  "sent",
  "bot-check-failed",
  "rate-limited",
  "blocked",
  "mail-error",
  "invalid",
] as const;

/**
 * Every request for a sign-in code, rejected ones too, kept for a limited time (`CODE_LOG_RETENTION_DAYS`)
 * to trace abuse and reconcile spam complaints. The address is never stored, only its keyed hash
 * (`emailHash`, see `email_block`); the IP address is the client's.
 */
export const codeRequest = pgTable(
  "code_request",
  {
    id: id(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    ip: text("ip"),
    emailHash: text("email_hash"),
    outcome: text("outcome", { enum: CODE_REQUEST_OUTCOMES }).notNull(),
  },
  (t) => [
    index("code_request_created_idx").on(t.createdAt),
    index("code_request_ip_idx").on(t.ip),
    index("code_request_email_idx").on(t.emailHash),
  ],
);

/**
 * Addresses that must never be emailed again, as a keyed hash (HMAC-SHA256 with `EMAIL_HASH_SECRET`,
 * base64url, over the normalized address): the person said they didn't ask for our email. A plain
 * hash could be reversed with a dictionary of addresses, so the key keeps it from being personal data
 * anyone else can read.
 */
export const emailBlock = pgTable("email_block", {
  hash: text("hash").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Addresses that have redeemed a sign-in code, so an account exists for them: the "didn't ask for
 * this" link in any sign-in email to such an address stops working, and the person closes their
 * account instead. Keyed hashes, as in `email_block`.
 */
export const emailRedeemed = pgTable("email_redeemed", {
  hash: text("hash").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Accounts made by the test data seeder (apps/api/src/seed), so its teardown deletes only those,
 * never a real account at an address it's given. Deleted with the user.
 */
export const seededAccount = pgTable("seeded_account", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** The scenario's persona the account was seeded as. */
  persona: text("persona").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A compilation (domain-model §2.3): the user's own translation, built on a base. Always
 * private to its owner while it's a draft. `slug` is the abbreviation in lowercase, unique per
 * owner, used in its reader path (`/read/@handle/{slug}`).
 */
export const compilation = pgTable(
  "compilation",
  {
    id: id(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    abbreviation: text("abbreviation").notNull(),
    /** The base translation, which supplies every verse not overridden. (A base publication comes with publishing.) */
    baseTranslationId: uuid("base_translation_id")
      .notNull()
      .references(() => translation.id),
    /** Versification scheme ID: the base's. */
    scheme: text("scheme").notNull(),
    /** The translations the editor compares it with, by catalog ID, in column order (at most 10). */
    compareWith: jsonb("compare_with").$type<string[]>().notNull().default([]),
    ...timestamps,
  },
  (t) => [unique().on(t.ownerId, t.slug)],
);

/**
 * Which translation a verse was last shown in, in a user's compare view of a compilation
 * (domain-model §2.3, `CompareShown`): swiped to on a phone, and shown again next time, on any
 * device. `verse` is the row's first verse (OSIS, the compilation's numbering). A verse shown
 * in the compilation's own wording has no row.
 */
export const compareShown = pgTable(
  "compare_shown",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    compilationId: uuid("compilation_id")
      .notNull()
      .references(() => compilation.id, { onDelete: "cascade" }),
    verse: text("verse").notNull(),
    translationId: uuid("translation_id")
      .notNull()
      .references(() => translation.id, { onDelete: "cascade" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.compilationId, t.verse] })],
);

/**
 * A layered override (domain-model §2.3, `CompilationRule`): verses within `scope` come from
 * `source`. Scopes are canonical ordinal ranges; `entered` keeps the scope as the user gave it
 * (OSIS in the compilation's numbering, or the section ID). The most specific kind wins:
 * range, then chapter, then book, then section. Rules of the same kind never overlap.
 */
export const compilationRule = pgTable(
  "compilation_rule",
  {
    id: id(),
    compilationId: uuid("compilation_id")
      .notNull()
      .references(() => compilation.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["section", "book", "chapter", "range"] }).notNull(),
    scope: int4range("scope").notNull(),
    entered: text("entered").notNull(),
    sourceTranslationId: uuid("source_translation_id")
      .notNull()
      .references(() => translation.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("compilation_rule_compilation_idx").on(t.compilationId)],
);

/**
 * A single-verse choice (domain-model §2.3, `CompilationVerse`): the verse `entered` (OSIS, the
 * compilation's numbering, its first verse if bridged) taken from `source`, or edited from it.
 * `scope` is the verse's canonical range. An `edited` verse keeps a snapshot of the source verse
 * as it was (headings, content and notes, with its hash and import), and its own `content`.
 * An `own` or `pasted` verse is the user's rendering: `content` only, with no source; its
 * evidence is in `authorship_journal` and the tables after it. `ai_assisted` comes later.
 */
export const compilationVerse = pgTable(
  "compilation_verse",
  {
    id: id(),
    compilationId: uuid("compilation_id")
      .notNull()
      .references(() => compilation.id, { onDelete: "cascade" }),
    entered: text("entered").notNull(),
    scope: int4range("scope").notNull(),
    origin: text("origin", {
      enum: ["source", "edited", "pasted", "ai_assisted", "own"],
    }).notNull(),
    editKind: text("edit_kind", { enum: ["correction", "adaptation"] }),
    sourceTranslationId: uuid("source_translation_id").references(() => translation.id),
    /** `{ headings, content, notes }` of the source verse when the edit was made. */
    sourceSnapshot: jsonb("source_snapshot"),
    /** SHA-256 of the snapshot (stable JSON): a changed source verse no longer matches it. */
    sourceHash: text("source_hash"),
    sourceImportId: uuid("source_import_id").references(() => translationImport.id, {
      onDelete: "set null",
    }),
    /** The verse's own wording (inline markup), for every origin but `source`. */
    content: jsonb("content"),
    changeNote: text("change_note"),
    wordCount: integer("word_count"),
    ...timestamps,
  },
  (t) => [
    unique().on(t.compilationId, t.entered),
    check(
      "compilation_verse_edited",
      sql`${t.origin} <> 'edited' OR (${t.editKind} IS NOT NULL AND ${t.sourceTranslationId} IS NOT NULL AND ${t.sourceSnapshot} IS NOT NULL AND ${t.content} IS NOT NULL)`,
    ),
    check(
      "compilation_verse_source",
      sql`${t.origin} <> 'source' OR ${t.sourceTranslationId} IS NOT NULL`,
    ),
    check(
      "compilation_verse_own",
      sql`${t.origin} NOT IN ('own', 'pasted') OR (${t.content} IS NOT NULL AND ${t.sourceTranslationId} IS NULL)`,
    ),
  ],
);

/**
 * Every save of a single-verse choice, and every reset (`origin` null), kept when the choice is
 * removed (domain-model §1.3). Deleted with the compilation.
 */
export const compilationVerseRevision = pgTable(
  "compilation_verse_revision",
  {
    id: id(),
    compilationId: uuid("compilation_id")
      .notNull()
      .references(() => compilation.id, { onDelete: "cascade" }),
    entered: text("entered").notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    origin: text("origin", { enum: ["source", "edited", "pasted", "ai_assisted", "own"] }),
    editKind: text("edit_kind", { enum: ["correction", "adaptation"] }),
    sourceTranslationId: uuid("source_translation_id").references(() => translation.id),
    content: jsonb("content"),
    changeNote: text("change_note"),
    /** The verse's `compilation_note` rows after this save, as `{ position, origin, … }`. */
    notes: jsonb("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("compilation_verse_revision_idx").on(t.compilationId, t.entered)],
);

/**
 * A translator's note as the compilation has it (domain-model §2.3, `CompilationNote`), where it
 * differs from the source verse's: `modified` (the source note at `position`, reworded, with a
 * snapshot of it in `source_note`), `original` with `removed` (the source note left out), or
 * `own` (the user's, marked after the verse's word `after`). Unchanged source notes have no row.
 * `position` is the note's key within its verse, as in `translator_note`.
 */
export const compilationNote = pgTable(
  "compilation_note",
  {
    id: id(),
    compilationVerseId: uuid("compilation_verse_id")
      .notNull()
      .references(() => compilationVerse.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    origin: text("origin", { enum: ["original", "modified", "own"] }).notNull(),
    removed: boolean("removed").notNull().default(false),
    /** The source note as it was when first changed (`original` and `modified`). */
    sourceNote: jsonb("source_note"),
    /** Inline markup, like `translator_note.body`; null for a removed note. */
    body: jsonb("body"),
    /** For an `own` note: the number of the verse's words before its mark. */
    after: integer("after"),
    ...timestamps,
  },
  (t) => [
    unique().on(t.compilationVerseId, t.position),
    check(
      "compilation_note_origin",
      sql`CASE ${t.origin}
        WHEN 'original' THEN ${t.removed} AND ${t.sourceNote} IS NOT NULL AND ${t.body} IS NULL
        WHEN 'modified' THEN NOT ${t.removed} AND ${t.sourceNote} IS NOT NULL AND ${t.body} IS NOT NULL
        ELSE NOT ${t.removed} AND ${t.sourceNote} IS NULL AND ${t.body} IS NOT NULL AND ${t.after} IS NOT NULL AND ${t.after} >= 0
      END`,
    ),
  ],
);

/**
 * One session of writing an own rendering (domain-model §2.3.1, `AuthorshipJournal`), private to
 * its author. `start_text` is what the session began from (empty, or the rendering it revises);
 * `text` is the wording its events have made so far, and `head_hash` the hash of its last event
 * (or of the journal itself, before any). Deleted with the rendering.
 */
export const authorshipJournal = pgTable(
  "authorship_journal",
  {
    id: id(),
    compilationId: uuid("compilation_id")
      .notNull()
      .references(() => compilation.id, { onDelete: "cascade" }),
    entered: text("entered").notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    startText: text("start_text").notNull(),
    text: text("text").notNull(),
    headHash: text("head_hash").notNull(),
    events: integer("events").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("authorship_journal_verse_idx").on(t.compilationId, t.entered)],
);

/**
 * A burst of writing in the editor (domain-model §2.3.1, `CompositionEvent`): at `position`,
 * `removed` was replaced by `inserted`. A paste records where its text came from: `internal`
 * (a translation shown in ScriptureTips, `paste_translation_id`) or `external`. Each `hash`
 * covers the event and `prev_hash`, so the chain shows any later change.
 */
export const compositionEvent = pgTable(
  "composition_event",
  {
    id: id(),
    journalId: uuid("journal_id")
      .notNull()
      .references(() => authorshipJournal.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull(),
    /** Milliseconds since the session started, by the editor's clock. */
    elapsed: integer("elapsed"),
    kind: text("kind", {
      enum: ["insert", "delete", "replace", "paste", "undo", "redo"],
    }).notNull(),
    position: integer("position").notNull(),
    removed: text("removed").notNull(),
    inserted: text("inserted").notNull(),
    pasteOrigin: text("paste_origin", { enum: ["internal", "external"] }),
    pasteTranslationId: uuid("paste_translation_id").references(() => translation.id, {
      onDelete: "set null",
    }),
    prevHash: text("prev_hash").notNull(),
    hash: text("hash").notNull(),
  },
  (t) => [unique().on(t.journalId, t.seq)],
);

/**
 * What the author had in view while writing (domain-model §2.3.1, `StudyTrail`). So far the
 * translations the editor showed; original-language tools come with §2.4.
 */
export const studyTrail = pgTable(
  "study_trail",
  {
    id: id(),
    journalId: uuid("journal_id")
      .notNull()
      .references(() => authorshipJournal.id, { onDelete: "cascade" }),
    at: timestamp("at", { withTimezone: true }).notNull(),
    resource: text("resource", { enum: ["translation_viewed"] }).notNull(),
    translationId: uuid("translation_id").references(() => translation.id, {
      onDelete: "set null",
    }),
  },
  (t) => [index("study_trail_journal_idx").on(t.journalId)],
);

/**
 * How closely a rendering's words follow one translation's (domain-model §2.3.1,
 * `SimilarityReport`), computed when it's saved: `score` in percent, `matched` the runs of words
 * they share. `text_hash` is the rendering's.
 */
export const similarityReport = pgTable(
  "similarity_report",
  {
    id: id(),
    compilationId: uuid("compilation_id")
      .notNull()
      .references(() => compilation.id, { onDelete: "cascade" }),
    entered: text("entered").notNull(),
    translationId: uuid("translation_id")
      .notNull()
      .references(() => translation.id, { onDelete: "cascade" }),
    textHash: text("text_hash").notNull(),
    score: integer("score").notNull(),
    matched: jsonb("matched").$type<string[]>().notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.compilationId, t.entered, t.translationId)],
);

/**
 * The author's good-faith declaration that a rendering is their own composition
 * (domain-model §2.3.1, `AuthorshipDeclaration`), of the statement version they were shown, over
 * the text with hash `text_hash` and the journal chain as it stood (`chain_head`).
 */
export const authorshipDeclaration = pgTable(
  "authorship_declaration",
  {
    id: id(),
    compilationId: uuid("compilation_id")
      .notNull()
      .references(() => compilation.id, { onDelete: "cascade" }),
    entered: text("entered").notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    statementVersion: integer("statement_version").notNull(),
    textHash: text("text_hash").notNull(),
    journalId: uuid("journal_id").references(() => authorshipJournal.id, {
      onDelete: "set null",
    }),
    chainHead: text("chain_head"),
    declaredAt: timestamp("declared_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("authorship_declaration_verse_idx").on(t.compilationId, t.entered)],
);

/**
 * A published compilation (domain-model §2.3, `Publication`): its stable identity. Created on
 * the first publish and kept if the compilation is deleted. `public_id` is for URLs and the
 * canonical URI (§1.1); `slug` is unique per owner and never reused for other content (§1.6).
 * `unlisted` is read only at a pinned version's link; `public` also at its latest path.
 */
export const publication = pgTable(
  "publication",
  {
    id: id(),
    publicId: text("public_id").notNull().unique(),
    compilationId: uuid("compilation_id").references(() => compilation.id, {
      onDelete: "set null",
    }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    abbreviation: text("abbreviation").notNull(),
    visibility: text("visibility", { enum: ["unlisted", "public"] }).notNull(),
    status: text("status", { enum: ["active", "withdrawn"] })
      .notNull()
      .default("active"),
    /** The base translation and its scheme: the publication's numbering. */
    baseTranslationId: uuid("base_translation_id")
      .notNull()
      .references(() => translation.id),
    scheme: text("scheme").notNull(),
    ...timestamps,
  },
  (t) => [unique().on(t.ownerId, t.slug)],
);

/**
 * One published version of a publication (domain-model §2.3, `PublicationVersion`), never
 * changed after publishing. Its verses are in `publication_chapter`; `meta` holds the rest of
 * the snapshot (title, credits, sources, license composition). `content_hash` covers the meta
 * and every chapter's hash, and the previous version's hash, so the versions form a chain.
 */
export const publicationVersion = pgTable(
  "publication_version",
  {
    id: id(),
    publicId: text("public_id").notNull().unique(),
    publicationId: uuid("publication_id")
      .notNull()
      .references(() => publication.id),
    number: integer("number").notNull(),
    status: text("status", { enum: ["in_review", "published", "removed"] }).notNull(),
    meta: jsonb("meta").notNull(),
    changeNote: text("change_note"),
    /** What changed since the previous version: `{ verses, changed: [OSIS …] }`. */
    changeSummary: jsonb("change_summary"),
    verseCount: integer("verse_count").notNull(),
    contentHash: text("content_hash").notNull(),
    previousHash: text("previous_hash"),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.publicationId, t.number)],
);

/** One chapter of a publication version: its verses as readers get them, and their hash. */
export const publicationChapter = pgTable(
  "publication_chapter",
  {
    versionId: uuid("version_id")
      .notNull()
      .references(() => publicationVersion.id),
    book: text("book").notNull(),
    chapter: integer("chapter").notNull(),
    /** The book's place in the publication, for listing books in order. */
    position: integer("position").notNull(),
    verses: jsonb("verses").notNull(),
    hash: text("hash").notNull(),
  },
  (t) => [primaryKey({ columns: [t.versionId, t.book, t.chapter] })],
);

/**
 * A request to publish a compilation (domain-model §1.4, `PublishRequest`): the scope, the
 * consent statement the user accepted, and how it went. `checking` while the automated checks
 * run; `returned` with `problems` when they find any; `published` with the version made, and
 * `review` saying what reviewed it (only the automated license check, until moderation exists).
 * `in_review` is for content review, which comes later. Kept as the record of each publish.
 */
export const publishRequest = pgTable(
  "publish_request",
  {
    id: id(),
    compilationId: uuid("compilation_id").references(() => compilation.id, {
      onDelete: "set null",
    }),
    publicationId: uuid("publication_id").references(() => publication.id),
    versionId: uuid("version_id").references(() => publicationVersion.id),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => user.id),
    visibility: text("visibility", { enum: ["unlisted", "public"] }).notNull(),
    /** The version of the consent statement the user accepted, and when. */
    consentStatement: integer("consent_statement").notNull(),
    consentedAt: timestamp("consented_at", { withTimezone: true }).notNull().defaultNow(),
    status: text("status", {
      enum: ["checking", "in_review", "published", "returned"],
    }).notNull(),
    problems: jsonb("problems").notNull().default([]),
    warnings: jsonb("warnings").notNull().default([]),
    review: jsonb("review"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("publish_request_compilation_idx").on(t.compilationId, t.createdAt)],
);

/**
 * An edition (domain-model §8, book-designer.md §8): a printed book's name, made from one
 * compilation (never replaced by another), which its releases copied when they were made. It has
 * no life of its own: it's made with its first release, and deleted with its last (or its owner).
 * Its releases keep their copy when the compilation is deleted (`compilation_id` null then).
 * Private.
 */
export const edition = pgTable(
  "edition",
  {
    id: id(),
    /** The compilation it was made from; null once that's deleted. */
    compilationId: uuid("compilation_id").references(() => compilation.id, {
      onDelete: "set null",
    }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Its name, as the user gave it; not unique. */
    title: text("title").notNull(),
    /** The highest release version given: versions aren't used again. */
    publishedCount: integer("published_count").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("edition_owner_idx").on(t.ownerId, t.createdAt)],
);

/**
 * A release of an edition (domain-model §8, book-designer.md §8): a copy of the edition's content
 * as it was when the release was made, which nothing changes (its text is in
 * `edition_release_chapter`). A draft has checkpoints, the print settings tried on it; publishing
 * locks it, gives it the edition's next release version, the name from the publishing
 * declaration, and the checkpoint it was published from. Deleted with its edition.
 */
export const editionRelease = pgTable(
  "edition_release",
  {
    id: id(),
    editionId: uuid("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    /**
     * The edition's title, credits, translations and collections as they were when the release
     * was made (apps/api `ReleaseContent`). Never changed.
     */
    content: jsonb("content").notNull(),
    /** Its release version, unique within the edition; null while it's a draft. */
    version: integer("version"),
    /**
     * The user's name for it, to tell their releases apart, unlike any other of the edition's
     * whatever its capitals; null for releases made before they were named.
     */
    label: text("label"),
    /** The paper size chosen when it was made, `{width, height}` in mm; null before it was asked. */
    page: jsonb("page"),
    /** The publication name, given in the publishing declaration; null for a draft. Not unique. */
    name: text("name"),
    /** The version of the declaration's wording accepted when it was published, and when. */
    declaration: integer("declaration"),
    declaredAt: timestamp("declared_at", { withTimezone: true }),
    /** When it was published, which locks it; null for a draft. Makes nothing public. */
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** The checkpoint whose PDFs it was published with. */
    checkpointId: uuid("checkpoint_id").references((): AnyPgColumn => releaseCheckpoint.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (t) => [
    index("edition_release_edition_idx").on(t.editionId, t.createdAt),
    uniqueIndex("edition_release_version_uq").on(t.editionId, t.version),
    uniqueIndex("edition_release_label_uq").on(t.editionId, sql`lower(${t.label})`),
  ],
);

/**
 * A chapter of a release's text, as the edition had it when the release was made: its verses with
 * the translator's notes the edition printed. Written once; deleted with its release.
 */
export const editionReleaseChapter = pgTable(
  "edition_release_chapter",
  {
    releaseId: uuid("release_id")
      .notNull()
      .references(() => editionRelease.id, { onDelete: "cascade" }),
    /** The chapter's place in the book printed. */
    position: integer("position").notNull(),
    book: text("book").notNull(),
    chapter: integer("chapter").notNull(),
    verses: jsonb("verses").notNull(),
  },
  (t) => [primaryKey({ columns: [t.releaseId, t.position] })],
);

/**
 * A checkpoint of a draft release (domain-model §8, book-designer.md §8): print settings as they
 * were when a preview was first made with them (packages/book `LayoutSettings`; `key` tells two
 * apart), with the state of its full PDF build. Its previews are in `checkpoint_preview`, its files
 * in the file store under `pdf-builds/{id}/` (packages/book). At most 50 per release, the oldest
 * dropped. Deleted with its release.
 */
export const releaseCheckpoint = pgTable(
  "release_checkpoint",
  {
    id: id(),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => editionRelease.id, { onDelete: "cascade" }),
    settings: jsonb("settings").notNull(),
    /** The settings as canonical JSON: unique within the release. */
    key: text("key").notNull(),
    /** The full PDF build: `none` until it's asked for. */
    status: text("status", { enum: ["none", "queued", "building", "done", "failed"] })
      .notNull()
      .default("none"),
    pages: integer("pages"),
    /** The cover's spine width, in mm. */
    spine: real("spine"),
    /** The renderer and its version, as the worker reports it ("typst 0.15.1"). */
    renderer: text("renderer"),
    /** The inner margin it was set with, in mm: the settings', widened for the page count. */
    innerMargin: real("inner_margin"),
    error: text("error"),
    buildRequestedAt: timestamp("build_requested_at", { withTimezone: true }),
    builtAt: timestamp("built_at", { withTimezone: true }),
    /** When its print or reading PDF was first downloaded: publishing needs it. */
    downloadedAt: timestamp("downloaded_at", { withTimezone: true }),
    /**
     * The user's arrangement of the built print (packages/book `Arrangement`, book-designer.md
     * §6.6): null until one is saved. `arrangementRevision` counts the saves (0: none);
     * `arrangedRevision` is the one its PDFs were made with (a full build makes them with none,
     * 0). They're ready to download only when the two agree.
     */
    arrangement: jsonb("arrangement"),
    arrangementRevision: integer("arrangement_revision").notNull().default(0),
    arrangedRevision: integer("arranged_revision").notNull().default(0),
    /**
     * How it's printed (packages/book `PrintSettings`): its binding, paper thickness and booklets
     * when they're not the settings' own (null). Apart from `settings`, so changing them makes no
     * new checkpoint.
     */
    print: jsonb("print"),
    /** The binding its text was set with: a build is queued with the print settings' binding. */
    textBinding: text("text_binding"),
    /** Making its PDFs again with the arrangement: `none` until it's asked for. */
    arrangeStatus: text("arrange_status", {
      enum: ["none", "queued", "building", "done", "failed"],
    })
      .notNull()
      .default("none"),
    arrangeError: text("arrange_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("release_checkpoint_key_uq").on(t.releaseId, t.key),
    index("release_checkpoint_release_idx").on(t.releaseId, t.createdAt),
  ],
);

/**
 * A preview of one book with a checkpoint's settings (book-designer.md §8): the whole book or, in
 * quick mode, its first two pages, with its first page on the left or the right. Its page images
 * are in the file store (packages/book `previewPrefix`). Deleted with its checkpoint, and when the
 * release is published.
 */
export const checkpointPreview = pgTable(
  "checkpoint_preview",
  {
    checkpointId: uuid("checkpoint_id")
      .notNull()
      .references(() => releaseCheckpoint.id, { onDelete: "cascade" }),
    /** The book's OSIS ID. */
    book: text("book").notNull(),
    boost: boolean("boost").notNull(),
    first: text("first", { enum: ["left", "right"] }).notNull(),
    status: text("status", { enum: ["queued", "building", "done", "failed"] }).notNull(),
    /** The book's page count; null in quick mode, which can't count it. */
    pages: integer("pages"),
    /** The page images made. */
    images: integer("images"),
    error: text("error"),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.checkpointId, t.book, t.boost, t.first] }),
    index("checkpoint_preview_user_idx").on(t.requestedBy, t.status),
  ],
);

/**
 * Each full PDF build a user asked for in the last 24 hours, for the daily limit (vision §7.1):
 * apart from the checkpoints, so that deleting one changes nothing about the count. Older rows are
 * removed. Previews don't count.
 */
export const pdfBuildRun = pgTable(
  "pdf_build_run",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("pdf_build_run_user_idx").on(t.userId, t.requestedAt)],
);

/**
 * A machine allowed to take PDF jobs over HTTPS (book-designer.md §9, apps/api/src/workers): its
 * token is a JWT naming it (`sub`) and this row's `token_id` (`jti`), valid while the row isn't
 * revoked. Registered with the API's `workers/cli.js`.
 */
export const pdfWorker = pgTable(
  "pdf_worker",
  {
    id: id(),
    /** Unique among the workers not revoked. */
    name: text("name").notNull(),
    tokenId: uuid("token_id").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** When it last asked for work, and the book format and version it said it had. */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    format: text("format"),
    version: text("version"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("pdf_worker_active_name_uq").on(t.name).where(sql`revoked_at IS NULL`)],
);

/**
 * The queue of full PDF builds, taken by workers over HTTPS (apps/api/src/workers): one job per
 * checkpoint. It's added `preparing`: the server's `api-jobs` process writes its `book.json`
 * (apps/api/src/prepare), using `claimed_at` and `heartbeat_at` meanwhile, and makes it
 * `waiting`. A worker claims the next waiting job, which records it and the attempt; it then
 * keeps it with heartbeats, and one that stops beating loses it to the next worker. `files` are
 * what it declared when done, `uploaded` what arrived, by name with size and SHA-256. Deleted with
 * its checkpoint.
 */
export const pdfJob = pgTable(
  "pdf_job",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["full"] }).notNull(),
    checkpointId: uuid("checkpoint_id")
      .notNull()
      .references(() => releaseCheckpoint.id, { onDelete: "cascade" }),
    payload: jsonb("payload").notNull(),
    state: text("state", { enum: ["preparing", "waiting", "active", "completed", "failed"] })
      .notNull()
      .default("waiting"),
    workerId: uuid("worker_id").references(() => pdfWorker.id, { onDelete: "set null" }),
    /** Claims so far: each claim's calls must name the latest. */
    attempt: integer("attempt").notNull().default(0),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    result: jsonb("result"),
    error: text("error"),
    files: jsonb("files"),
    uploaded: jsonb("uploaded"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("pdf_job_waiting_idx").on(t.state, t.createdAt)],
);

/*
 * Original-language data (domain-model §2.4): the Hebrew and Greek texts word by word, the
 * lexicons, proper names, and how translations rendered each word. Loaded by
 * `tools/original-import`; each source keeps its own license key.
 */

/** One edition of an original-language text, e.g. TAHOT (Hebrew OT) or TAGNT (Greek NT). */
export const sourceText = pgTable("source_text", {
  id: id(),
  /** The import's ID (`tahot`, `tagnt`): stable across imports. */
  catalogId: text("catalog_id").notNull().unique(),
  name: text("name").notNull(),
  language: text("language", { enum: ["heb", "grc"] }).notNull(),
  /** E.g. `Masoretic`, `Textus Receptus, critical and Byzantine`. */
  tradition: text("tradition").notNull(),
  /** The license module's key (domain-model §7). */
  licenseKey: text("license_key").notNull(),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  /** What the import reported: counts, rows skipped and why. */
  report: jsonb("report").notNull(),
});

/** A dictionary: Strong's, Brown-Driver-Briggs, Abbott-Smith. */
export const lexicon = pgTable("lexicon", {
  id: id(),
  catalogId: text("catalog_id").notNull().unique(),
  name: text("name").notNull(),
  author: text("author").notNull(),
  year: integer("year"),
  language: text("language", { enum: ["heb", "grc"] }).notNull(),
  licenseKey: text("license_key").notNull(),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  report: jsonb("report").notNull(),
});

/**
 * A person, place or other proper name from STEPBible's TIPNR, one row per individual
 * (`Abraham@Gen.11.26-1Pe`). The descriptions were written by an AI (domain-model §2.4).
 */
export const properName = pgTable("proper_name", {
  id: id(),
  /** TIPNR's unique name, e.g. `Abram|Abraham@Gen.11.26-1Pe`. */
  tipnrId: text("tipnr_id").notNull().unique(),
  /** The most common form, e.g. `Abraham`. */
  name: text("name").notNull(),
  kind: text("kind", { enum: ["person", "place", "place_person", "other"] }).notNull(),
  /** The disambiguated Strong's numbers the name is tagged with. */
  strongs: text("strongs").array().notNull(),
  /** A short description, and TIPNR's longer summary. */
  description: text("description"),
  summary: text("summary"),
  /** Parents, siblings, partners, offspring, tribe, the briefest description and the article. */
  details: jsonb("details"),
  aiGenerated: boolean("ai_generated").notNull().default(true),
});

/**
 * A word's dictionary identity. `strong` is Strong's number (`H7225`, `G0976`); STEPBible's
 * extended (disambiguated) number (`H7225G`) tells apart lemmas that share one, and gives
 * `key`. Every Strong's number has a base lemma (no extended number) that the lexicon entries
 * hang from; an extended lemma points to it. Strong's numbers are attributes, not identity
 * (one number can cover several lemmas, and some are unused).
 */
export const lemma = pgTable(
  "lemma",
  {
    id: id(),
    language: text("language", { enum: ["heb", "arc", "grc"] }).notNull(),
    strong: text("strong").notNull(),
    extendedStrong: text("extended_strong"),
    /** `extended_strong`, or `strong` for a base lemma: unique. */
    key: text("key").notNull().unique(),
    baseLemmaId: uuid("base_lemma_id").references((): AnyPgColumn => lemma.id),
    /** The dictionary form, with its vowels (Hebrew) or accents (Greek). */
    headword: text("headword"),
    transliteration: text("transliteration"),
    /** Part of speech, as the dictionary or the morphology code gives it. */
    partOfSpeech: text("part_of_speech"),
    nameKind: text("name_kind", { enum: ["person", "place", "other"] }),
    properNameId: uuid("proper_name_id").references(() => properName.id),
    /** STEPBible's brief gloss. */
    gloss: text("gloss"),
  },
  (t) => [index("lemma_strong_idx").on(t.strong), index("lemma_base_idx").on(t.baseLemmaId)],
);

/** One dictionary's entry for a lemma (a base lemma; domain-model §2.4 `LexiconEntry`). */
export const lexiconEntry = pgTable(
  "lexicon_entry",
  {
    id: id(),
    lexiconId: uuid("lexicon_id")
      .notNull()
      .references(() => lexicon.id, { onDelete: "cascade" }),
    lemmaId: uuid("lemma_id")
      .notNull()
      .references(() => lemma.id, { onDelete: "cascade" }),
    /** The dictionary's own entry ID (a BDB `a.aa.ab`, an Abbott-Smith lemma), if it has one. */
    entryRef: text("entry_ref").notNull().default(""),
    headword: text("headword"),
    /** The entry's parts: `{ source, meaning, usage, definition, … }` as the dictionary gives them. */
    body: jsonb("body").notNull(),
  },
  (t) => [
    unique().on(t.lexiconId, t.lemmaId, t.entryRef),
    index("lexicon_entry_lemma_idx").on(t.lemmaId),
  ],
);

/**
 * One original-language word in a verse (domain-model §2.4 `Token`), in the source's own
 * numbering (`canonical_range` through the versification scheme). A Hebrew word's prefixes
 * and suffixes are `affixes`; `lemma_id` is its root.
 */
export const token = pgTable(
  "token",
  {
    id: id(),
    sourceTextId: uuid("source_text_id")
      .notNull()
      .references(() => sourceText.id, { onDelete: "cascade" }),
    book: text("book").notNull(),
    chapter: integer("chapter").notNull(),
    verse: integer("verse").notNull(),
    /** The word's place in the verse (the source's own number). */
    position: integer("position").notNull(),
    /** Which reading: `L` Leningrad, `Q` Qere, `R` restored, `X` from the LXX; Greek: `NKO` … */
    reading: text("reading").notNull(),
    surface: text("surface").notNull(),
    transliteration: text("transliteration"),
    lemmaId: uuid("lemma_id").references(() => lemma.id),
    /** The individual a Hebrew name refers to (TAHOT's tag, e.g. `Abram»Abraham@Gen.11.26-1Pe`). */
    properNameId: uuid("proper_name_id").references(() => properName.id),
    /** Prefix and suffix morphemes, in order: `[{ strong, form, gloss, role }]`. */
    affixes: jsonb("affixes"),
    /** The source's morphology code (`HNcfsa`, `N-NSF`), and its expansion. */
    morphology: text("morphology"),
    gloss: text("gloss"),
    /** Greek: the editions that have the word (`SBL`, `TR`, `Byz` …). */
    editions: text("editions").array(),
    canonical: text("canonical").array().notNull(),
    canonicalRange: int4range("canonical_range"),
  },
  (t) => [
    unique().on(t.sourceTextId, t.book, t.chapter, t.verse, t.position, t.reading),
    index("token_lemma_idx").on(t.lemmaId),
    index().using("gist", t.canonicalRange),
  ],
);

/**
 * How a published translation rendered an original word (domain-model §2.4
 * `TranslationAlignment`): a tagged English word (`position` among the verse's `w` nodes),
 * its Strong's number, and, where it resolves, the lemma and the one token it renders.
 * Derived from the Strong's tags in the verse text.
 */
export const translationAlignment = pgTable(
  "translation_alignment",
  {
    id: id(),
    verseTextId: uuid("verse_text_id")
      .notNull()
      .references(() => verseText.id, { onDelete: "cascade" }),
    /** Which of the verse's words, counting every `w` node from 0. */
    position: integer("position").notNull(),
    /** The number as tagged, normalized (`H0430`); a word with two numbers has two rows. */
    strong: text("strong").notNull(),
    lemmaId: uuid("lemma_id").references(() => lemma.id),
    tokenId: uuid("token_id").references(() => token.id, { onDelete: "set null" }),
  },
  (t) => [
    unique().on(t.verseTextId, t.position, t.strong),
    index("translation_alignment_lemma_idx").on(t.lemmaId),
    index("translation_alignment_token_idx").on(t.tokenId),
  ],
);

/**
 * A link between two passages (domain-model §3.1, `ScriptureLink`). Each side is stored as
 * canonical OSIS plus its ordinal range, so "which links touch this passage?" is one overlap
 * query from either end. `entered_ref` is the target as the author typed it, in `entered_scheme`
 * (§2.2). Private to its owner for now: visibility, `display_translation`, `in_response_to` and
 * `touches_additional` come with publishing, and the relationship type and note with their forms.
 */
export const scriptureLink = pgTable(
  "scripture_link",
  {
    id: id(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sourceStart: text("source_start").notNull(),
    sourceEnd: text("source_end").notNull(),
    sourceRange: int4range("source_range").notNull(),
    targetStart: text("target_start").notNull(),
    targetEnd: text("target_end").notNull(),
    targetRange: int4range("target_range").notNull(),
    enteredScheme: text("entered_scheme").notNull(),
    enteredRef: text("entered_ref").notNull(),
    /** The words selected, as they read then (whitespace squashed); null for a link made without. */
    quote: text("quote"),
    /**
     * Where those words are pinned: the wording they were selected in (a translation's catalog ID,
     * or `@compilation`), the verses, and character offsets in them (apps/api `Anchor`, web
     * `study/linkAnchor.ts`). Null where no one wording applies. The link itself is verse to verse.
     */
    anchor: jsonb("anchor").$type<{
      in: string;
      compilation: string;
      start: { verse: string; offset: number };
      end: { verse: string; offset: number };
    }>(),
    relationshipType: text("relationship_type", {
      enum: ["complements", "parallels", "expands", "fulfills", "quotes", "contrasts"],
    }),
    note: text("note"),
    visibility: text("visibility", { enum: ["private"] })
      .notNull()
      .default("private"),
    ...timestamps,
  },
  (t) => [
    index("scripture_link_owner_idx").on(t.ownerId),
    index("scripture_link_source_idx").using("gist", t.sourceRange),
    index("scripture_link_target_idx").using("gist", t.targetRange),
  ],
);

/** Selected words pinned in a wording, as a link or an annotation keeps them (apps/api `Anchor`). */
export interface WordAnchor {
  in: string;
  compilation: string;
  start: { verse: string; offset: number };
  end: { verse: string; offset: number };
}

/**
 * The user's own text on selected words (domain-model §3.4, `Annotation`): made like a link in
 * study mode, from words selected in a wording, with text typed instead of a passage. The words'
 * verses are stored as canonical OSIS and their ordinal range, the words themselves as the quote
 * and the anchor, the same as a link's source end. Private to its owner for now. A lemma subject
 * (a word study) comes later.
 */
export const annotation = pgTable(
  "annotation",
  {
    id: id(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sourceStart: text("source_start").notNull(),
    sourceEnd: text("source_end").notNull(),
    sourceRange: int4range("source_range").notNull(),
    /** The words selected, as they read then (whitespace squashed); null where none were. */
    quote: text("quote"),
    /** Where those words are pinned, as a link's (`scripture_link.anchor`). */
    anchor: jsonb("anchor").$type<WordAnchor>(),
    body: text("body").notNull(),
    visibility: text("visibility", { enum: ["private"] })
      .notNull()
      .default("private"),
    ...timestamps,
  },
  (t) => [
    index("annotation_owner_idx").on(t.ownerId),
    index("annotation_source_idx").using("gist", t.sourceRange),
  ],
);

/**
 * A named set of the user's links and annotations (domain-model §3.6, `AnnotationCollection`),
 * for the reading view's layers now, and publications and editions later. Hand-picked only: the
 * rules (smart collections), visibility and priority come later. Its description (at most 2000
 * characters, null when it has none) is the preface for the translation it's printed or published
 * with. The user's links and annotations in no collection make up the **default collection**,
 * which isn't stored.
 */
export const annotationCollection = pgTable(
  "annotation_collection",
  {
    id: id(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    ...timestamps,
  },
  (t) => [unique().on(t.ownerId, t.title)],
);

/**
 * A link or an annotation in a collection (domain-model §3.6, `AnnotationCollectionItem`). The
 * item is referenced, not copied: one item can be in several collections, and an edit shows in
 * all of them. Exactly one of `link_id` and `annotation_id` is set; deleting the item or the
 * collection deletes the row.
 */
export const annotationCollectionItem = pgTable(
  "annotation_collection_item",
  {
    id: id(),
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => annotationCollection.id, { onDelete: "cascade" }),
    linkId: uuid("link_id").references(() => scriptureLink.id, { onDelete: "cascade" }),
    annotationId: uuid("annotation_id").references(() => annotation.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.collectionId, t.linkId),
    unique().on(t.collectionId, t.annotationId),
    index("annotation_collection_item_link_idx").on(t.linkId),
    index("annotation_collection_item_annotation_idx").on(t.annotationId),
    check(
      "annotation_collection_item_one",
      sql`(${t.linkId} IS NULL) <> (${t.annotationId} IS NULL)`,
    ),
  ],
);

/**
 * The bytes of a file the user uploaded (domain-model §8.1, `StoredFile`), kept in the file store
 * at `key` and never changed. Several documents (copies) can share one; it's deleted, with its
 * file and thumbnail, when no document refers to it. The same bytes uploaded again by the same
 * owner reuse it (`sha256`); files are never shared between owners. The PDF worker reads it after
 * the upload: until then it's `pending`, and `pages`, the pixel size and the color profile are
 * null; then `ready` (with its thumbnail beside it), or `unreadable` with the `reason`.
 */
export const storedFile = pgTable(
  "stored_file",
  {
    id: id(),
    /** Null for ScriptureTips' library: read by everyone, changed by no one through the API. */
    ownerId: uuid("owner_id").references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull().unique(),
    sha256: text("sha256").notNull(),
    /** `pdf`, `png` or `jpeg` (packages/book `DOCUMENT_TYPES`), found from the file's bytes. */
    type: text("type", { enum: ["pdf", "png", "jpeg"] }).notNull(),
    size: integer("size").notNull(),
    /** The name it was uploaded with, made safe to show and to download under. */
    fileName: text("file_name").notNull(),
    status: text("status", { enum: ["pending", "ready", "unreadable"] })
      .notNull()
      .default("pending"),
    /** Why it's unreadable: `encrypted`, `damaged` or `too-many-pixels`. */
    reason: text("reason"),
    pages: integer("pages"),
    /**
     * A PDF's page sizes: each trim size in mm, as its pages are shown, with how many pages have
     * it (packages/book `PageSize`); null for an image, or until read.
     */
    pageSizes: jsonb("page_sizes").$type<{ width: number; height: number; pages: number }[]>(),
    width: integer("width"),
    height: integer("height"),
    /** Whether an image carries a color profile of its own; null for a PDF, or until read. */
    colorProfile: boolean("color_profile"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.ownerId, t.sha256)],
);

/**
 * A document of the user's (domain-model §8.1, `Document`): a stored file with an optional title
 * (its heading) and caption, and its rights status and credit line, which the print checks need
 * (book-designer.md §6.2). A copy is a document of its own on the same stored file.
 */
export const document = pgTable(
  "document",
  {
    id: id(),
    /** Null for ScriptureTips' library: read by everyone, changed by no one through the API. */
    ownerId: uuid("owner_id").references(() => user.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => storedFile.id, { onDelete: "cascade" }),
    title: text("title"),
    caption: text("caption"),
    rights: text("rights", {
      enum: ["own_work", "public_domain", "licensed", "permission_confirmed"],
    }),
    /** The license, when `rights` is `licensed`. */
    license: text("license"),
    credit: text("credit"),
    ...timestamps,
  },
  (t) => [index("document_owner_idx").on(t.ownerId), index("document_file_idx").on(t.fileId)],
);

/**
 * A named set of the user's documents (domain-model §8.1, `DocumentCollection`), as annotation
 * collections are of links and annotations. Documents in no collection make up the **default
 * collection**, which isn't stored.
 */
export const documentCollection = pgTable(
  "document_collection",
  {
    id: id(),
    /** Null for ScriptureTips' library: read by everyone, changed by no one through the API. */
    ownerId: uuid("owner_id").references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    ...timestamps,
  },
  (t) => [unique().on(t.ownerId, t.title)],
);

/**
 * A document in a collection (`DocumentCollectionItem`): one document can be in several, and an
 * edit to it shows in all of them. Deleting either deletes the row.
 */
export const documentCollectionItem = pgTable(
  "document_collection_item",
  {
    id: id(),
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => documentCollection.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => document.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.collectionId, t.documentId),
    index("document_collection_item_document_idx").on(t.documentId),
  ],
);

/**
 * A picture page's design (docs/designer.md §9): the release's own, placed on its checkpoints'
 * picture pages by version (`release_checkpoint.arrangement`, packages/book `LeafInsert.pages`).
 * One no page places stays in the release until the user deletes it. `spread` is a design that
 * spans two facing pages (§5.1). Deleted with its release.
 */
export const pageDesign = pgTable(
  "page_design",
  {
    id: id(),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => editionRelease.id, { onDelete: "cascade" }),
    spread: boolean("spread").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("page_design_release_idx").on(t.releaseId, t.createdAt)],
);

/**
 * A version of a page design: its content (packages/book `PageDesign`: the designer's layers, or
 * a single document as 1.7 designed pages) and the page width, in mm, its text sizes are for. The
 * design's latest version is the one changed last. A version no page places is deleted unless
 * it's the latest. Deleted with its design.
 */
export const pageDesignVersion = pgTable(
  "page_design_version",
  {
    id: id(),
    designId: uuid("design_id")
      .notNull()
      .references(() => pageDesign.id, { onDelete: "cascade" }),
    content: jsonb("content").notNull(),
    width: real("width").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("page_design_version_design_idx").on(t.designId, t.updatedAt)],
);
