"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { useHydrated } from "../hydrated.ts";
import type { LayoutOptions } from "./api.ts";
import { NewEditionForm } from "./EditionForm.tsx";
import type { MeasureUnit } from "./measure.tsx";

/**
 * A compilation card's *Select* on *Choose compilation*: the new edition modal, which names it,
 * chooses its paper size, and opens its first release's build editor.
 */
export function ChooseButton({
  slug,
  title,
  options,
  unit,
}: {
  slug: string;
  title: string;
  options: LayoutOptions;
  unit: MeasureUnit;
}) {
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
          <NewEditionForm
            compilation={slug}
            title={title}
            options={options}
            unit={unit}
            cancel={() => setOpen(false)}
          />
        </Modal>
      ) : null}
    </>
  );
}
