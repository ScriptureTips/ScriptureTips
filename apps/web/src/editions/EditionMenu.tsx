"use client";

import { alertDialog, confirmDialog } from "@scripturetips/dialogs";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef } from "react";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { BurgerMenu } from "../ui/BurgerMenu.tsx";

/**
 * The edition page's ☰: *Build Release*, which opens the page of a new release, and *Delete*,
 * which asks first, then goes back to the list of editions.
 */
export function EditionMenu({ slug, id, title }: { slug: string; id: string; title: string }) {
  const t = useTranslations("printing");
  const tp = useTranslations("pdfBuilds");
  const text = useErrorText();
  const toggle = useRef<HTMLButtonElement>(null);
  const router = useRouter();

  const remove = async () => {
    const sure = await confirmDialog({
      title: tp("deleteEditionTitle"),
      message: tp("deleteEditionMessage", { title }),
      confirmLabel: tp("deleteEdition"),
      cancelLabel: tp("cancel"),
      danger: true,
    });
    if (sure) {
      const res = await fetch(`/api/compilations/${slug}/editions/${id}`, {
        method: "DELETE",
      }).catch(() => null);
      if (res?.ok) return window.location.assign("/bible-printing");
      await alertDialog({
        title: t("notDeleted"),
        message: text(res ? await errorCode(res) : "unavailable"),
        okLabel: t("close"),
      });
    }
    // The menu item that asked is gone, so the focus goes back to the ☰.
    toggle.current?.focus();
  };

  return (
    <BurgerMenu
      label={t("menu")}
      toggle={toggle}
      items={[
        {
          label: t("buildRelease"),
          onChoose: () => router.push(`/bible-printing/${id}/releases/new`),
        },
        { label: tp("deleteEdition"), danger: true, onChoose: remove },
      ]}
    />
  );
}
