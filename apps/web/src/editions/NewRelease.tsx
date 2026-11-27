"use client";

import { alertDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { errorCode, useErrorText } from "../compilations/errors.ts";

/**
 * A new release (book-designer.md §8): made at once, with nothing asked first. The editor waits,
 * saying the edition is being copied, then opens; if the release is refused (a license that
 * doesn't allow a text, say), the user is told why and goes back to *Publications*.
 */
export function NewRelease({ edition, back }: { edition: string; back: string }) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const asked = useRef(false);
  useEffect(() => {
    // Once, though development mounts it twice.
    if (asked.current) return;
    asked.current = true;
    (async () => {
      const res = await fetch(`/api/editions/${edition}/releases`, { method: "POST" }).catch(
        () => null,
      );
      if (res?.ok) {
        const { release } = (await res.json()) as { release: { id: string } };
        return window.location.replace(`${back}/${release.id}`);
      }
      await alertDialog({
        title: t("refusedTitle"),
        message: text(res ? await errorCode(res) : "unavailable"),
        okLabel: t("backToReleases"),
      });
      window.location.replace(back);
    })();
  }, [edition, back, t, text]);
  return (
    <div role="status" className="build-wait">
      <span className="spinner" aria-hidden="true" />
      <p>{t("copying")}</p>
    </div>
  );
}
