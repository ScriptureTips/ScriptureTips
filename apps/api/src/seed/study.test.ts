import { describe, expect, it } from "vitest";
import { chooseWords, planStudy, random, STUDY_PLANS, type StudyVerse, THEMES } from "./study.ts";

const verse = (osis: string, text: string): StudyVerse => {
  const [book = "", chapter = "1", n = "1"] = osis.split(".");
  return {
    osis,
    canonical: osis,
    book,
    chapter: Number(chapter),
    text,
    name: `${book} ${chapter}:${n}`,
  };
};

const words = (text: string, theme: string[] = [], seed = "s") => {
  const w = chooseWords(text, theme, random(seed));
  return w && text.slice(w.start, w.end);
};

describe("testing.md §2: a year of study's words, as a reader selects them", () => {
  it("takes the words around the theme's word, not starting or ending on a little word", () => {
    const text = "For by grace are ye saved through faith; and that not of yourselves.";
    for (const seed of ["a", "b", "c", "d"]) {
      const quote = words(text, ["grace"], seed) ?? "";
      expect(text).toContain(quote);
      expect(quote).toContain("grace");
      expect(quote).not.toMatch(/^(for|by|are|ye|and|of)\b|\b(by|are|ye|of|the)$/i);
    }
  });

  it('doesn\'t take the old courtesy "I pray thee" for prayer', () => {
    expect(words("Let me go, I pray thee, for I would see my brethren.", ["pray"])).not.toContain(
      "pray",
    );
  });

  it("without a theme's word, chooses words worth studying in the fullest clause", () => {
    const quote = words("And it was so. And God made the firmament, and divided the waters.") ?? "";
    expect(quote).toMatch(/firmament|divided|waters|God made/);
  });
});

describe("testing.md §2: a year of study", () => {
  const plan = STUDY_PLANS["ruth"];
  if (!plan) throw new Error("no plan");
  const themes = new Map(
    plan.themes
      .flatMap((t) => THEMES[t]?.verses ?? [])
      .map((osis) => [osis, verse(osis, `Faith and the light of the LORD in ${osis}, saith he.`)]),
  );
  const reading = Array.from({ length: 1500 }, (_, i) =>
    verse(
      `Gen.${1 + Math.floor(i / 30)}.${1 + (i % 30)}`,
      "And Abram believed God, and went out by faith.",
    ),
  );
  const actions = planStudy(plan, { themes, reading }, "ruth");

  it("is a year's work: hundreds of annotations and links, through the whole year in order", () => {
    const notes = actions.filter((a) => a.kind === "annotation");
    const links = actions.filter((a) => a.kind === "link");
    expect(notes.length).toBeGreaterThan(400);
    expect(links.length).toBeGreaterThan(200);
    const days = actions.map((a) => a.day);
    expect(days).toEqual([...days].sort((a, b) => a - b));
    expect(Math.min(...days)).toBeLessThan(10);
    expect(Math.max(...days)).toBeGreaterThan(340);
    expect(Math.max(...days)).toBeLessThanOrEqual(364);
  });

  it("pins words of each verse, and fills in every note", () => {
    for (const a of actions) {
      expect(a.end).toBeGreaterThan(a.start);
      expect(a.verse.text.slice(a.start, a.end).trim()).not.toBe("");
      if (a.kind === "annotation") expect(a.body).not.toMatch(/[{}]/);
      else expect(a.note ?? "").not.toMatch(/[{}]/);
    }
  });

  it("gives the same year for the same seed", () => {
    expect(planStudy(plan, { themes, reading }, "ruth")).toEqual(actions);
    expect(planStudy(plan, { themes, reading }, "other")).not.toEqual(actions);
  });
});
