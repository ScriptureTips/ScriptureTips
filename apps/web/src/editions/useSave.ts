"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { errorCode } from "../compilations/errors.ts";
import { useHydrated } from "../hydrated.ts";

/**
 * Saving a change to an edition's choices as it's made, after which the page is read again.
 * `save` says whether it was saved; if not, `error` has the reason's code.
 */
export function useSave() {
  const router = useRouter();
  const hydrated = useHydrated();
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const save = async (url: string, body: unknown): Promise<boolean> => {
    setSaving(true);
    setError(null);
    const res = await fetch(url, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (res?.ok) startRefresh(() => router.refresh());
    else setError(res ? await errorCode(res) : "unavailable");
    setSaving(false);
    return res?.ok ?? false;
  };

  return { save, error, ready: hydrated && !saving, busy: saving || refreshing };
}
