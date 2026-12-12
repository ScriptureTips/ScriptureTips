"use client";

import { type ReactNode, useEffect, useState } from "react";

/** How long opening and closing take, as `.collapse` in globals.css. */
const MS = 400;

/**
 * Content that slides open and shut (the owner, 2026-12-11). It's only there while open or on
 * its way, so a shut panel costs nothing; on its way out it can't be used.
 */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  // Open and still: nothing is clipped then, so help tips and focus rings show.
  const [settled, setSettled] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      // Drawn shut first, so there's somewhere to slide from.
      const show = setTimeout(() => setShown(true), 20);
      const rest = setTimeout(() => setSettled(true), MS + 40);
      return () => {
        clearTimeout(show);
        clearTimeout(rest);
      };
    }
    setSettled(false);
    setShown(false);
    const gone = setTimeout(() => setMounted(false), MS);
    return () => clearTimeout(gone);
  }, [open]);
  if (!open && !mounted) return null;
  return (
    <div
      className="collapse"
      data-open={shown && open ? "" : undefined}
      data-settled={settled && open ? "" : undefined}
      inert={!open}
    >
      <div>{children}</div>
    </div>
  );
}
