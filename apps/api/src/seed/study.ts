/**
 * A year of hard study for each persona (scenario.ts): reading through a few books with notes on
 * many of their verses, and following themes across the Bible, each theme a collection of
 * annotations and of links joining its verses. Planned from the verses' real wording (the KJV's),
 * so every quote is words of its verse; the notes are composed from the sentences below, written
 * for this file. Spread over the past year in the order they were studied. Pure: `planStudy` takes
 * the verses and a seed, and gives the same plan for the same ones.
 */

// Word stems, matched at the start of words. cspell:ignore believ abra forgiv iniquit creat

/** A verse as the plan reads it. */
export interface StudyVerse {
  /** Canonical OSIS: `Gen.1.1`. */
  readonly osis: string;
  /** Its canonical verses, as an anchor names them (`Gen.1.1`, or `Gen.1.1 Gen.1.2`). */
  readonly canonical: string;
  readonly book: string;
  readonly chapter: number;
  /** Its words as the reader counts them for an anchor. */
  readonly text: string;
  /** How it's written for people: `Genesis 1:1`. */
  readonly name: string;
}

export interface Theme {
  readonly title: string;
  readonly description: string;
  /** The starts of words that mark the theme (`believ` for believe, believeth, believers). */
  readonly words: readonly string[];
  readonly verses: readonly string[];
}

/** A book read through, or some of its chapters. */
export interface Reading {
  readonly book: string;
  readonly from?: number;
  readonly to?: number;
}

export interface StudyPlan {
  readonly themes: readonly string[];
  readonly reading: readonly Reading[];
  /** About how many of the reading's verses get a note. */
  readonly notes: number;
}

