"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import type { Release } from "../compilations/api.ts";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { useHydrated } from "../hydrated.ts";

/**
 * A release's name (book-designer.md §8). *Create* makes a new release, keeping a copy of the
 * edition's content as it is, and goes to its own address; there, *Save changes* renames it.
 * How it's printed is chosen in each of its builds.
 */
export function ReleaseForm({
  slug,
  edition,
  release,
  created,
}: {
  slug: string;
  /** The edition's ID. */
  edition: string;
  /** The release being renamed; null for a new one. */
  release: Release | null;
  /** This release was made a moment ago. */
  created: boolean;
}) {
  const t = useTranslations("release");
  const text = useErrorText();
  const router = useRouter();
  const hydrated = useHydrated();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"created" | "saved" | null>(created ? "created" : null);
  const [busy, setBusy] = useState(false);
  const url = `/api/compilations/${slug}/editions/${edition}/releases`;

  const save = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const title = String(new FormData(ev.currentTarget).get("title")).trim();
    setBusy(true);
    setError(null);
    setDone(null);
    const res = await fetch(release ? `${url}/${release.id}` : url, {
      method: release ? "PUT" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title }),
    }).catch(() => null);
    if (!res?.ok) {
      setError(res ? await errorCode(res) : "unavailable");
      setBusy(false);
      return;
    }
    if (release) {
      setDone("saved");
      setBusy(false);
      router.refresh();
      return;
    }
    // Still busy until the new release's page is there, so it isn't made twice.
    const made = (await res.json()) as { release: Release };
    router.replace(`/bible-printing/${edition}/releases/${made.release.id}?created`);
  };

  return (
    <form className="account-form release-form" onSubmit={save} onChange={() => setDone(null)}>
      <label>
        <span>{t("name")}</span>
        <input name="title" required maxLength={80} defaultValue={release?.title ?? ""} />
        <small>{t("nameHelp")}</small>
      </label>
      {error ? (
        <p role="alert" className="error">
          {text(error)}
        </p>
      ) : null}
      {done ? (
        <p role="status" className="saved">
          {t(done)}
        </p>
      ) : null}
      {busy && !release ? <p role="status">{t("creating")}</p> : null}
      <button type="submit" disabled={busy || !hydrated}>
        {release ? t("save") : t("create")}
      </button>
    </form>
  );
}
