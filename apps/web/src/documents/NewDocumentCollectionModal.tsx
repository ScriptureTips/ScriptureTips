"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ItemError, useItemAction } from "../annotations/itemModal.tsx";
import { Modal } from "../annotations/Modal.tsx";
import { send } from "../annotations/requests.ts";

/** Makes a document collection: its title. A title already taken is refused here, what was typed kept. */
export function NewDocumentCollectionModal({
  onClose,
  onDone,
}: {
  onClose: () => void;
  /** It was made: the page reloads its collections and says so. */
  onDone: (said: string) => Promise<void>;
}) {
  const t = useTranslations("documents");
  const [title, setTitle] = useState("");
  const { busy, error, run, answer } = useItemAction(onDone);

  return (
    <Modal title={t("newCollectionTitle")} closeLabel={t("close")} onClose={onClose}>
      <form
        className="account-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          void run(async () =>
            answer(await send("/api/document-collections", "POST", { title }), t("saved")),
          );
        }}
      >
        <label>
          <span>{t("collectionTitle")}</span>
          <input
            type="text"
            value={title}
            required
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <ItemError error={error} />
        <button type="submit" disabled={busy || !title.trim()}>
          {t("create")}
        </button>
      </form>
    </Modal>
  );
}
