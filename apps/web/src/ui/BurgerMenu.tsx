"use client";

import type { RefObject } from "react";
import { DropMenu, type MenuItem } from "./DropMenu.tsx";

/** A page's ☰: a `DropMenu` that drops from its right edge. */
export function BurgerMenu({
  label,
  toggle,
  items,
}: {
  label: string;
  /** The ☰, for the caller to give the focus back to after what an item opened. */
  toggle: RefObject<HTMLButtonElement | null>;
  items: MenuItem[];
}) {
  return (
    <DropMenu
      label={label}
      toggle={toggle}
      items={items}
      toggleClassName="book-menu-toggle page-menu-toggle"
      icon={
        <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true">
          <rect x="1" y="3" width="14" height="1.75" rx="0.875" />
          <rect x="1" y="7.125" width="14" height="1.75" rx="0.875" />
          <rect x="1" y="11.25" width="14" height="1.75" rx="0.875" />
        </svg>
      }
    />
  );
}
