"use client";

import { checkElementsDesign, type ElementsDesign } from "@scripturetips/book/page";
import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { docName } from "../documents/documents.ts";
import { useMediaQuery } from "../useMediaQuery.ts";
import type { PageDesign } from "./arrangement.ts";
import type { MeasureUnit } from "./measure.tsx";
import { PageCanvas } from "./PageCanvas.tsx";
import { PageControls } from "./PageControls.tsx";
import { asElements, type PageFormat, sameDesign, withoutElement } from "./pageDesign.ts";
import { SavedPages } from "./SavedPages.tsx";
import { useDocuments } from "./useDocuments.ts";

/**
 * The design of one picture page (book-designer.md §3.2, §3.3, §6.6): the page itself in the
 * build editor's main column, and its controls in the toolbox's *Image* panel. Under 72rem, where
 * the tools open in modals over the page, the controls are under the page instead.
 *
 * A page designed with a single document opens as the same elements, and stays stored as it was
 * until something changes.
 */
export function PageEditor({
  design,
  format,
  inner,
  number,
  unit,
  slot,
  error,
  onSave,
  onBack,
}: {
  /** As stored; undefined for a page with none. */
  design: PageDesign | undefined;
  format: PageFormat;
  /** The inside margin as printed. */
  inner: number;
  /** The page's place in the book, from 1: odd ones are right-hand. */
  number: number;
  unit: MeasureUnit;
  /** The toolbox's *Image* panel. */
  slot: HTMLElement | null;
  error: string | null;
  /** Save the page's design; null leaves it blank. */
  onSave: (design: ElementsDesign | null) => void;
  onBack: () => void;
}) {
  const t = useTranslations("printing.pageEditor");
  const tp = useTranslations("printing");
  const narrow = useMediaQuery("(max-width: 72rem)");
  const stored = useMemo(
    () => asElements(design, format, inner, number % 2 === 1),
    [design, format, inner, number],
  );
  // What's shown but not yet saved: a drag, typing, a slider on its way.
  const [draft, setDraft] = useState<ElementsDesign | null>(null);
  const shown = draft ?? stored;
  const [selected, setSelected] = useState<string | null>(null);
  const docs = useDocuments(
    shown.elements.flatMap((e) => (e.kind === "image" && e.document ? [e.document] : [])),
  );

  const names: Record<string, string> = {};
  const counts = { image: 0, text: 0 };
  for (const e of shown.elements) {
    const n = ++counts[e.kind];
    const doc = e.kind === "image" && e.document ? docs[e.document] : null;
    const words =
      e.kind === "text" ? e.text.trim().replace(/\s+/g, " ").slice(0, 40) : doc ? docName(doc) : "";
    names[e.id] = t(e.kind === "image" ? "pictureName" : "textName", { number: n, words });
  }

  const commit = (next: ElementsDesign) => {
    setDraft(null);
    if (sameDesign(next, stored)) return;
    const checked = checkElementsDesign(next);
    if (checked) onSave(checked.elements.length > 0 ? checked : null);
  };
  // Whatever is still only previewed is saved before the choice moves on: the field it was being
  // typed in goes away without a blur.
  const select = (id: string | null) => {
    if (draft) commit(draft);
    setSelected(id);
  };
  const remove = async (id: string) => {
    const sure = await confirmDialog({
      title: t("deleteTitle"),
      message: t("deleteMessage", { name: names[id] ?? "" }),
      confirmLabel: t("delete"),
      cancelLabel: tp("cancel"),
      danger: true,
    });
    if (!sure) return;
    setSelected(null);
    commit(withoutElement(shown, id));
  };

  const controls = (
    <div className="arrange-design account-form">
      <h3>{tp("designHeading")}</h3>
      <PageControls
        design={shown}
        page={format}
        unit={unit}
        docs={docs}
        names={names}
        selected={selected}
        onSelect={select}
        onPreview={setDraft}
        onCommit={commit}
        onDelete={(id) => void remove(id)}
      />
      <SavedPages
        design={shown}
        page={format}
        onApply={(next) => {
          setSelected(null);
          commit(next);
        }}
      />
    </div>
  );

  return (
    <div className="page-editor">
      <div className="flip-bar">
        <button
          type="button"
          className="action-button secondary"
          onClick={() => {
            if (draft) commit(draft);
            onBack();
          }}
        >
          {t("back")}
        </button>
        <strong>{tp("designPage", { number })}</strong>
      </div>
      <PageCanvas
        design={shown}
        page={format}
        selected={selected}
        names={names}
        onSelect={select}
        onPreview={setDraft}
        onCommit={commit}
        onDelete={(id) => void remove(id)}
      />
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      {narrow ? controls : null}
      {slot
        ? createPortal(
            narrow ? <p className="arrange-design-hint">{t("below")}</p> : controls,
            slot,
          )
        : null}
    </div>
  );
}