export const THEMES: Readonly<Record<string, Theme>> = {
  faith: {
    title: "Faith",
    description: "What faith is, where it comes from, and what it does.",
    words: ["faith", "believ", "trust"],
    verses: [
      "Heb.11.1",
      "Heb.11.6",
      "Rom.10.17",
      "Rom.5.1",
      "Eph.2.8",
      "Gal.2.20",
      "Jas.2.17",
      "Jas.2.26",
      "Hab.2.4",
      "Rom.1.17",
      "Mark.11.22",
      "Matt.17.20",
      "2Cor.5.7",
      "1John.5.4",
      "Gen.15.6",
      "Rom.4.3",
    ],
  },
  grace: {
    title: "Grace",
    description: "Undeserved favor, from Genesis to Revelation.",
    words: ["grace", "favour", "gift"],
    verses: [
      "Eph.2.9",
      "Rom.3.24",
      "Rom.5.20",
      "Rom.6.14",
      "2Cor.12.9",
      "Titus.2.11",
      "John.1.16",
      "John.1.17",
      "Heb.4.16",
      "1Pet.5.10",
      "Jas.4.6",
      "Acts.15.11",
      "Rom.11.6",
      "Gen.6.8",
    ],
  },
  prayer: {
    title: "Prayer",
    description: "How Jesus and the apostles taught us to pray.",
    words: ["pray", "ask", "cry", "supplication"],
    verses: [
      "Matt.6.6",
      "Matt.6.9",
      "Phil.4.6",
      "1Thess.5.17",
      "Jas.5.16",
      "Luke.18.1",
      "Mark.11.24",
      "John.14.13",
      "Rom.8.26",
      "1John.5.14",
      "Ps.5.3",
      "Dan.6.10",
      "Luke.11.1",
      "Eph.6.18",
      "Col.4.2",
    ],
  },
  covenant: {
    title: "The promise to Abraham",
    description: "One promise, followed through Genesis, Paul and Hebrews.",
    words: ["covenant", "seed", "abra", "promise", "bless"],
    verses: [
      "Gen.12.1",
      "Gen.12.2",
      "Gen.12.3",
      "Gen.15.5",
      "Gen.15.18",
      "Gen.17.7",
      "Gen.22.18",
      "Gal.3.6",
      "Gal.3.8",
      "Gal.3.16",
      "Gal.3.29",
      "Rom.4.13",
      "Heb.6.13",
      "Heb.11.8",
      "Acts.3.25",
    ],
  },
  spirit: {
    title: "The Holy Spirit",
    description: "The Spirit's work in creation, the prophets and the church.",
    words: ["spirit", "ghost", "comforter"],
    verses: [
      "Gen.1.2",
      "Joel.2.28",
      "Ezek.36.27",
      "John.14.16",
      "John.14.26",
      "John.16.13",
      "Acts.1.8",
      "Acts.2.4",
      "Rom.8.9",
      "Rom.8.16",
      "1Cor.12.4",
      "Gal.5.22",
      "Eph.1.13",
      "Eph.4.30",
    ],
  },
  love: {
    title: "Love one another",
    description: "The new commandment, and what it looks like.",
    words: ["love", "charity", "brother"],
    verses: [
      "John.13.34",
      "John.15.12",
      "Rom.12.10",
      "Rom.13.8",
      "1Cor.13.4",
      "1Cor.13.13",
      "Gal.5.13",
      "Eph.4.2",
      "1Pet.4.8",
      "1John.3.18",
      "1John.4.7",
      "1John.4.8",
      "1John.4.19",
      "Lev.19.18",
      "Matt.22.39",
    ],
  },
  wisdom: {
    title: "Wisdom",
    description: "The fear of the Lord, and wisdom from above.",
    words: ["wisdom", "wise", "understanding", "knowledge", "instruction"],
    verses: [
      "Prov.1.7",
      "Prov.2.6",
      "Prov.3.5",
      "Prov.3.6",
      "Prov.4.7",
      "Prov.9.10",
      "Jas.1.5",
      "Jas.3.17",
      "Col.2.3",
      "1Cor.1.25",
      "Eccl.12.13",
      "Ps.111.10",
      "Job.28.28",
      "Prov.16.16",
    ],
  },
  lamb: {
    title: "The Lamb of God",
    description: "From the Passover lamb to the Lamb on the throne.",
    words: ["lamb", "blood", "sacrifice", "offering"],
    verses: [
      "Exod.12.3",
      "Exod.12.13",
      "Isa.53.7",
      "John.1.29",
      "John.1.36",
      "1Cor.5.7",
      "1Pet.1.19",
      "Rev.5.6",
      "Rev.5.12",
      "Heb.9.22",
      "Heb.10.4",
      "Lev.17.11",
      "Gen.22.8",
      "Rev.7.14",
    ],
  },
  resurrection: {
    title: "Resurrection",
    description: "Christ risen, and the hope of rising with him.",
    words: ["rise", "risen", "rose", "resurrection", "raise", "life"],
    verses: [
      "John.11.25",
      "1Cor.15.4",
      "1Cor.15.20",
      "1Cor.15.55",
      "Rom.6.4",
      "Rom.6.5",
      "Phil.3.10",
      "Matt.28.6",
      "Luke.24.6",
      "Acts.2.24",
      "1Thess.4.16",
      "Job.19.25",
      "Dan.12.2",
      "Rev.20.6",
    ],
  },
  shepherd: {
    title: "Shepherd and sheep",
    description: "The Lord who shepherds his people.",
    words: ["shepherd", "sheep", "flock", "fold", "pasture"],
    verses: [
      "Ps.100.3",
      "Isa.40.11",
      "Isa.53.6",
      "Ezek.34.11",
      "Ezek.34.23",
      "Jer.23.4",
      "John.10.14",
      "John.10.27",
      "Luke.15.4",
      "1Pet.2.25",
      "1Pet.5.4",
      "Heb.13.20",
      "Matt.9.36",
    ],
  },
  light: {
    title: "Light and darkness",
    description: "Light as God's presence, truth and life.",
    words: ["light", "dark", "shine", "lamp"],
    verses: [
      "Ps.27.1",
      "Ps.119.105",
      "Isa.9.2",
      "Isa.60.1",
      "John.1.5",
      "John.8.12",
      "John.3.19",
      "Matt.5.14",
      "2Cor.4.6",
      "Eph.5.8",
      "1John.1.5",
      "1John.1.7",
      "1Pet.2.9",
    ],
  },
  kingdom: {
    title: "The kingdom of God",
    description: "What the kingdom is, and how it comes.",
    words: ["kingdom", "king", "reign", "throne"],
    verses: [
      "Matt.6.33",
      "Mark.1.15",
      "Luke.17.21",
      "John.3.3",
      "John.18.36",
      "Rom.14.17",
      "1Cor.4.20",
      "Col.1.13",
      "Dan.2.44",
      "Dan.7.14",
      "Matt.13.31",
      "Matt.13.44",
      "Luke.12.32",
      "Rev.11.15",
    ],
  },
  hope: {
    title: "Suffering and hope",
    description: "Hope that holds in trouble.",
    words: ["suffer", "hope", "tribulation", "affliction", "trouble", "comfort"],
    verses: [
      "Rom.5.3",
      "Rom.5.4",
      "Rom.8.18",
      "2Cor.4.17",
      "Jas.1.2",
      "1Pet.4.12",
      "Heb.12.2",
      "Lam.3.22",
      "Lam.3.24",
      "Ps.34.18",
      "Isa.43.2",
      "John.16.33",
      "Rev.21.4",
    ],
  },
  forgiveness: {
    title: "Forgiveness",
    description: "Forgiven, and forgiving.",
    words: ["forgiv", "pardon", "sins", "iniquit", "transgression"],
    verses: [
      "Matt.6.12",
      "Matt.6.14",
      "Matt.18.21",
      "Matt.18.22",
      "Mark.11.25",
      "Luke.23.34",
      "Eph.4.32",
      "Col.3.13",
      "1John.1.9",
      "Ps.103.12",
      "Ps.32.1",
      "Isa.1.18",
      "Mic.7.18",
      "Acts.2.38",
    ],
  },
  law: {
    title: "The law and the heart",
    description: "The law written on stone, and on hearts.",
    words: ["law", "heart", "commandment", "statute"],
    verses: [
      "Deut.6.5",
      "Deut.6.6",
      "Ps.1.2",
      "Ps.19.7",
      "Ps.119.11",
      "Jer.31.33",
      "Ezek.36.26",
      "Matt.5.17",
      "Matt.22.37",
      "Rom.3.20",
      "Rom.7.12",
      "Rom.13.10",
      "Gal.3.24",
      "Heb.8.10",
    ],
  },
  maker: {
    title: "Maker of heaven and earth",
    description: "God the creator, in the law, the psalms, the prophets and the apostles.",
    words: ["creat", "made", "heaven", "earth", "formed"],
    verses: [
      "Gen.1.27",
      "Gen.2.7",
      "Ps.8.3",
      "Ps.19.1",
      "Ps.33.6",
      "Ps.104.24",
      "Isa.40.26",
      "Isa.45.18",
      "John.1.3",
      "Col.1.16",
      "Heb.11.3",
      "Rom.1.20",
      "Rev.4.11",
    ],
  },
  obedience: {
    title: "Obedience",
    description: "Hearing and doing.",
    words: ["obey", "keep", "commandments", "doers", "hear"],
    verses: [
      "Deut.28.1",
      "1Sam.15.22",
      "John.14.15",
      "John.14.21",
      "John.15.10",
      "Acts.5.29",
      "Jas.1.22",
      "1John.2.3",
      "1John.5.3",
      "Luke.11.28",
      "Matt.7.24",
      "Rom.6.16",
      "Heb.5.8",
      "Phil.2.8",
    ],
  },
  rest: {
    title: "Rest",
    description: "Sabbath, and the rest that remains.",
    words: ["rest", "sabbath", "quiet", "still", "weary"],
    verses: [
      "Gen.2.2",
      "Exod.20.8",
      "Exod.33.14",
      "Ps.37.7",
      "Ps.62.1",
      "Ps.116.7",
      "Isa.30.15",
      "Jer.6.16",
      "Matt.11.28",
      "Matt.11.29",
      "Mark.2.27",
      "Heb.4.9",
      "Heb.4.10",
      "Heb.4.11",
    ],
  },
};

