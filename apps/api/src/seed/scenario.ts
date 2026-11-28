/**
 * The test data the seeder makes (testing.md §2, `./dev seed`): a few personas, each with
 * compilations, collections, annotations and links, as someone testing the app would make them
 * by hand. Only public-domain translations (KJV, WEB, ASV, YLT), and wording written for this file.
 * The seeder checks every translation, verse and quoted word is there before it makes anything.
 */

/** A source's verse with a few words changed: a correction or an adaptation of public-domain text. */
export interface SeedEdit {
  /** Canonical OSIS: `Gen.1.1`. */
  readonly reference: string;
  readonly source: string;
  /** Words in the source's verse, and what they become. */
  readonly replace: readonly [string, string];
  readonly changeNote: string;
}

export interface SeedCompilation {
  readonly title: string;
  readonly abbreviation: string;
  readonly base: string;
  /** Sections or passages taken from another translation. */
  readonly rules: readonly {
    readonly scope: { section: "ot" | "nt" } | { reference: string };
    readonly source: string;
  }[];
  /** Single verses taken unchanged from another translation. */
  readonly verses: readonly { readonly reference: string; readonly source: string }[];
  readonly edits: readonly SeedEdit[];
  /** The user's own translator's notes, after a verse's word `after` (counted from 0). */
  readonly notes: readonly {
    readonly reference: string;
    readonly text: string;
    readonly after: number;
  }[];
}

/** Words in a translation's verse, as a user selects them. */
export interface SeedWords {
  /** Canonical OSIS: `John.3.16`. */
  readonly verse: string;
  readonly in: string;
  readonly quote: string;
}

export interface SeedCollection {
  readonly title: string;
  readonly description?: string;
  readonly annotations: readonly (SeedWords & { readonly body: string })[];
  /** A link goes to `target` (canonical OSIS), as if picked from search results in the words' translation. */
  readonly links: readonly (SeedWords & { readonly target: string; readonly note?: string })[];
}

export interface Persona {
  /** Lowercase letters: the start of the handle, and what `seeded_account.persona` records. */
  readonly id: string;
  readonly name: string;
  readonly canon: "protestant" | "catholic" | "orthodox";
  readonly country: string;
  readonly gender: "female" | "male";
  readonly ageBracket: "teen" | "adult" | "senior";
  readonly compilations: readonly SeedCompilation[];
  readonly collections: readonly SeedCollection[];
  /** In no collection: the default collection. */
  readonly loose: Pick<SeedCollection, "annotations" | "links">;
}

/** The translations the scenario uses, by catalog ID: all public domain. */
export const SCENARIO_TRANSLATIONS = ["eng-kjv", "eng-web", "eng-asv", "engylt"] as const;

const creation: SeedCollection = {
  title: "Creation and the Word",
  description: "Notes on how John's prologue answers Genesis.",
  annotations: [
    {
      verse: "Gen.1.1",
      in: "eng-kjv",
      quote: "In the beginning",
      body: "The same opening words as John 1:1: John begins his gospel where Genesis begins.",
    },
    {
      verse: "Gen.1.3",
      in: "eng-kjv",
      quote: "Let there be light",
      body: "God speaks and it is so. Creation by word, before any light-bearers on the fourth day.",
    },
  ],
  links: [
    {
      verse: "Gen.1.1",
      in: "eng-kjv",
      quote: "In the beginning",
      target: "John.1.1",
      note: "Same opening phrase.",
    },
    {
      verse: "John.1.14",
      in: "eng-kjv",
      quote: "the Word was made flesh",
      target: "John.1.1",
    },
  ],
};

const comfort: SeedCollection = {
  title: "Comfort",
  annotations: [
    {
      verse: "Ps.23.4",
      in: "eng-kjv",
      quote: "I will fear no evil",
      body: "Said in the valley, not after it.",
    },
    {
      verse: "Rom.8.28",
      in: "eng-kjv",
      quote: "all things work together for good",
      body: "To them that love God: the promise has an address.",
    },
  ],
  links: [
    {
      verse: "Ps.23.1",
      in: "eng-kjv",
      quote: "my shepherd",
      target: "John.10.11",
      note: "The good shepherd.",
    },
  ],
};

