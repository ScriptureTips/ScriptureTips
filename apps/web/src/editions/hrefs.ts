/** Where an edition opens: its newest release's editor, or its first release made (book-designer.md §8). */
export const editionHref = (id: string) => `/bible-printing/${encodeURIComponent(id)}`;

/** A release's build editor. */
export const releaseHref = (edition: string, release: string) =>
  `${editionHref(edition)}/releases/${encodeURIComponent(release)}`;
