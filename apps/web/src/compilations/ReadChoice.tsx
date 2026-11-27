"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { type CSSProperties, useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useMoreTranslations } from "../translations/MoreTranslations.tsx";
import { usePopupClose } from "./popup.ts";

/**
 * Which translation read mode shows, chosen from a link under the chapter bar that names the one
 * being read, in full, then its abbreviation in brackets (a name too long for the line is cut
 * short): the compilation (first), or any translation, read whole. The choice is in the page's
 * address (`read`), so the chapter links keep it. A spinner follows the name while a new choice
 * loads.
 */
export function ReadChoice({
  current,
  options,
  modes,
}: {
  /** The read, compare and edit buttons, on a phone while study mode is on (they leave the head). */
  modes?: React.ReactNode;
  /** The one being read: the compilation's, or a translation's (catalog ID). */
  current: string;
  /** The compilation first, then the translations, each with where it's read. */
  options: {
    id: string;
    abbreviation: string;
    /** The translation's name, or the compilation's title. */
    name: string;
    label: string;
    href: string;
    more?: true;
  }[];
}) {
  const t = useTranslations("reading");
  const tSearch = useTranslations("search");
  const list = useMoreTranslations(options, [current]);
  const router = useRouter();
  const [loading, startLoading] = useTransition();
  const [open, setOpen] = useState(false);
  // Choosing another mode in the menu opens the page for it: the menu closes.
  const mode = useSearchParams().get("mode");
  // biome-ignore lint/correctness/useExhaustiveDependencies: it closes when the mode changes.
  useEffect(() => setOpen(false), [mode]);
  const [place, setPlace] = useState<CSSProperties>({});
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  usePopupClose(open, close, toggle, panel, "[aria-checked=true]");

  const show = () => {
    const r = toggle.current?.getBoundingClientRect();
    if (r) setPlace({ right: Math.max(8, window.innerWidth - r.right), top: r.bottom + 4 });
    setOpen(true);
  };
  const reading = options.find((o) => o.id === current);

  return (
    <>
      <button
        ref={toggle}
        type="button"
        className="link-button read-choice-toggle"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={
          reading
            ? t("readChoiceNamed", { name: reading.name, abbreviation: reading.abbreviation })
            : t("readChoice")
        }
        onClick={() => (open ? close() : show())}
      >
        {reading ? (
          <>
            <span className="read-choice-name">{reading.name}</span>{" "}
            <span className="read-choice-abbreviation">({reading.abbreviation})</span>
          </>
        ) : (
          t("readChoice")
        )}
        {/* It opens a list. */}
        <svg viewBox="0 0 10 6" width="10" height="6" aria-hidden="true">
          <path d="M0 0h10L5 6z" />
        </svg>
        {/* Dims the reading area while it shows (globals.css). */}
        {loading ? <span className="spinner link-pending" aria-hidden="true" /> : null}
      </button>
      {open
        ? createPortal(
            <div
              ref={panel}
              role="menu"
              className="book-menu-popup compare-choice"
              style={place}
              aria-label={t("readChoiceHeading")}
            >
              {modes}
              <p className="book-menu-heading">{t("readChoiceHeading")}</p>
              {list.shown.map((o) => (
                <Link
                  key={o.id}
                  role="menuitemradio"
                  aria-checked={o.id === current}
                  href={o.href}
                  scroll={false}
                  onClick={(e) => {
                    close();
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                    // Loaded in a transition, so the link can show it's on its way.
                    e.preventDefault();
                    startLoading(() => router.push(o.href, { scroll: false }));
                  }}
                >
                  {o.label}
                </Link>
              ))}
              {list.hidden ? (
                <button type="button" className="link-button" onClick={list.showAll}>
                  {tSearch("showAll")}
                </button>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
