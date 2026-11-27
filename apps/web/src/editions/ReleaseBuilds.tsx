"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { LayoutOptions, PdfBuild, Release } from "../compilations/api.ts";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { LocalDateTime } from "../dates.tsx";
import { useHydrated } from "../hydrated.ts";
import { BuildDownloads } from "./BuildDownloads.tsx";
import { buildLabel, POLL_MS, pending, presetOf, printable } from "./builds.ts";
import { paperName } from "./paperName.ts";

/**
 * A release's builds (book-designer.md §8), newest first, each a link to its own page: published
 * ones under their numbers (R1E2), drafts without. *New build* adds a draft in the default layout
 * and goes to it.
 */
export function ReleaseBuilds({
  slug,
  edition,
  release,
  initial,
  presets,
}: {
  slug: string;
  /** The edition's ID. */
  edition: string;
  release: Release;
  initial: PdfBuild[];
  presets: LayoutOptions["presets"];
}) {
  const t = useTranslations("release");
  const tl = useTranslations("layout");
  const tp = useTranslations("pdfBuilds");
  const text = useErrorText();
  const router = useRouter();
  const hydrated = useHydrated();
  const [builds, setBuilds] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const waiting = builds.some(pending);
  const url = `/api/compilations/${slug}/editions/${edition}/releases/${release.id}/builds`;

  // The page was asked for again: what it says now is newer.
  useEffect(() => setBuilds(initial), [initial]);

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(url);
        if (res.ok) setBuilds(((await res.json()) as { builds: PdfBuild[] }).builds);
      } catch {
        // Asked again at the next tick.
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, url]);

  const page = (id: string) => `/bible-printing/${edition}/releases/${release.id}/builds/${id}`;

  const add = async () => {
    setAdding(true);
    setError(null);
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }).catch(() => null);
    if (res?.ok) {
      const made = (await res.json()) as { build: PdfBuild };
      // Still adding until the build's page is there.
      return router.push(page(made.build.id));
    }
    setError(res ? await errorCode(res) : "unavailable");
    setAdding(false);
  };

  /** How a build stands. */
  const state = (b: PdfBuild) => {
    if (pending(b)) return tp(b.status === "building" ? "building" : "queued");
    if (b.status === "unbuilt") return t("unbuilt");
    if (b.status === "failed") return tp("failed");
    if (!printable(b)) return t("notStored");
    return b.outdated ? t("outdated") : t("pages", { pages: b.pages ?? 0 });
  };

  /** What tells one build from another: its paper, binding and text size, and how it stands. */
  const summary = (b: PdfBuild) => {
    const parts: string[] = [];
    if (b.settings) {
      const { format } = b.settings;
      const size = tl("size", { width: format.width, height: format.height });
      parts.push(
        paperName(presetOf(presets, format), size),
        tp(`bindings.${format.binding}`),
        t("points", { size: format.fontSize }),
      );
    }
    if (b.scope) parts.push(b.scope);
    parts.push(state(b));
    return parts.join(", ");
  };

  return (
    <section className="release-builds" aria-labelledby="release-builds-title">
      <h2 id="release-builds-title">{t("builds")}</h2>
      <p className="build-actions">
        <button
          type="button"
          className="action-button"
          disabled={!hydrated || adding}
          onClick={add}
        >
          {adding ? t("adding") : t("newBuild")}
        </button>
        <small>{t("buildHelp")}</small>
      </p>
      {error ? (
        <p role="alert" className="error">
          {text(error)}
        </p>
      ) : null}
      {builds.length === 0 ? <p>{t("noBuilds")}</p> : null}
      <ul aria-labelledby="release-builds-title">
        {builds.map((b) => (
          <li key={b.id}>
            <a href={page(b.id)}>
              <strong>
                {b.number === null ? t("draft") : buildLabel(release.number, b.number)}
              </strong>{" "}
              <LocalDateTime at={b.publishedAt ?? b.requestedAt} /> <small>{summary(b)}</small>
            </a>
            <BuildDownloads slug={slug} build={b} />
          </li>
        ))}
      </ul>
    </section>
  );
}
