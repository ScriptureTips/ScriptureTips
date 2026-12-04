import { redirect } from "next/navigation";
import { editionHref } from "../../../../editions/hrefs.ts";

/** The edition's own pages are gone: an edition opens at a release's editor (book-designer.md §8). */
export default async function OldEditionPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(editionHref((await params).id));
}
