import { notFound, redirect } from "next/navigation";
import { printingAccount } from "../../../editions/access.ts";
import { myEdition } from "../../../editions/api.ts";
import { editionHref } from "../../../editions/EditionFrame.tsx";

/** An edition opens at *Annotations*, or at *Publications* once it has a release (book-designer.md §8). */
export default async function EditionPage({ params }: { params: Promise<{ id: string }> }) {
  await printingAccount();
  const e = await myEdition((await params).id);
  if (!e) notFound();
  redirect(editionHref(e.id, e.releases > 0 ? "releases" : "annotations"));
}
