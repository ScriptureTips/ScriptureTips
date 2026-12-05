"use client";

import {
  checkElementsDesign,
  type ElementsDesign,
  elementDocuments,
  PAGE_TEMPLATES,
  TEMPLATE_WIDTH,
} from "@scripturetips/book/page";
import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { copyForPage, type PageFormat } from "./pageDesign.ts";

/** A page the user saved to use again (apps/api `/api/saved-pages`): its size in mm. */
export interface SavedPage {
  id: string;
  name: string;
  width: number;
  height: number;
  design: unknown;
  createdAt: string;
  updatedAt: string;
}

/** The longest name the field takes. */
const NAME_MAX = 100;

const OWN_ERRORS = [
  "name-invalid",
  "design-invalid",
  "document-not-found",
  "saved-page-name-taken",
  "too-many-saved-pages",
] as const;

function useSavedPageError() {
  const t = useTranslations("printing.pageEditor.errors");
  const other = useErrorText();
  return useCallback(
    (code: string) => {
      const own = OWN_ERRORS.find((c) => c === code);
      return own ? t(own) : other(code);
    },
    [t, other],
  );
}

/**
 * Starting a page from ScriptureTips' templates or from a saved page, and saving the page to use
 * again (book-designer.md §3.3). Each is applied as a copy, its text sized for this page; over a
 * page with anything on it, it asks first.
 */
export function SavedPages({
  design,
  page,
  onApply,
}: {
  design: ElementsDesign;
  page: PageFormat;
  onApply: (design: ElementsDesign) => void;
}) {
  const t = useTranslations("printing.pageEditor");
  const tp = useTranslations("printing");
  const text = useSavedPageError();
  const [pages, setPages] = useState<SavedPage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The name being asked for: to save this page ("new"), or to rename a saved one.
  const [naming, setNaming] = useState<SavedPage | "new" | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/saved-pages").catch(() => null);
    if (!res?.ok) return setError(res ? await errorCode(res) : "unavailable");
    setPages(((await res.json()) as { pages: SavedPage[] }).pages);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const apply = async (from: ElementsDesign, width: number) => {
    if (
      design.elements.length > 0 &&
      !(await confirmDialog({
        title: t("replaceTitle"),
        message: t("replaceMessage"),
        confirmLabel: t("replace"),
        cancelLabel: tp("cancel"),
        danger: true,
      }))
    )
      return;
    // A saved page keeps a deleted document's ID, which an arrangement can't be saved with:
    // its frame is emptied.
    const gone = new Set<string>();
    for (const id of elementDocuments(from)) {
      const res = await fetch(`/api/documents/${id}`).catch(() => null);
      if (res?.status === 404) gone.add(id);
      else if (!res?.ok) return setError(res ? await errorCode(res) : "unavailable");
    }
    const kept: ElementsDesign = {
      elements: from.elements.map((e) =>
        e.kind === "image" && e.document && gone.has(e.document) ? { ...e, document: null } : e,
      ),
    };
    onApply(copyForPage(kept, width, page.width));
  };

  const remove = async (saved: SavedPage) => {
    const sure = await confirmDialog({
      title: t("deleteSavedTitle"),
      message: t("deleteSavedMessage", { name: saved.name }),
      confirmLabel: tp("delete"),
      cancelLabel: tp("cancel"),
      danger: true,
    });
    if (!sure) return;
    setError(null);
    const res = await fetch(`/api/saved-pages/${saved.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) setError(res ? await errorCode(res) : "unavailable");
    await load();
  };

  return (
    <>
      <fieldset className="page-group">
        <legend>{t("templatesLegend")}</legend>
        <div className="actions">
          {PAGE_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              className="action-button secondary"
              onClick={() => void apply(template.design, TEMPLATE_WIDTH)}
            >
              {t(`templates.${template.id}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="page-saved">
        <legend>{t("savedLegend")}</legend>
        {pages && pages.length === 0 ? <small>{t("noSaved")}</small> : null}
        <ul>
          {(pages ?? []).map((saved) => {
            const kept = checkElementsDesign(saved.design);
            return (
              <li key={saved.id}>
                <span>{saved.name}</span>
                <div className="actions">
                  <button
                    type="button"
                    className="action-button secondary"
                    aria-label={t("applyNamed", { name: saved.name })}
                    disabled={!kept}
                    onClick={() => {
                      if (kept) void apply(kept, saved.width);
                    }}
                  >
                    {t("apply")}
                  </button>
                  <button
                    type="button"
                    className="action-button secondary"
                    aria-label={t("renameNamed", { name: saved.name })}
                    onClick={() => setNaming(saved)}
                  >
                    {tp("rename")}
                  </button>
                  <button
                    type="button"
                    className="action-button danger"
                    aria-label={t("deleteNamed", { name: saved.name })}
                    onClick={() => void remove(saved)}
                  >
                    {tp("delete")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="list-add">
          <button
            type="button"
            className="action-button secondary"
            disabled={design.elements.length === 0}
            onClick={() => setNaming("new")}
          >
            {t("savePageAdd")}
          </button>
        </div>
      </fieldset>
      {error ? (
        <p role="alert" className="error">
          {text(error)}
        </p>
      ) : null}
      {naming ? (
        <NameModal
          saved={naming === "new" ? null : naming}
          design={design}
          page={page}
          onClose={() => setNaming(null)}
          onSaved={() => {
            setNaming(null);
            setError(null);
            void load();
          }}
        />
      ) : null}
    </>
  );
}

function NameModal({
  saved,
  design,
  page,
  onClose,
  onSaved,
}: {
  /** The saved page being renamed; null to save this page. */
  saved: SavedPage | null;
  design: ElementsDesign;
  page: PageFormat;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("printing.pageEditor");
  const tp = useTranslations("printing");
  const text = useSavedPageError();
  const [name, setName] = useState(saved?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(saved ? `/api/saved-pages/${saved.id}` : "/api/saved-pages", {
      method: saved ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        saved
          ? { name: name.trim() }
          : { name: name.trim(), width: page.width, height: page.height, design },
      ),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) onSaved();
    else setError(res ? await errorCode(res) : "unavailable");
  };
  return (
    <Modal
      title={saved ? t("renameTitle") : t("savePage")}
      closeLabel={tp("close")}
      onClose={onClose}
    >
      <form className="account-form" onSubmit={submit}>
        <label>
          <span>{t("name")}</span>
          <input
            type="text"
            maxLength={NAME_MAX}
            required
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
          />
        </label>
        {error ? (
          <p role="alert" className="error">
            {text(error)}
          </p>
        ) : null}
        <div className="actions">
          <button type="button" className="action-button secondary" onClick={onClose}>
            {tp("cancel")}
          </button>
          <button type="submit" disabled={busy || !name.trim()}>
            {tp("save")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
