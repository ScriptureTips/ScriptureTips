"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { useHydrated } from "../hydrated.ts";

export const PDF_FILES = ["cover", "print", "read"] as const;
export type PdfName = (typeof PDF_FILES)[number];

/**
 * *Download PDF* (book-designer.md §8, §6.1): a modal with the three PDFs, *Cover*, *Print* (the
 * interior) and *Read* (for reading on a screen). `onDownload` hears which was chosen.
 */
export function DownloadModal({
  base,
  onClose,
  onDownload,
}: {
  /** Where the files are: `{base}/print.pdf` … */
  base: string;
  onClose: () => void;
  onDownload?: (file: PdfName) => void;
}) {
  const t = useTranslations("printing");
  return (
    <Modal title={t("download")} closeLabel={t("close")} onClose={onClose}>
      <div className="actions">
        {PDF_FILES.map((f) => (
          <a
            key={f}
            className="action-button"
            href={`${base}/${f}.pdf`}
            download
            onClick={() => onDownload?.(f)}
          >
            {t(`files.${f}`)}
          </a>
        ))}
      </div>
    </Modal>
  );
}

/** A published release card's download icon. */
export function DownloadButton({ base }: { base: string }) {
  const t = useTranslations("printing");
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="icon-button"
        aria-label={t("download")}
        title={t("download")}
        aria-haspopup="dialog"
        disabled={!hydrated}
        onClick={() => setOpen(true)}
      >
        <svg
          aria-hidden="true"
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M12 3v12" />
          <path d="M7 10l5 5 5-5" />
          <path d="M4 17v4h16v-4" />
        </svg>
      </button>
      {open ? (
        <DownloadModal
          base={base}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}