/** Each persona's year (by `Persona.id`). */
export const STUDY_PLANS: Readonly<Record<string, StudyPlan>> = {
  ruth: {
    themes: ["faith", "covenant", "spirit", "light", "maker", "rest", "prayer", "shepherd"],
    reading: [{ book: "Gen" }, { book: "John" }, { book: "Ps", from: 1, to: 41 }],
    notes: 480,
  },
  silas: {
    themes: [
      "grace",
      "faith",
      "law",
      "lamb",
      "resurrection",
      "kingdom",
      "forgiveness",
      "obedience",
    ],
    reading: [{ book: "Rom" }, { book: "Heb" }, { book: "Isa", from: 40, to: 66 }],
    notes: 520,
  },
  priscilla: {
    themes: ["prayer", "love", "wisdom", "hope", "forgiveness", "spirit", "kingdom"],
    reading: [{ book: "Luke" }, { book: "Acts" }, { book: "Prov" }],
    notes: 500,
  },
  barnabas: {
    themes: ["love", "faith", "shepherd", "light", "wisdom", "obedience"],
    reading: [{ book: "Mark" }, { book: "Jas" }, { book: "Ps", from: 1, to: 30 }],
    notes: 360,
  },
};

// The notes. `{quote}` is the words pinned, in quotation marks, `{word}` a word of them worth
// studying, `{other}` a related passage, `{theme}` the theme's title and `{chapter}` the verse's
// chapter. A note uses only what it has: one without `{other}` where there's no related
// passage, and so on.
const NOTES = [
  "{quote}: the key phrase of the verse.",
  "Notice the order: {quote} comes first, and everything else follows from it.",
  'Repeated idea: "{word}". Trace it through the chapter.',
  "{quote}: the same thought comes back in {other}.",
  "Read the whole of chapter {chapter} before drawing anything from this verse alone.",
  "A turning point in the passage.",
  "Compare the WEB and ASV here: the KJV keeps the word order of the original closely.",
  "Who is speaking, and to whom? It changes how {quote} reads.",
  "Why {quote} and not something stronger? Bring this to study group.",
  "Question: how does this fit with {other}?",
  "Still puzzling over this one. Come back to it.",
  'What did the first hearers understand by "{word}"?',
  'Word study: "{word}". Look up its Strong\'s number in the study window.',
  'The original word behind "{word}" is worth checking in the lexicon.',
  "Prayed through this verse this morning.",
  "Memory verse for this week.",
  "Underlined years ago; it reads differently now.",
  "This answers what I was asking last week.",
  "Encouragement for a hard week.",
  "Sent this to a friend who is going through a lot.",
  "Part of the {theme} thread: {quote}.",
  "{theme}: one of the clearest statements of it anywhere.",
  "Adds to the study on {theme}. See {other}.",
  "Chapter {chapter} in one line: {quote}.",
  "Sermon note: the preacher dwelt on {quote}.",
  "Simple words, deep meaning.",
  "The promise is unconditional here. Note what isn't said.",
  "Look at the verbs: who acts, and who receives?",
  "This verse is often quoted without its context. Read around it.",
  'Cross-check "{word}" with the concordance: it is rarer than I thought.',
  "{poetry}: the second line echoes the first.",
  "Hard saying. Commentators disagree; I lean towards the plain reading.",
  "A small word that carries a lot: {word}.",
  "Thankful for this one today.",
  "The whole argument of the chapter turns on {quote}.",
  "Write this on the fridge.",
  "Linked in my mind with {other} ever since our study of {theme}.",
  "First time I noticed {quote}.",
];

