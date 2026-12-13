import type { Kind } from "./guide.ts";

/** The message key of a kind's label (`guide.kindHowTo`). */
export const KIND_LABEL: Record<Kind, string> = {
  lesson: "kindLesson",
  explainer: "kindExplainer",
  reference: "kindReference",
  "how-to": "kindHowTo",
  glossary: "kindGlossary",
};
