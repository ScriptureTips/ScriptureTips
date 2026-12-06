"use client";

import type { Box, ElementsDesign, PageElement } from "@scripturetips/book/page";
import { useTranslations } from "next-intl";
import { type CSSProperties, type PointerEvent, useRef } from "react";
import { boxStyle, ElementArt, PageCredits } from "./PageElements.tsx";
import {
  CORNERS,
  type Corner,
  moveBox,
  type PageFormat,
  resizeBox,
  tidyBox,
  withElement,
} from "./pageDesign.ts";

/** A pointer moved less than this (CSS pixels) is a press, not a drag. */
const DRAG_AFTER = 4;

interface Drag {
  pointer: number;
  id: string;
  corner: Corner | null;
  x: number;
  y: number;
  moved: boolean;
}

const unit = (v: number) => Math.min(Math.max(v, 0), 1);

/**
 * The page being designed, at the release's trim proportions: elements are chosen, dragged to move
 * them and resized by their corners, by mouse, pen or touch. With the keyboard, the arrows move
 * the chosen element by 1 mm (10 mm with Shift) and Delete removes it.
 */
export function PageCanvas({
  design,
  page,
  selected,
  names,
  onSelect,
  onPreview,
  onCommit,
  onDelete,
}: {
  design: ElementsDesign;
  page: PageFormat;
  selected: string | null;
  /** Each element's name, by ID. */
  names: Record<string, string>;
  onSelect: (id: string | null) => void;
  /** Shown while dragging, not saved. */
  onPreview: (design: ElementsDesign | null) => void;
  onCommit: (design: ElementsDesign) => void;
  onDelete: (id: string) => void;
}) {
  const t = useTranslations("printing.pageEditor");
  const canvas = useRef<HTMLDivElement>(null);
  // The drag, with the element as it was when it started.
  const drag = useRef<(Drag & { start: PageElement }) | null>(null);

  const down = (e: PointerEvent, element: PageElement, corner: Corner | null) => {
    if (e.button !== 0 || drag.current) return;
    onSelect(element.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointer: e.pointerId,
      id: element.id,
      corner,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      start: element,
    };
  };
  /** The design with the dragged element where the pointer is now; null before it's a drag. */
  const dragged = (e: PointerEvent): ElementsDesign | null => {
    const d = drag.current;
    const size = canvas.current?.getBoundingClientRect();
    if (!d || d.pointer !== e.pointerId || !size) return null;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_AFTER) return null;
    d.moved = true;
    const box: Box = d.corner
      ? resizeBox(d.start.box, d.corner, dx / size.width, dy / size.height)
      : moveBox(d.start.box, dx / size.width, dy / size.height);
    return withElement(design, { ...d.start, box });
  };
  const handlers = {
    onPointerMove: (e: PointerEvent) => {
      const next = dragged(e);
      if (next) onPreview(next);
    },
    onPointerUp: (e: PointerEvent) => {
      const next = dragged(e);
      if (drag.current?.pointer !== e.pointerId) return;
      drag.current = null;
      if (next) onCommit(next);
    },
    onPointerCancel: (e: PointerEvent) => {
      if (drag.current?.pointer !== e.pointerId) return;
      drag.current = null;
      onPreview(null);
    },
  };

  const chosen = design.elements.find((e) => e.id === selected);
  return (
    <div
      ref={canvas}
      className="page-canvas page-art-container"
      style={
        {
          aspectRatio: `${page.width} / ${page.height}`,
          "--page-ratio": page.width / page.height,
        } as CSSProperties
      }
    >
      <div className="page-art">
        {/* The paper itself: a press on it chooses no element. */}
        <button
          type="button"
          className="page-paper"
          tabIndex={-1}
          aria-label={t("deselect")}
          onClick={() => onSelect(null)}
        />
        {design.elements.map((element) => (
          <button
            key={element.id}
            type="button"
            className="page-element page-element-pick"
            style={boxStyle(element)}
            aria-label={names[element.id]}
            aria-pressed={selected === element.id}
            onClick={() => onSelect(element.id)}
            onPointerDown={(e) => down(e, element, null)}
            {...handlers}
            onKeyDown={(e) => {
              if (e.key === "Delete" || e.key === "Backspace") {
                e.preventDefault();
                onDelete(element.id);
                return;
              }
              const step = e.shiftKey ? 10 : 1;
              const by = {
                ArrowLeft: [-step, 0],
                ArrowRight: [step, 0],
                ArrowUp: [0, -step],
                ArrowDown: [0, step],
              }[e.key] as [number, number] | undefined;
              if (!by) return;
              e.preventDefault();
              onSelect(element.id);
              // No snapping: a step of 1 mm near an edge has to be able to leave it.
              const box = {
                ...element.box,
                x: element.box.x + by[0] / page.width,
                y: element.box.y + by[1] / page.height,
              };
              onCommit(withElement(design, { ...element, box: tidyBox(box) }));
            }}
          >
            <ElementArt element={element} page={page} />
          </button>
        ))}
        <PageCredits design={design} page={page} />
      </div>
      {chosen ? (
        <>
          <div className="page-selection" style={boxStyle(chosen)} aria-hidden="true" />
          {/* Its corners, kept on the page so they can always be reached. */}
          {CORNERS.map((corner) => (
            <span
              key={corner}
              className="page-handle"
              data-corner={corner}
              aria-hidden="true"
              style={{
                left: `${unit(chosen.box.x + (corner.endsWith("e") ? chosen.box.w : 0)) * 100}%`,
                top: `${unit(chosen.box.y + (corner.startsWith("s") ? chosen.box.h : 0)) * 100}%`,
              }}
              onPointerDown={(e) => {
                e.preventDefault();
                down(e, chosen, corner);
              }}
              {...handlers}
            />
          ))}
        </>
      ) : null}
    </div>
  );
}