const renewal: SeedCollection = {
  title: "A renewed mind",
  description: "Passages on how thinking changes.",
  annotations: [
    {
      verse: "Rom.12.2",
      in: "eng-kjv",
      quote: "the renewing of your mind",
      body: "Transformation works from the inside out.",
    },
  ],
  links: [
    {
      verse: "Rom.12.2",
      in: "eng-kjv",
      quote: "be not conformed to this world",
      target: "1John.2.15-1John.2.17",
    },
  ],
};

export const PERSONAS: readonly Persona[] = [
  {
    id: "ruth",
    name: "Ruth (test)",
    canon: "protestant",
    country: "NZ",
    gender: "female",
    ageBracket: "adult",
    compilations: [
      {
        title: "Ruth's Study Bible",
        abbreviation: "RSB",
        base: "eng-kjv",
        rules: [
          { scope: { section: "nt" }, source: "eng-web" },
          { scope: { reference: "Psalm 23" }, source: "eng-asv" },
        ],
        verses: [{ reference: "John.3.16", source: "eng-kjv" }],
        edits: [
          {
            reference: "Gen.1.1",
            source: "eng-kjv",
            replace: ["the heaven", "the heavens"],
            changeNote: "Plural, as the Hebrew has it.",
          },
        ],
        notes: [{ reference: "Gen.1.1", text: "Hebrew: shamayim, a plural form.", after: 6 }],
      },
      {
        title: "Plain Reading",
        abbreviation: "PLR",
        base: "eng-web",
        rules: [],
        verses: [{ reference: "Ps.23.1", source: "eng-kjv" }],
        edits: [],
        notes: [],
      },
    ],
    collections: [creation, comfort],
    loose: {
      annotations: [
        {
          verse: "John.3.16",
          in: "eng-kjv",
          quote: "so loved the world",
          body: '"So" here means "in this way", as much as "so much".',
        },
      ],
      links: [],
    },
  },
  {
    id: "silas",
    name: "Silas (test)",
    canon: "protestant",
    country: "AU",
    gender: "male",
    ageBracket: "senior",
    compilations: [
      {
        title: "Literal Companion",
        abbreviation: "LIT",
        base: "engylt",
        rules: [{ scope: { section: "ot" }, source: "eng-asv" }],
        verses: [
          { reference: "John.1.1", source: "eng-kjv" },
          { reference: "Rom.8.28", source: "eng-web" },
        ],
        edits: [
          {
            reference: "Rom.12.2",
            source: "eng-kjv",
            replace: ["be not conformed", "do not be conformed"],
            changeNote: "Modern word order.",
          },
        ],
        notes: [{ reference: "John.1.1", text: "Greek: logos.", after: 4 }],
      },
    ],
    collections: [renewal],
    loose: {
      annotations: [],
      links: [
        {
          verse: "John.1.1",
          in: "eng-kjv",
          quote: "In the beginning was the Word",
          target: "Gen.1.1",
        },
      ],
    },
  },
  {
    id: "priscilla",
    name: "Priscilla (test)",
    canon: "catholic",
    country: "GB",
    gender: "female",
    ageBracket: "adult",
    compilations: [
      {
        title: "Psalms and Gospels",
        abbreviation: "PAG",
        base: "eng-asv",
        rules: [{ scope: { reference: "John 1" }, source: "eng-kjv" }],
        verses: [],
        edits: [
          {
            reference: "Ps.23.1",
            source: "eng-kjv",
            replace: ["I shall not want", "I lack nothing"],
            changeNote: "Plainer today.",
          },
        ],
        notes: [],
      },
      {
        title: "Memory Verses",
        abbreviation: "MEM",
        base: "eng-kjv",
        rules: [],
        verses: [
          { reference: "John.3.16", source: "eng-web" },
          { reference: "Rom.12.2", source: "eng-web" },
        ],
        edits: [],
        notes: [],
      },
    ],
    collections: [comfort, creation],
    loose: { annotations: [], links: [] },
  },
  {
    id: "barnabas",
    name: "Barnabas (test)",
    canon: "orthodox",
    country: "US",
    gender: "male",
    ageBracket: "teen",
    compilations: [
      {
        title: "First Bible",
        abbreviation: "FB",
        base: "eng-web",
        rules: [],
        verses: [],
        edits: [],
        notes: [],
      },
    ],
    collections: [],
    loose: {
      annotations: [
        {
          verse: "Ps.23.1",
          in: "eng-kjv",
          quote: "I shall not want",
          body: "Memorize this psalm.",
        },
      ],
      links: [
        { verse: "John.3.16", in: "eng-kjv", quote: "everlasting life", target: "John.17.3" },
      ],
    },
  },
];