const LINK_NOTES = [
  "Same word: {word}.",
  "Promise and fulfillment.",
  "Quoted in the New Testament.",
  "Read these together.",
  "Parallel passage.",
  "Contrast.",
  "Answers the question raised here.",
  "Same theme: {theme}.",
  "Cross-reference from my old Bible's margin.",
  "The pattern repeats.",
  "Shadow and substance.",
  "The same promise, restated.",
];

/** Something the persona did on a day of the year: an annotation, or a link. */
export type StudyAction = {
  /** Days into the year, from 0. */
  readonly day: number;
  /** Its collection's title; none for the default collection. */
  readonly collection?: string | undefined;
  readonly verse: StudyVerse;
  readonly start: number;
  readonly end: number;
} & (
  | { readonly kind: "annotation"; readonly body: string }
  | { readonly kind: "link"; readonly target: string; readonly note?: string | undefined }
);

/** A small seeded random number generator (mulberry32): the same seed gives the same plan. */
export function random(seed: string): () => number {
  let a = 0;
  for (const c of seed) a = (Math.imul(a, 31) + c.charCodeAt(0)) | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Books written as Hebrew poetry, where a line often echoes the one before. */
const POETRY = new Set(["Job", "Ps", "Prov", "Eccl", "Song", "Isa", "Lam"]);

const pick = <T>(rng: () => number, list: readonly T[]): T =>
  list[Math.floor(rng() * list.length)] as T;

const WORD = /[A-Za-z’']+/g;
const CLAUSE_END = /[,;:.!?()¶]/;

/** Words nobody studies: a quote is chosen around the others. */
const PLAIN = new Set(
  (
    "a an and are as at be but by came come did do doth for from had hath have he her him his " +
    "i if in into is it let me my no not now o of on or our said saith say shall she so that the " +
    "thee their them then there these they thou thus thy to unto up upon us was we went were " +
    "what when which who will with ye yea you your also because before after against concerning " +
    "every should would neither nor all any being been even over out how therefore may might " +
    "can could must one two"
  ).split(" "),
);

const studied = (word: string) => word.length > 2 && !PLAIN.has(word.toLowerCase());

/** The old courtesy "I pray thee" isn't prayer: a theme's word there doesn't count. */
const courtesy = (text: string, end: number) => /^\s+(thee|you|ye)\b/i.test(text.slice(end));

/**
 * Words of the verse to pin, as a reader would select them: around a word of the theme where it
 * has one, else around the most telling word of its fullest clause. Their place, and the word
 * worth studying.
 */
export function chooseWords(
  text: string,
  words: readonly string[],
  rng: () => number,
): { start: number; end: number; word: string } | null {
  const spans = [...text.matchAll(WORD)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    word: m[0],
  }));
  if (spans.length === 0) return null;
  // The clause a word is in: the words between two punctuation marks.
  const clauseOf = (i: number) => {
    let a = i;
    let b = i;
    while (a > 0 && !CLAUSE_END.test(text.slice(spans[a - 1]?.end, spans[a]?.start))) a--;
    while (b < spans.length - 1 && !CLAUSE_END.test(text.slice(spans[b]?.end, spans[b + 1]?.start)))
      b++;
    return [a, b] as const;
  };
  const marked = spans.findIndex(
    (s) =>
      words.some((w) => s.word.toLowerCase().startsWith(w.toLowerCase())) && !courtesy(text, s.end),
  );
  // Around the theme's word, or the longest word worth studying in the clause with most of them.
  let center = marked;
  if (center < 0) {
    let best = -1;
    for (let i = 0; i < spans.length; ) {
      const [a, b] = clauseOf(i);
      const telling = spans.slice(a, b + 1).filter((s) => studied(s.word)).length;
      if (telling > best) {
        best = telling;
        center = spans
          .slice(a, b + 1)
          .reduce(
            (x, y, k) =>
              studied(y.word) && y.word.length > (spans[x]?.word.length ?? 0) ? a + k : x,
            a,
          );
      }
      i = b + 1;
    }
  }
  const [a, b] = clauseOf(center);
  let from = Math.max(a, center - 1 - Math.floor(rng() * 3));
  let to = Math.min(b, center + 2 + Math.floor(rng() * 4));
  // Whole thoughts: neither starting nor ending on a word like "the" or "of".
  while (from < center && !studied(spans[from]?.word ?? "")) from++;
  while (to > center && !studied(spans[to]?.word ?? "")) to--;
  // At least two words worth studying, where the clause has them.
  const telling = () => spans.slice(from, to + 1).filter((s) => studied(s.word)).length;
  while (telling() < 2 && to < b) to++;
  while (to > center && !studied(spans[to]?.word ?? "")) to--;
  const first = spans[from];
  const last = spans[to];
  const word = spans[center];
  if (!first || !last || !word) return null;
  return { start: first.start, end: last.end, word: word.word };
}

