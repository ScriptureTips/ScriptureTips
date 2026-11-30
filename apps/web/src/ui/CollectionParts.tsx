"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

/*
 * The parts the annotations page and the documents page share in their collections' boxes: the
 * trash and pencil icons, and a collection's name edited where it stands.
 */

/** A wastebasket, drawn in the text's color. */
export function TrashIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v4.5M9.2 6.5v4.5" />
    </svg>
  );
}

/** A pencil, drawn in the text's color. */
export function PencilIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M11 2.5 13.5 5 5.5 13l-3.2.7.7-3.2zM9.5 4 12 6.5" />
    </svg>
  );
}

/**
 * A collection's name being edited where it stands: Enter or leaving the field saves it, Escape
 * keeps the old one. A name that couldn't be saved stays in the field.
 */
export function NameEditor({
  title,
  onRename,
  onClose,
}: {
  title: string;
  onRename: (title: string) => Promise<boolean>;
  /** Done with: `byKey` when focus should go back to the pencil. */
  onClose: (byKey: boolean) => void;
}) {
  const t = useTranslations("annotations");
  const [name, setName] = useState(title);
  const field = useRef<HTMLInputElement>(null);
  // Saving or closed: leaving the field then does nothing more.
  const busy = useRef(false);

  useEffect(() => {
    field.current?.select();
  }, []);

  const finish = async (byKey: boolean) => {
    if (busy.current) return;
    busy.current = true;
    const next = name.trim();
    if (!next || next === title || (await onRename(next))) onClose(byKey);
    else busy.current = false;
  };

  return (
    <form
      className="annotation-box-rename"
      onSubmit={(e) => {
        e.preventDefault();
        void finish(true);
      }}
    >
      <input
        ref={field}
        type="text"
        aria-label={t("collectionTitle")}
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void finish(false)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          busy.current = true;
          onClose(true);
        }}
      />
    </form>
  );
}
