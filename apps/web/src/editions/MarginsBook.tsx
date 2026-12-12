import type { CSSProperties } from "react";

/** A number from the form, or 0 when it isn't one (a field being typed in). */
const num = (text: string) => {
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * The margins at rest (the owner's design, 2026-12-08): an open book's two pages in the page's
 * shape, the text block in two columns placed by the margins, each margin's length on the text
 * block, an arrow pointing to its edge. A picture only: `RestingSection`'s summary carries its
 * words. Lengths come as millimeters (the form's), with what to show for each.
 */
export function MarginsBook({
  width,
  height,
  top,
  bottom,
  inner,
  outer,
  gutter,
  shown,
}: {
  width: string;
  height: string;
  top: string;
  bottom: string;
  inner: string;
  outer: string;
  gutter: string;
  /** Each margin as it's shown, in the account's unit. */
  shown: { top: string; bottom: string; inner: string; outer: string };
}) {
  const w = num(width) || 152;
  const h = num(height) || 229;
  const [t, b, i, o, g] = [top, bottom, inner, outer, gutter].map(num) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const pct = (part: number, whole: number) => `${Math.min(45, (part / whole) * 100)}%`;
  const text = Math.max(1, w - i - o);
  return (
    <span className="margins-book" aria-hidden="true">
      {(["left", "right"] as const).map((side) => {
        // The outside margin is the left page's left edge and the right page's right edge.
        const [left, right] = side === "left" ? [o, i] : [i, o];
        const [leftLabel, rightLabel] =
          side === "left"
            ? [`← ${shown.outer}`, `${shown.inner} →`]
            : [`← ${shown.inner}`, `${shown.outer} →`];
        const block: CSSProperties = {
          top: pct(t, h),
          bottom: pct(b, h),
          left: pct(left, w),
          right: pct(right, w),
          columnGap: `${Math.min(30, (g / text) * 100)}%`,
        };
        return (
          <span key={side} className={`book-page ${side}`} style={{ aspectRatio: `${w} / ${h}` }}>
            <span className="book-text" style={block}>
              <span className="book-column" />
              <span className="book-column" />
              <span className="book-label at-top">↑ {shown.top}</span>
              <span className="book-label at-bottom">↓ {shown.bottom}</span>
              <span className="book-label at-left">{leftLabel}</span>
              <span className="book-label at-right">{rightLabel}</span>
            </span>
          </span>
        );
      })}
    </span>
  );
}
