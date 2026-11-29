"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { useHydrated } from "../hydrated.ts";

/**
 * A card on *Bible printing* (*Get started*, or the **+** after the editions) that opens
 * *Choose compilation* in a modal; `choices` is its content (`ChooseCompilation`), and a card's
 * *Select* opens the new edition modal over it.
 */
export function ChooseModal({
  className,
  label,
  children,
  choices,
}: {
  className: string;
  /** The card's name, when its content doesn't give one (the **+**). */
  label?: string;
  children: ReactNode;
  choices: ReactNode;
}) {
  const t = useTranslations("printing");
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        disabled={!hydrated}
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {open ? (
        <Modal title={t("chooseTitle")} closeLabel={t("close")} wide onClose={() => setOpen(false)}>
          {choices}
        </Modal>
      ) : null}
    </>
  );
}
