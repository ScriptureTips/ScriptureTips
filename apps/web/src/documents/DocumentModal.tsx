"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { ItemError, useItemAction } from "../annotations/itemModal.tsx";
import { Modal } from "../annotations/Modal.tsx";
import { send } from "../annotations/requests.ts";
import { LocalDate } from "../dates.tsx";
import { type Doc, docName, fileSize, type PageSize, RIGHTS, type Rights } from "./documents.ts";
import { useSizes } from "./sizes.ts";
import { Thumbnail } from "./Thumbnail.tsx";

/**
 * A document opened from its line (domain-model §8.1): its thumbnail and its file's metadata, a
 * download of the file, and its title, caption, rights status, license and credit line to change.
 * One of ScriptureTips' library shows its terms and changes nothing.
 */
export function DocumentModal({
  doc,
  onClose,
  onDone,
}: {
  doc: Doc;
  onClose: () => void;
  /** It was saved: the page reloads its lists and says so. */
  onDone: (said: string) => Promise<void>;
}) {
  const t = useTranslations("documents");
  const locale = useLocale();
  const [title, setTitle] = useState(doc.title ?? "");
  const [caption, setCaption] = useState(doc.caption ?? "");
  const [rights, setRights] = useState<Rights | "">(doc.rights ?? "");
  const [license, setLicense] = useState(doc.license ?? "");
  const [credit, setCredit] = useState(doc.credit ?? "");
  const { busy, error, run, answer } = useItemAction(onDone);
  const f = doc.file;
  const sizes = useSizes();

  return (
    <Modal title={docName(doc)} closeLabel={t("close")} onClose={onClose}>
      <div className="document-summary">
        <Thumbnail doc={doc} large />
        <dl className="document-facts">
          <dt>{t("fileName")}</dt>
          <dd>{f.name}</dd>
          <dt>{t("type")}</dt>
          <dd>{t(`types.${f.type}`)}</dd>
          <dt>{t("size")}</dt>
          <dd>{fileSize(f.size, locale)}</dd>
          <dt>{t("uploadedOn")}</dt>
          <dd>
            <LocalDate at={f.uploadedAt} />
          </dd>
          <dt>{t("pages")}</dt>
          <dd>{f.pages ?? (f.status === "pending" ? t("reading") : "—")}</dd>
          {f.pageSizes && f.pageSizes.length > 0 ? (
            <>
              <dt>{f.pageSizes.length > 1 ? t("pageSizes") : t("pageSize")}</dt>
              <dd>
                {f.pageSizes.length > 1 ? (
                  <ul className="document-sizes">
                    {f.pageSizes.map((s) => (
                      <li key={`${s.width}x${s.height}`}>
                        {t("sizePages", { size: sizes.full(s), count: s.pages })}
                      </li>
                    ))}
                  </ul>
                ) : (
                  sizes.full(f.pageSizes[0] as PageSize)
                )}
              </dd>
            </>
          ) : null}
          {f.printSize ? (
            <>
              <dt>{t("printSize")}</dt>
              <dd>{sizes.short(doc)}</dd>
            </>
          ) : null}
          {f.width && f.height ? (
            <>
              <dt>{t("pixels")}</dt>
              <dd>{t("pixelSize", { width: f.width, height: f.height })}</dd>
              <dt>{t("colorProfile")}</dt>
              <dd>{f.colorProfile ? t("yes") : t("no")}</dd>
            </>
          ) : null}
          {f.status === "unreadable" ? (
            <>
              <dt>{t("status")}</dt>
              <dd className="error">{t(`unreadable.${f.reason ?? "damaged"}`)}</dd>
            </>
          ) : null}
        </dl>
      </div>
      <p className="document-download">
        <a href={`/api/documents/${doc.id}/file`} download={f.name}>
          {t("download")}
        </a>
      </p>
      {doc.library ? (
        <dl className="document-facts">
          {doc.rights ? (
            <>
              <dt>{t("rights")}</dt>
              <dd>{t(`rightsOptions.${doc.rights}`)}</dd>
            </>
          ) : null}
          {doc.license ? (
            <>
              <dt>{t("license")}</dt>
              <dd>{doc.license}</dd>
            </>
          ) : null}
          {doc.credit ? (
            <>
              <dt>{t("credit")}</dt>
              <dd>
                {doc.credit}
                <small> {t("creditPrinted")}</small>
              </dd>
            </>
          ) : null}
        </dl>
      ) : (
        <form
          className="account-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () =>
              answer(
                await send(`/api/documents/${doc.id}`, "PATCH", {
                  title,
                  caption,
                  rights: rights || null,
                  license: rights === "licensed" ? license : null,
                  credit,
                }),
                t("saved"),
              ),
            );
          }}
        >
          <label>
            <span>{t("titleField")}</span>
            <input
              type="text"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
            />
            <small>{t("titleHint")}</small>
          </label>
          <label>
            <span>{t("caption")}</span>
            <textarea
              value={caption}
              rows={3}
              maxLength={1000}
              onChange={(e) => setCaption(e.target.value)}
            />
          </label>
          <label>
            <span>{t("rights")}</span>
            <select value={rights} onChange={(e) => setRights(e.target.value as Rights | "")}>
              <option value="">{t("rightsUnset")}</option>
              {RIGHTS.map((r) => (
                <option key={r} value={r}>
                  {t(`rightsOptions.${r}`)}
                </option>
              ))}
            </select>
            <small>{t("rightsHint")}</small>
          </label>
          {rights === "licensed" ? (
            <label>
              <span>{t("license")}</span>
              <input
                type="text"
                value={license}
                maxLength={200}
                onChange={(e) => setLicense(e.target.value)}
              />
              <small>{t("licenseHint")}</small>
            </label>
          ) : null}
          <label>
            <span>{t("credit")}</span>
            <input
              type="text"
              value={credit}
              maxLength={300}
              onChange={(e) => setCredit(e.target.value)}
            />
          </label>
          <ItemError error={error} />
          <div className="actions">
            <button type="submit" disabled={busy}>
              {t("save")}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
