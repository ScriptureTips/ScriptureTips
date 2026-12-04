"use client";

import { alertDialog, confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { useHydrated } from "../hydrated.ts";
import { HelpTip } from "../ui/HelpTip.tsx";
import { releaseHref } from "./hrefs.ts";

/**
 * What's done to a release in its editor (book-designer.md §8): *Rename* (the edition's name,
 * which all its releases share, and the release's own), *Make a copy* (a new draft with its
 * content and settings) and *Delete*, after asking (a published release's PDFs go with it, and
 * the edition with its last release). A published release is locked: it isn't renamed.
 */
export function ReleaseActions({
  id,
  edition,
  title,
  label,
  published,
  last,
}: {
  id: string;
  /** Its edition's ID. */
  edition: string;
  /** Its edition's name. */
  title: string;
  /** Its own name, if it has one. */
  label: string | null;
  published: boolean;
  /** It's the edition's only release. */
  last: boolean;
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const hydrated = useHydrated();
  const [open, setOpen] = useState<"rename" | "copy" | null>(null);
  const remove = async () => {
    const sure = await confirmDialog({
      title: t("deleteReleaseTitle"),
      message: [
        published ? t("deletePublishedMessage") : t("deleteDraftMessage"),
        last ? t("deleteLastMessage", { title }) : null,
      ]
        .filter(Boolean)
        .join(" "),
      confirmLabel: t("delete"),
      cancelLabel: t("cancel"),
      danger: true,
    });
    if (!sure) return;
    const res = await fetch(`/api/releases/${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) return window.location.assign("/bible-printing");
    await alertDialog({
      title: t("draftNotDeleted"),
      message: text(res ? await errorCode(res) : "unavailable"),
      okLabel: t("close"),
    });
  };
  return (
    <div className="release-actions">
      {published ? null : (
        <button
          type="button"
          className="action-button secondary"
          aria-haspopup="dialog"
          disabled={!hydrated}
          onClick={() => setOpen("rename")}
        >
          {t("rename")}
        </button>
      )}
      <button
        type="button"
        className="action-button secondary"
        aria-haspopup="dialog"
        disabled={!hydrated}
        onClick={() => setOpen("copy")}
      >
        {t("makeCopy")}
      </button>
      <button type="button" className="action-button danger" disabled={!hydrated} onClick={remove}>
        {t("deleteRelease")}
      </button>
      {open === "rename" ? (
        <Modal title={t("renameTitle")} closeLabel={t("close")} onClose={() => setOpen(null)}>
          <NamesForm
            submitLabel={t("save")}
            cancel={() => setOpen(null)}
            send={(form) =>
              fetch(`/api/releases/${id}`, {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  title: String(form.get("title") ?? "").trim(),
                  name: String(form.get("name") ?? "").trim() || null,
                }),
              })
            }
            done={async () => window.location.reload()}
          >
            <label>
              <span>{t("editionName")}</span>
              <input name="title" required maxLength={80} defaultValue={title} />
            </label>
            <ReleaseName initial={label ?? ""} required={false} />
          </NamesForm>
        </Modal>
      ) : null}
      {open === "copy" ? (
        <Modal title={t("makeCopy")} closeLabel={t("close")} onClose={() => setOpen(null)}>
          <NamesForm
            intro={t("copyIntro")}
            submitLabel={t("create")}
            waiting={t("copyingRelease")}
            cancel={() => setOpen(null)}
            send={(form) =>
              fetch(`/api/releases/${id}/copy`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name: String(form.get("name") ?? "").trim() }),
              })
            }
            done={async (res) => {
              const { release } = (await res.json()) as { release: { id: string } };
              window.location.assign(releaseHref(edition, release.id));
            }}
          >
            <ReleaseName initial="" required />
          </NamesForm>
        </Modal>
      ) : null}
    </div>
  );
}

/** The release's own name, with what it's for. */
function ReleaseName({ initial, required }: { initial: string; required: boolean }) {
  const t = useTranslations("printing");
  const nameId = useId();
  return (
    <div className="field">
      <span className="field-label">
        <label htmlFor={nameId}>{t("releaseName")}</label>
        <HelpTip label={t("releaseNameHelpLabel")}>{t("releaseNameHelp")}</HelpTip>
      </span>
      <input id={nameId} name="name" required={required} maxLength={80} defaultValue={initial} />
    </div>
  );
}

/** A modal's form of names, sent with `send`; the refusal is said in it. */
function NamesForm({
  intro,
  submitLabel,
  waiting,
  send,
  done,
  cancel,
  children,
}: {
  intro?: string;
  submitLabel: string;
  /** Said while it's sent, if that takes a while. */
  waiting?: string;
  send: (form: FormData) => Promise<Response>;
  done: (res: Response) => Promise<void>;
  cancel: () => void;
  children: ReactNode;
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
        setBusy(true);
        setError(null);
        const res = await send(new FormData(e.currentTarget)).catch(() => null);
        if (res?.ok) return done(res);
        setError(text(res ? await errorCode(res) : "unavailable"));
        setBusy(false);
      }}
    >
      {intro ? <p className="modal-intro">{intro}</p> : null}
      {children}
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      {busy && waiting ? (
        <div role="status" className="build-wait">
          <span className="spinner" aria-hidden="true" />
          <p>{waiting}</p>
        </div>
      ) : null}
      <div className="actions">
        <button type="button" className="action-button secondary" disabled={busy} onClick={cancel}>
          {t("cancel")}
        </button>
        <button type="submit" className="action-button" disabled={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
