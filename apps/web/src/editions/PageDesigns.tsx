"use client";

import { PAGE_TEMPLATES, TEMPLATE_WIDTH } from "@scripturetips/book/page";
import { type Design, isDesign } from "@scripturetips/designer";
import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import type { PageDesign, PageDesignInfo, Placement } from "./arrangement.ts";
import { copyForPage, type PageFormat } from "./pageDesign.ts";

/** A release with page designs, as `/api/page-designs` lists it. */
interface ReleaseDesigns {
  release: {
    id: string;
    edition: { id: string; title: string };
    version: number | null;
    name: string | null;
    label: string | null;
  };
  designs: PageDesignInfo[];
}

/** A few words that tell a design apart: its first text, or a single picture's caption. */
export function designWords(content: PageDesign): string {
  const words = isDesign(content)
    ? (content.layers.find((l) => l.type === "text")?.text ?? "")
    : content.caption;
  return words.trim().replace(/\s+/g, " ").slice(0, 40);
}

/** Names a design by its place in its release's list: "Design 2: In the beginning". */
export function useDesignName() {
  const t = useTranslations("printing.pageEditor");
  return (index: number, content: PageDesign) => {
    const words = designWords(content);
    return words
      ? t("designNamed", { number: index + 1, words })
      : t("designName", { number: index + 1 });
  };
}

/**
 * Starting a page from ScriptureTips' templates, or from one of the release's page designs, and
 * copying one in from another of the user's releases (docs/designer.md §9). Over a page with
 * anything on it, each asks first.
 */
export function PageDesigns({
  empty,
  spread,
  page,
  releaseId,
  designs,
  current,
  where,
  onApply,
  onPlace,
  onDeleteDesign,
  onCopyIn,
}: {
  /** The page has nothing on it now. */
  empty: boolean;
  /** The page is a spread: the templates, made for one page, aren't offered. */
  spread: boolean;
  page: PageFormat;
  releaseId: string;
  /** The release's page designs; null while they load. */
  designs: PageDesignInfo[] | null;
  /** The design this page places, if any. */
  current: string | null;
  /** Says where a page is: "page 12", or a page in another checkpoint. */
  where: (p: Placement) => string;
  /** A template's copy, to save as this page's design. */
  onApply: (design: Design) => void;
  /** Place a version of the release's on this page (a spread's taking the page after). */
  onPlace: (version: string, spread: boolean) => void;
  onDeleteDesign: (design: string) => void;
  /** Copy a design of another release in, placed on this page (a spread's taking the next). */
  onCopyIn: (design: string, spread: boolean) => void;
}) {
  const t = useTranslations("printing.pageEditor");
  const tp = useTranslations("printing");
  const name = useDesignName();
  const [copying, setCopying] = useState(false);

  /** Over a page with anything on it, asks first. */
  const replaceOk = async () =>
    empty ||
    confirmDialog({
      title: t("replaceTitle"),
      message: t("replaceMessage"),
      confirmLabel: t("replace"),
      cancelLabel: tp("cancel"),
      danger: true,
    });

  const remove = async (d: PageDesignInfo, label: string) => {
    const pages = d.placements.map(where);
    const sure = await confirmDialog({
      title: t("deleteDesignTitle"),
      message:
        pages.length > 0
          ? t("deleteDesignPlaced", { name: label, pages: pages.join("; ") })
          : t("deleteDesignMessage", { name: label }),
      confirmLabel: tp("delete"),
      cancelLabel: tp("cancel"),
      danger: true,
    });
    if (sure) onDeleteDesign(d.id);
  };

  return (
    <>
      <fieldset className="page-group" hidden={spread}>
        <legend>{t("templatesLegend")}</legend>
        <div className="actions">
          {PAGE_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              className="action-button secondary"
              onClick={async () => {
                if (await replaceOk())
                  onApply(copyForPage(template.design, TEMPLATE_WIDTH, page.width));
              }}
            >
              {t(`templates.${template.id}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="page-saved">
        <legend>{t("designsLegend")}</legend>
        {designs && designs.length === 0 ? <small>{t("noDesigns")}</small> : null}
        <ul>
          {(designs ?? []).map((d, index) => {
            const label = name(index, d.latest.content);
            const here = d.id === current;
            return (
              <li key={d.id}>
                <span>{label}</span>
                <small>
                  {d.spread ? `${t("designSpread")} ` : ""}
                  {here
                    ? t("designHere", { count: d.placements.length })
                    : t("designUsed", { count: d.placements.length })}
                </small>
                <div className="actions">
                  <button
                    type="button"
                    className="action-button secondary"
                    aria-label={t("placeNamed", { name: label })}
                    disabled={here}
                    onClick={async () => {
                      if (await replaceOk()) onPlace(d.latest.id, d.spread);
                    }}
                  >
                    {t("place")}
                  </button>
                  <button
                    type="button"
                    className="action-button danger"
                    aria-label={t("deleteNamed", { name: label })}
                    onClick={() => void remove(d, label)}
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
            onClick={() => setCopying(true)}
          >
            {t("copyInAdd")}
          </button>
        </div>
      </fieldset>
      {copying ? (
        <CopyInModal
          releaseId={releaseId}
          onClose={() => setCopying(false)}
          onCopy={async (id, spread) => {
            if (!(await replaceOk())) return;
            setCopying(false);
            onCopyIn(id, spread);
          }}
        />
      ) : null}
    </>
  );
}

/** The page designs of the user's other releases, to copy one in. */
function CopyInModal({
  releaseId,
  onClose,
  onCopy,
}: {
  releaseId: string;
  onClose: () => void;
  onCopy: (design: string, spread: boolean) => void;
}) {
  const t = useTranslations("printing.pageEditor");
  const tp = useTranslations("printing");
  const text = useErrorText();
  const name = useDesignName();
  const [releases, setReleases] = useState<ReleaseDesigns[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/page-designs").catch(() => null);
      if (!res?.ok) return setError(text(res ? await errorCode(res) : "unavailable"));
      const all = ((await res.json()) as { releases: ReleaseDesigns[] }).releases;
      setReleases(all.filter((r) => r.release.id !== releaseId));
    })();
  }, [releaseId, text]);
  const releaseName = (r: ReleaseDesigns["release"]) =>
    [
      r.edition.title,
      r.name ?? r.label ?? t("copyInUnnamed"),
      ...(r.version === null ? [] : [t("copyInVersion", { version: r.version })]),
    ].join(": ");
  return (
    <Modal title={t("copyInTitle")} closeLabel={tp("close")} onClose={onClose}>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : !releases ? (
        <p role="status">{t("copyInLoading")}</p>
      ) : releases.length === 0 ? (
        <p>{t("copyInNone")}</p>
      ) : (
        <div className="page-saved">
          {releases.map((r) => (
            <section key={r.release.id} aria-label={releaseName(r.release)}>
              <h3>{releaseName(r.release)}</h3>
              <ul>
                {r.designs.map((d, index) => {
                  const label = name(index, d.latest.content);
                  return (
                    <li key={d.id}>
                      <span>{label}</span>
                      <div className="actions">
                        <button
                          type="button"
                          className="action-button secondary"
                          aria-label={t("copyInNamed", { name: label })}
                          onClick={() => onCopy(d.id, d.spread)}
                        >
                          {t("copyIn")}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      <div className="actions">
        <button type="button" className="action-button secondary" onClick={onClose}>
          {tp("cancel")}
        </button>
      </div>
    </Modal>
  );
}
