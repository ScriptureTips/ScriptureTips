"use client";

import { useEffect, useState } from "react";

/** A closed book filling a book's card: its label is set over the cover in white. */
export function BookIcon() {
  return (
    <svg className="shelf-art" viewBox="0 0 80 100" aria-hidden="true">
      <rect x="6" y="4" width="68" height="92" rx="5" fill="var(--deep)" />
      <rect x="6" y="4" width="10" height="92" rx="3" fill="#000" opacity="0.28" />
      <path d="M16 84h56v8H14a4 4 0 0 1 0-8z" fill="#f3ecd9" />
      <path d="M18 87h54M18 89.5h54" stroke="#cfc5a8" strokeWidth="0.8" />
      <path d="M58 84v14l4-3 4 3V84z" fill="#e0a82e" />
    </svg>
  );
}

/** A page with nothing on it, one whose thumbnail is being made, or one it couldn't be made of. */
export function PageSkeleton({ waiting = false, failed = false }) {
  return (
    <svg className="shelf-art" viewBox="0 0 80 100" aria-hidden="true" data-waiting={waiting}>
      <rect width="80" height="100" fill="#f4f5f7" />
      <rect x="14" y="18" width="52" height="44" rx="4" fill="#e3e6ea" />
      <circle cx="29" cy="32" r="5" fill="#cdd2d9" />
      <path d="M18 58l15-17 11 11 7-7 11 13z" fill="#cdd2d9" />
      <rect x="14" y="70" width="52" height="5" rx="2.5" fill="#e3e6ea" />
      <rect x="22" y="80" width="36" height="5" rx="2.5" fill="#e3e6ea" />
      {failed ? (
        <g>
          <circle cx="66" cy="14" r="9" fill="#b3261e" />
          <path d="M66 9v6M66 18.5v.5" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      ) : null}
    </svg>
  );
}

/** How often a thumbnail being made is asked for again, and for how long. */
const AGAIN = 1500;
const TRIES = 40;

/**
 * A designed page's thumbnail, made by the PDF worker: the skeleton until it's there. `src` holds
 * the server's fingerprint of what it shows (`?v=`), so a changed design is another address and
 * the image itself may come from the browser's cache.
 */
export function Thumbnail({ src }: { src: string }) {
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let url: string | undefined;
    const ask = async (left: number) => {
      const res = await fetch(src).catch(() => null);
      if (stopped) return;
      if (res?.status === 200) {
        const blob = await res.blob();
        if (stopped) return;
        url = URL.createObjectURL(blob);
        setImage(url);
      } else if (res?.status === 204 && left > 0) timer = setTimeout(() => ask(left - 1), AGAIN);
      else setFailed(true);
    };
    void ask(TRIES);
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
      setImage(null);
      setFailed(false);
    };
  }, [src]);
  // biome-ignore lint/performance/noImgElement: a blob of the user's own page.
  if (image) return <img className="shelf-art" src={image} alt="" />;
  return <PageSkeleton waiting={!failed} failed={failed} />;
}
