"use client";

import { type ReactNode, type RefObject, useCallback, useRef, useState } from "react";
import { usePopupClose } from "../compilations/popup.ts";
import { useHydrated } from "../hydrated.ts";

export interface MenuItem {
  label: string;
  /** Tells it from another with the same label. */
  key?: string;
  /** Smaller, after the label. */
  detail?: string;
  /** Shown in red: it deletes. */
  danger?: boolean;
  disabled?: boolean;
  onChoose: () => void;
}

/**
 * A button that drops a menu. Choosing closes it, as Escape and a press outside do. Where the
 * menu drops from is the caller's styles' (`className`).
 */
export function DropMenu({
  label,
  toggle,
  items,
  className,
  toggleClassName,
  icon,
  footer,
}: {
  /** The button's name, and the menu's. */
  label: string;
  /** The button, for the caller to give the focus back to after what an item opened. */
  toggle: RefObject<HTMLButtonElement | null>;
  items: MenuItem[];
  className?: string;
  toggleClassName: string;
  /** What the button shows. */
  icon: ReactNode;
  /** Under the items: something to say about them. */
  footer?: ReactNode;
}) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  usePopupClose(open, close, toggle, panel, "[role=menuitem]:not(:disabled)");
  return (
    <div className={className ? `page-menu ${className}` : "page-menu"}>
      <button
        ref={toggle}
        type="button"
        className={toggleClassName}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        disabled={!hydrated}
        onClick={() => setOpen(!open)}
      >
        {icon}
      </button>
      {open ? (
        <div ref={panel} role="menu" className="book-menu-popup" aria-label={label}>
          {items.map((item) => (
            <button
              key={item.key ?? item.label}
              type="button"
              role="menuitem"
              className={item.danger ? "danger" : undefined}
              disabled={item.disabled}
              onClick={() => {
                close();
                item.onChoose();
              }}
            >
              {item.label}
              {item.detail ? <small> {item.detail}</small> : null}
            </button>
          ))}
          {footer}
        </div>
      ) : null}
    </div>
  );
}
