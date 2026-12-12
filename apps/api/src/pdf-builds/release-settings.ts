/**
 * A release's settings and print settings as they're kept on its row (book-designer.md §8),
 * Nest-free: the release service and the build service both read them.
 */
import {
  DEFAULT_LAYOUT,
  type LayoutSettings,
  layoutSettings,
  type PrintSettings,
  printOf,
} from "@scripturetips/book";
import type { editionRelease } from "@scripturetips/db";

type ReleaseRow = typeof editionRelease.$inferSelect;

/** The release's settings: its own, or the defaults on the paper size it was made with. */
export function settingsOf(r: Pick<ReleaseRow, "settings" | "page">): LayoutSettings {
  if (r.settings) return layoutSettings(r.settings as LayoutSettings);
  const page = r.page as { width: number; height: number } | null;
  return layoutSettings({ ...DEFAULT_LAYOUT, format: { ...DEFAULT_LAYOUT.format, ...page } });
}

/** How a release is printed: its own print settings, or its settings'. */
export const printOfRow = (r: Pick<ReleaseRow, "settings" | "page" | "print">): PrintSettings =>
  (r.print as PrintSettings | null) ?? printOf(settingsOf(r).format);
