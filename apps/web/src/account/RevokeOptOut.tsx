"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useHydrated } from "../hydrated.ts";

/**
 * "I changed my mind" on the opt-out page: lets the address be emailed again. A POST on purpose,
 * so a link scanner that opens the page's links can't undo the block.
 */
export function RevokeOptOut({ token }: { token: string }) {
  const t = useTranslations("emailOptOut");
  const hydrated = useHydrated();
  const [state, setState] = useState<"idle" | "busy" | "revoked" | "failed">("idle");

  const revoke = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setState("busy");
    try {
      const res = await fetch("/api/email-optout/revoke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ t: token }),
      });
      setState(res.ok ? "revoked" : "failed");
    } catch {
      setState("failed");
    }
  };

  if (state === "revoked") return <p role="status">{t("revoked")}</p>;
  return (
    <form className="account-form" onSubmit={revoke}>
      {state === "failed" && (
        <p role="alert" className="error">
          {t("revokeFailed")}
        </p>
      )}
      <button type="submit" disabled={state === "busy" || !hydrated}>
        {t("revokeButton")}
      </button>
    </form>
  );
}