/** A note from `templates` with only the parts it has filled in. */
function compose(
  rng: () => number,
  templates: readonly string[],
  parts: Record<string, string | undefined>,
): string {
  const usable = templates.filter((t) =>
    [...t.matchAll(/\{(\w+)\}/g)].every((m) => parts[m[1] ?? ""] !== undefined),
  );
  return pick(rng, usable).replace(/\{(\w+)\}/g, (_, k: string) => parts[k] ?? "");
}

/**
 * The year's study for a plan: `verses` has the verses it may use (its themes' and its
 * reading's, in reading order for the reading), and `seed` makes it the same each time.
 */
export function planStudy(
  plan: StudyPlan,
  verses: {
    readonly themes: ReadonlyMap<string, StudyVerse>;
    readonly reading: readonly StudyVerse[];
  },
  seed: string,
): StudyAction[] {
  const rng = random(seed);
  const actions: StudyAction[] = [];
  const themes = plan.themes.map((id) => THEMES[id]).filter((t): t is Theme => t !== undefined);
  const found = (t: Theme) =>
    t.verses.map((v) => verses.themes.get(v)).filter((v): v is StudyVerse => v !== undefined);

  // The themes, each followed for a stretch of the year.
  for (const [n, theme] of themes.entries()) {
    const chain = found(theme);
    const begins = Math.floor((n / themes.length) * 300 + rng() * 40);
    for (const [i, verse] of chain.entries()) {
      const day = Math.min(364, begins + Math.floor(i * (2 + rng() * 5)));
      const next = chain[i + 1];
      const words = chooseWords(verse.text, theme.words, rng);
      if (!words) continue;
      const quote = verse.text.slice(words.start, words.end);
      const parts = {
        quote: `"${quote}"`,
        word: words.word,
        theme: theme.title,
        chapter: String(verse.chapter),
        poetry: POETRY.has(verse.book) ? "Lovely in the Hebrew poetry" : undefined,
        other: next?.name,
      };
      if (rng() < 0.85)
        actions.push({
          day,
          collection: theme.title,
          verse,
          ...words,
          kind: "annotation",
          body: noteOf(rng, parts),
        });
      const targets = [next, rng() < 0.3 && i > 1 ? chain[0] : undefined];
      for (const target of targets)
        if (target && rng() < 0.85)
          actions.push({
            day,
            collection: theme.title,
            verse,
            ...words,
            kind: "link",
            target: target.osis,
            note: rng() < 0.4 ? compose(rng, LINK_NOTES, parts) : undefined,
          });
    }
  }

  // The reading, through the year, with links to the themes' verses where it touches them.
  const total = verses.reading.length;
  const share = Math.min(1, plan.notes / Math.max(1, total));
  const books = plan.reading.map((r) => r.book);
  for (const [i, verse] of verses.reading.entries()) {
    const day = Math.min(364, Math.floor((i / Math.max(1, total)) * 360 + rng() * 3));
    const last = verse.book === books[books.length - 1];
    const collection = last ? undefined : `Reading ${verse.name.replace(/ \d+:\d+$/, "")}`;
    const theme = themes.find((t) =>
      t.words.some((w) => new RegExp(`\\b${w}`, "i").test(verse.text)),
    );
    const linked = theme ? found(theme).filter((v) => v.osis !== verse.osis) : [];
    const annotate = rng() < share;
    const link = linked.length > 0 && rng() < 0.35;
    if (!annotate && !link) continue;
    const words = chooseWords(verse.text, theme?.words ?? [], rng);
    if (!words) continue;
    const other = link ? pick(rng, linked) : undefined;
    const parts = {
      quote: `"${verse.text.slice(words.start, words.end)}"`,
      word: words.word,
      theme: theme?.title,
      chapter: String(verse.chapter),
      poetry: POETRY.has(verse.book) ? "Lovely in the Hebrew poetry" : undefined,
      other: other?.name,
    };
    if (annotate)
      actions.push({
        day,
        collection,
        verse,
        ...words,
        kind: "annotation",
        body: noteOf(rng, parts),
      });
    if (other)
      actions.push({
        day,
        collection: theme?.title,
        verse,
        ...words,
        kind: "link",
        target: other.osis,
        note: rng() < 0.4 ? compose(rng, LINK_NOTES, parts) : undefined,
      });
  }
  return actions.sort((a, b) => a.day - b.day);
}

/** One sentence, or now and then two. */
function noteOf(rng: () => number, parts: Record<string, string | undefined>): string {
  const first = compose(rng, NOTES, parts);
  if (rng() < 0.7) return first;
  const second = compose(rng, NOTES, parts);
  return second === first ? first : `${first} ${second}`;
}
