"use client";

import { useEffect, useState } from "react";
import type { Doc } from "../documents/documents.ts";

/** The details of some of the user's documents, by ID: null where one can't be had. */
export function useDocuments(ids: readonly string[]): Record<string, Doc | null> {
  const [docs, setDocs] = useState<Record<string, Doc | null>>({});
  const key = [...new Set(ids)].sort().join(",");
  useEffect(() => {
    let live = true;
    for (const id of key ? key.split(",") : []) {
      void (async () => {
        const res = await fetch(`/api/documents/${id}`).catch(() => null);
        const doc = res?.ok ? ((await res.json()) as Doc) : null;
        if (live) setDocs((d) => ({ ...d, [id]: doc }));
      })();
    }
    return () => {
      live = false;
    };
  }, [key]);
  return docs;
}
