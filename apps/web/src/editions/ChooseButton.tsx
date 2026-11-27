"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { useHydrated } from "../hydrated.ts";
import { NameForm } from "./EditionSettings.tsx";

/**
 * A compilation card's *Select* on *Choose compilation*: the new edition modal, which names it
 * and opens its editor (at *Annotations*, as a new edition opens).
 */
export function ChooseButton({ slug, title }: { slug: string; title: string }) {
  const t = useTranslations("printing");
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="action-button"
        aria-haspopup="dialog"
        disabled={!hydrated}
        onClick={() => setOpen(true)}
      >
        {t("select")}
      </button>
      {open ? (
        <Modal title={t("newEdition")} closeLabel={t("close")} onClose={() => setOpen(false)}>
          <NameForm
            intro={t("newEditionOf", { title })}
            initial=""
            submitLabel={t("create")}
            send={(name) =>
              fetch("/api/editions", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ compilation: slug, title: name }),
              })
            }
            done={async (res) => {
              const { edition } = (await res.json()) as { edition: { id: string } };
              window.location.assign(`/bible-printing/${edition.id}/annotations`);
            }}
            cancel={() => setOpen(false)}
          />
        </Modal>
      ) : null}
    </>
  );
}
