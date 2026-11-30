import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../../account/api.ts";
import { DocumentsBoard } from "../../documents/DocumentsBoard.tsx";
import { Breadcrumbs } from "../../ui/Breadcrumbs.tsx";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("documents"))("title") };
}

/** The signed-in user's documents, by collection (vision §3.9.1, domain-model §8.1). */
export default async function Documents() {
  const account = await currentAccount();
  if (!account) redirect("/sign-in");
  return (
    <>
      <Breadcrumbs trail={[{ label: (await getTranslations("documents"))("title") }]} />
      <DocumentsBoard />
    </>
  );
}
