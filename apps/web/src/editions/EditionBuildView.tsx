"use client";

import { confirmDialog } from "@scripturetips/dialogs";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { LayoutOptions, PdfBuild } from "../compilations/api.ts";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { LocalDateTime } from "../dates.tsx";
import { useHydrated } from "../hydrated.ts";
import { BuildDownloads } from "./BuildDownloads.tsx";
import { BuildSettingsForm } from "./BuildSettingsForm.tsx";
import { BuildSettingsList } from "./BuildSettingsList.tsx";
import { buildLabel, POLL_MS, pending, printable } from "./builds.ts";

/**
 * One build of a release (book-designer.md §8, `EditionBuild`). A draft has its layout to change,
 * *Build PDF* while it has no PDF of the saved settings, and *Publish* once it has one. A
 * published build is locked, under its number (R1E2): its settings are only read, and its PDF is
 * built again only if it's no longer stored. Both have the book and cover to download, and
 * *Delete* at the bottom.
 */
export function EditionBuildView({
  slug,
  releaseUrl,
  buildsUrl,
  releaseNumber,
  initial,
  options,
}: {
  slug: string;
  /** The release's page, where deleting this build leads. */
  releaseUrl: string;
  /** Where the release's builds are asked for. */
  buildsUrl: string;
  releaseNumber: number;
  initial: PdfBuild;
  options: LayoutOptions;
}) {
  const t = useTranslations("editionBuild");
  const tp = useTranslations("pdfBuilds");
  const text = useErrorText();
  const router = useRouter();
  const hydrated = useHydrated();
  const [build, setBuild] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Changes typed since the last save, and a save on its way.
  const [unsaved, setUnsaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const waiting = pending(build);
  const url = `/api/compilations/${slug}/pdf-builds/${build.id}`;
  const label = build.number === null ? null : buildLabel(releaseNumber, build.number);
  const draft = !build.publishedAt;
  /** The PDF of the saved settings is there. */
  const current = printable(build) && !build.outdated;

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(buildsUrl);
        if (!res.ok) return;
        const { builds } = (await res.json()) as { builds: PdfBuild[] };
        const now = builds.find((b) => b.id === initial.id);
        if (now) setBuild(now);
        // Deleted from another page.
        else window.location.assign(releaseUrl);
      } catch {
        // Asked again at the next tick.
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, buildsUrl, releaseUrl, initial.id]);

  /** Sends a request about this build; its answer, or null after showing what's wrong. */
  const send = async (path: string, method: "POST" | "DELETE") => {
    setBusy(true);
    setError(null);
    const res = await fetch(`${url}${path}`, { method }).catch(() => null);
    if (res?.ok) return res;
    setError(res ? await errorCode(res) : "unavailable");
    setBusy(false);
    return null;
  };

  const change = async (path: "/build" | "/publish") => {
    const res = await send(path, "POST");
    if (!res) return;
    setBuild(((await res.json()) as { build: PdfBuild }).build);
    setBusy(false);
    // The page's trail names a published build by its number.
    if (path === "/publish") router.refresh();
  };

  const publish = async () => {
    const sure = await confirmDialog({
      title: t("publishTitle"),
      message: t("publishMessage"),
      confirmLabel: t("publish"),
      cancelLabel: t("cancel"),
    });
    if (sure) await change("/publish");
  };

  const remove = async () => {
    const sure = await confirmDialog({
      title: t("deleteTitle"),
      message: label ? t("deletePublishedMessage", { label }) : t("deleteMessage"),
      confirmLabel: t("delete"),
      cancelLabel: t("cancel"),
      danger: true,
    });
    if (sure && (await send("", "DELETE"))) window.location.assign(releaseUrl);
  };

  const disabled = busy || !hydrated;

  /** How the PDF stands, and its files. */
  const pdf = (
    <>
      {build.status === "unbuilt" ? <p>{t("unbuilt")}</p> : null}
      {waiting ? (
        <p role="status">
          {tp(build.status === "building" ? "building" : "queued")} {t("wait")}
        </p>
      ) : null}
      {build.status === "failed" ? <p className="error">{t("failed")}</p> : null}
      {build.status === "done" ? (
        <p>{tp("done", { pages: build.pages ?? 0, spine: build.spine ?? 0 })}</p>
      ) : null}
      {build.status === "done" && !printable(build) ? (
        <p className="warning">{t("missing")}</p>
      ) : null}
      {!waiting && build.outdated ? <p className="warning">{t("outdated")}</p> : null}
      <BuildDownloads slug={slug} build={build} />
    </>
  );
  const failure = error ? (
    <p role="alert" className="error">
      {text(error)}
    </p>
  ) : null;

  return (
    <div className="edition-build">
      <h1>{label ?? t("draft")}</h1>
      <p>{t.rich("added", { date: () => <LocalDateTime at={build.requestedAt} /> })}</p>
      {build.publishedAt ? (
        <p>
          {t.rich("publishedOn", {
            date: () => <LocalDateTime at={build.publishedAt as string} />,
          })}
        </p>
      ) : null}

      {draft && build.settings ? (
        <>
          <h2 id="build-settings-title">{t("settings")}</h2>
          <BuildSettingsForm
            url={url}
            settings={build.settings}
            options={options}
            locked={waiting}
            onChange={() => setUnsaved(true)}
            onSaving={(now) => {
              setSaving(now);
              // What's typed from here on isn't in this save.
              if (now) setUnsaved(false);
            }}
            onSaved={(saved) => {
              setBuild(saved);
              setError(null);
            }}
          />
          <section className="build-pdf" aria-labelledby="build-pdf-title">
            <h2 id="build-pdf-title">{t("pdf")}</h2>
            {pdf}
            <p className="build-actions">
              <button
                type="button"
                className="action-button"
                disabled={disabled || waiting || current || unsaved || saving}
                onClick={() => change("/build")}
              >
                {t("build")}
              </button>
              {unsaved ? <small>{t("saveFirst")}</small> : null}
              {!unsaved && current ? <small>{t("current")}</small> : null}
            </p>
            {build.status === "done" && current ? (
              <p className="build-actions">
                <button
                  type="button"
                  className="action-button"
                  disabled={disabled || unsaved || saving}
                  onClick={publish}
                >
                  {t("publish")}
                </button>
                <small>{t("publishHelp")}</small>
              </p>
            ) : null}
            {failure}
          </section>
        </>
      ) : (
        <>
          {pdf}
          {!waiting && !printable(build) ? (
            <p className="build-actions">
              <button
                type="button"
                className="action-button"
                disabled={disabled}
                onClick={() => change("/build")}
              >
                {t("again")}
              </button>
            </p>
          ) : null}
          {failure}
          <BuildSettingsList build={build} presets={options.presets} />
        </>
      )}

      <p className="build-actions build-delete">
        <button
          type="button"
          className="action-button danger"
          disabled={disabled || waiting}
          onClick={remove}
        >
          {t("delete")}
        </button>
        {waiting ? <small>{t("deleteWait")}</small> : null}
      </p>
    </div>
  );
}
