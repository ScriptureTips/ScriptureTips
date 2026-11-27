import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { RevokeOptOut } from "../../account/RevokeOptOut.tsx";
import { Breadcrumbs } from "../../ui/Breadcrumbs.tsx";

// The address holds the token: keep it out of referrers and search results (next.config.ts sets
// the same as headers, with no-store).
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const API = process.env["API_URL"] ?? "http://api:3001/api";

type Result = "blocked" | "invalid" | "account" | "busy";

/** Opens the link from a sign-in email: blocks the address behind the token (apps/api/src/auth). */
async function optOut(token: string): Promise<Result> {
  try {
    const forwarded = (await headers()).get("x-forwarded-for");
    const res = await fetch(`${API}/email-optout?t=${encodeURIComponent(token)}`, {
      cache: "no-store",
      headers: forwarded ? { "x-forwarded-for": forwarded } : {},
    });
    if (res.ok) return "blocked";
    const body = (await res.json().catch(() => ({}))) as { code?: string };
    if (body.code === "invalid-token") return "invalid";
    return body.code === "account-exists" ? "account" : "busy";
  } catch {
    return "busy";
  }
}

export default async function EmailOptOut({
  searchParams,
}: {
  searchParams: Promise<{ t?: string | string[] }>;
}) {
  const t = await getTranslations("emailOptOut");
  const { t: param } = await searchParams;
  const token = typeof param === "string" ? param : "";
  const result = await optOut(token);
  const crumbs = <Breadcrumbs trail={[{ label: t("crumb") }]} />;
  if (result === "account") {
    return (
      <>
        {crumbs}
        <section className="info-page">
          <h1>{t("accountTitle")}</h1>
          <p>{t("accountWhy")}</p>
          <p>{t("accountClose")}</p>
          <p className="info-action">
            <a href="/sign-in">{t("accountSignIn")}</a>
          </p>
        </section>
      </>
    );
  }
  if (result !== "blocked") {
    return (
      <>
        {crumbs}
        <section className="info-page">
          <h1>{t("title")}</h1>
          <p role="alert">{t(result === "invalid" ? "invalid" : "busy")}</p>
        </section>
      </>
    );
  }
  return (
    <>
      {crumbs}
      <section className="info-page">
        <h1>{t("title")}</h1>
        <p>{t("what")}</p>
        <p>{t("why")}</p>
        <h2>{t("doneHeading")}</h2>
        <p>{t("done")}</p>
        <h2>{t("changedMindHeading")}</h2>
        <p>{t("changedMind")}</p>
        <RevokeOptOut token={token} />
      </section>
    </>
  );
}
