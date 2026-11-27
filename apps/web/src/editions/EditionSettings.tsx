"use client";

import { alertDialog, confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { DropMenu } from "../ui/DropMenu.tsx";

/**
 * The edition editor's cog, at the bottom of its column (book-designer.md §8): *Rename*, in a
 * modal, and *Delete*, which asks first and then goes back to *Bible printing*.
 */
export function EditionSettings({ id, title }: { id: string; title: string }) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const toggle = useRef<HTMLButtonElement>(null);
  const [renaming, setRenaming] = useState(false);

  const remove = async () => {
    const sure = await confirmDialog({
      title: t("deleteTitle"),
      message: t("deleteMessage", { title }),
      confirmLabel: t("delete"),
      cancelLabel: t("cancel"),
      danger: true,
    });
    if (sure) {
      const res = await fetch(`/api/editions/${id}`, { method: "DELETE" }).catch(() => null);
      if (res?.ok) return window.location.assign("/bible-printing");
      await alertDialog({
        title: t("notDeleted"),
        message: text(res ? await errorCode(res) : "unavailable"),
        okLabel: t("close"),
      });
    }
    toggle.current?.focus();
  };

  return (
    <div className="edition-settings">
      <DropMenu
        label={t("settings")}
        toggle={toggle}
        toggleClassName="edition-cog"
        className="edition-cog-menu"
        icon={
          <svg
            aria-hidden="true"
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14.1 3h-4.2l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2l.4 2.6h4.2l.4-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z" />
          </svg>
        }
        items={[
          { label: t("rename"), onChoose: () => setRenaming(true) },
          { label: t("delete"), danger: true, onChoose: remove },
        ]}
      />
      {renaming ? (
        <Modal
          title={t("renameTitle")}
          closeLabel={t("close")}
          onClose={() => {
            setRenaming(false);
            toggle.current?.focus();
          }}
        >
          <NameForm
            initial={title}
            submitLabel={t("save")}
            send={(name) =>
              fetch(`/api/editions/${id}`, {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ title: name }),
              })
            }
            done={() => window.location.reload()}
            cancel={() => setRenaming(false)}
          />
        </Modal>
      ) : null}
    </div>
  );
}

/** An edition's name, sent with `send`: the new edition's, or a new one for it. */
export function NameForm({
  initial,
  submitLabel,
  send,
  done,
  cancel,
  intro,
}: {
  initial: string;
  submitLabel: string;
  send: (name: string) => Promise<Response>;
  done: (res: Response) => void | Promise<void>;
  cancel: () => void;
  intro?: string;
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="account-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get("title") ?? "").trim();
        setBusy(true);
        setError(null);
        const res = await send(name).catch(() => null);
        if (res?.ok) return done(res);
        setError(text(res ? await errorCode(res) : "unavailable"));
        setBusy(false);
      }}
    >
      {intro ? <p>{intro}</p> : null}
      <label>
        <span>{t("editionName")}</span>
        <input name="title" required maxLength={80} defaultValue={initial} />
      </label>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      <div className="actions">
        <button type="button" className="action-button secondary" onClick={cancel}>
          {t("cancel")}
        </button>
        <button type="submit" className="action-button" disabled={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
