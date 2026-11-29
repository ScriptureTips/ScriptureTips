"use client";

import { alertDialog, confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { useHydrated } from "../hydrated.ts";

/** The API's limit. */
const MAX_DESCRIPTION = 500;

/**
 * The edition's *Settings* page (book-designer.md §8): a form with its name and the user's own
 * description of it, and under *Advanced settings* (closed at first) *Delete*, which asks first and
 * then goes back to *Bible printing*.
 */
export function EditionSettings({
  id,
  title,
  description,
}: {
  id: string;
  title: string;
  description: string | null;
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const hydrated = useHydrated();

  const remove = async () => {
    const sure = await confirmDialog({
      title: t("deleteTitle"),
      message: t("deleteMessage", { title }),
      confirmLabel: t("delete"),
      cancelLabel: t("cancel"),
      danger: true,
    });
    if (!sure) return;
    const res = await fetch(`/api/editions/${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) return window.location.assign("/bible-printing");
    await alertDialog({
      title: t("notDeleted"),
      message: text(res ? await errorCode(res) : "unavailable"),
      okLabel: t("close"),
    });
  };

  return (
    <div className="edition-settings">
      <NameForm
        initial={title}
        description={description ?? ""}
        submitLabel={t("save")}
        send={(name, about) =>
          fetch(`/api/editions/${id}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title: name, description: about }),
          })
        }
        done={() => window.location.reload()}
      />
      <details>
        <summary>{t("advancedSettings")}</summary>
        <p className="warning">{t("deleteWarning")}</p>
        <button
          type="button"
          className="action-button danger"
          disabled={!hydrated}
          onClick={remove}
        >
          {t("deleteEdition")}
        </button>
      </details>
    </div>
  );
}

/**
 * An edition's name, sent with `send`: the new edition's, or a new one for it. Given a
 * `description`, it's edited and sent too.
 */
export function NameForm({
  initial,
  description,
  submitLabel,
  send,
  done,
  cancel,
  intro,
}: {
  initial: string;
  description?: string;
  submitLabel: string;
  send: (name: string, description: string) => Promise<Response>;
  done: (res: Response) => void | Promise<void>;
  /** In a modal, which has *Cancel* beside the submit; on a page there's none. */
  cancel?: () => void;
  intro?: string;
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hydrated = useHydrated();
  const submit = (
    <button type="submit" className="action-button" disabled={busy || !hydrated}>
      {submitLabel}
    </button>
  );
  return (
    <form
      className="account-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const typed = new FormData(e.currentTarget);
        const name = String(typed.get("title") ?? "").trim();
        const about = String(typed.get("description") ?? "");
        setBusy(true);
        setError(null);
        const res = await send(name, about).catch(() => null);
        if (res?.ok) return done(res);
        setError(text(res ? await errorCode(res) : "unavailable"));
        setBusy(false);
      }}
    >
      {intro ? <p className="modal-intro">{intro}</p> : null}
      <label>
        <span>{t("editionName")}</span>
        <input name="title" required maxLength={80} defaultValue={initial} readOnly={!hydrated} />
      </label>
      {description === undefined ? null : (
        <label>
          <span>{t("editionDescription")}</span>
          <textarea
            name="description"
            rows={5}
            maxLength={MAX_DESCRIPTION}
            defaultValue={description}
            readOnly={!hydrated}
          />
        </label>
      )}
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      {cancel ? (
        <div className="actions">
          <button type="button" className="action-button secondary" onClick={cancel}>
            {t("cancel")}
          </button>
          {submit}
        </div>
      ) : (
        submit
      )}
    </form>
  );
}
