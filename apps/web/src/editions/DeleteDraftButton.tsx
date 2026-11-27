"use client";

import { alertDialog, confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { useHydrated } from "../hydrated.ts";

/** A draft release card's trash icon: deletes it, with its checkpoints and PDFs, after asking. */
export function DeleteDraftButton({ id }: { id: string }) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const hydrated = useHydrated();
  const remove = async () => {
    const sure = await confirmDialog({
      title: t("deleteDraftTitle"),
      message: t("deleteDraftMessage"),
      confirmLabel: t("delete"),
      cancelLabel: t("cancel"),
      danger: true,
    });
    if (!sure) return;
    const res = await fetch(`/api/releases/${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) return window.location.reload();
    await alertDialog({
      title: t("draftNotDeleted"),
      message: text(res ? await errorCode(res) : "unavailable"),
      okLabel: t("close"),
    });
  };
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={t("deleteDraft")}
      title={t("deleteDraft")}
      disabled={!hydrated}
      onClick={remove}
    >
      <svg
        aria-hidden="true"
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M4 7h16" />
        <path d="M9 7V4h6v3" />
        <path d="M6 7l1 13h10l1-13" />
      </svg>
    </button>
  );
}
