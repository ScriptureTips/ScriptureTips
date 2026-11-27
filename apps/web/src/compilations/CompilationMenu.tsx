"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { BurgerMenu } from "../ui/BurgerMenu.tsx";
import { CompilationSettingsForm, DeleteCompilationForm } from "./forms.tsx";

/**
 * The compilation editor's ☰, at the right end of its section tabs: *Compilation settings* (its
 * title and abbreviation) and *Delete*, each opening a modal.
 */
export function CompilationMenu({
  slug,
  title,
  abbreviation,
}: {
  slug: string;
  title: string;
  abbreviation: string;
}) {
  const t = useTranslations("compilations");
  const [modal, setModal] = useState<"settings" | "delete" | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  // The menu item that opened the modal is gone, so the focus goes back to the ☰: once the modal
  // has left the page, since while it's open (as it is just after a save) nothing outside it can
  // take the focus.
  const returnFocus = useRef(false);
  const closed = () => {
    returnFocus.current = true;
    setModal(null);
  };
  useEffect(() => {
    if (modal || !returnFocus.current) return;
    returnFocus.current = false;
    toggle.current?.focus();
  }, [modal]);

  return (
    <>
      <BurgerMenu
        label={t("menu")}
        toggle={toggle}
        items={[
          { label: t("settings"), onChoose: () => setModal("settings") },
          { label: t("deleteButton"), danger: true, onChoose: () => setModal("delete") },
        ]}
      />
      {modal === "settings" ? (
        <Modal title={t("settings")} closeLabel={t("close")} onClose={closed}>
          <CompilationSettingsForm
            slug={slug}
            title={title}
            abbreviation={abbreviation}
            onSaved={closed}
          />
        </Modal>
      ) : null}
      {modal === "delete" ? (
        <Modal title={t("deleteTitle")} closeLabel={t("close")} onClose={closed}>
          <DeleteCompilationForm slug={slug} title={title} />
        </Modal>
      ) : null}
    </>
  );
}
