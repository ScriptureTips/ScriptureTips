"use client";

import { isDesign } from "@scripturetips/designer";
import { useTranslations } from "next-intl";
import { type CSSProperties, useEffect, useState } from "react";
import { DocumentPageImage } from "../documents/PageImage.tsx";
import {
  type ArrangementState,
  BACK_PAGE,
  type PlannedBooklet,
  type PlannedPage,
  shownOn,
  spreadOn,
} from "./arrangement.ts";
import { DesignView } from "./DesignView.tsx";
import type { GridView } from "./grid.ts";
import type { PageFormat } from "./pageDesign.ts";
import { TextGrid } from "./TextGrid.tsx";

/** A picture page: an insert's, by its place in the insert (from 0). */
export interface PictureSelection {
  readonly insert: string;
  readonly page: number;
}

/** Text pages per block of page images (packages/book `FLIP_BLOCK`). */
const FLIP_BLOCK = 8;

/**
 * Whether the page images of the block holding text page `text` are ready: asked for (the PDF
 * worker makes them from the kept text) and asked about every 1.5 seconds until they are there.
 */
/** `query` is `?mirrored=1` for a page set with its sides swapped, once that's made. */
export const flipQuery = (mirrored: boolean | undefined, made: boolean): string =>
  mirrored && made ? "?mirrored=1" : "";

export function useFlipBlock(
  at: string,
  text: number | null,
  query = "",
): "waiting" | "done" | "failed" {
  const [state, setState] = useState<"waiting" | "done" | "failed">("waiting");
  const block = text === null ? null : Math.floor((text - 1) / FLIP_BLOCK);
  useEffect(() => {
    if (block === null) return;
    setState("waiting");
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const res = await fetch(`${at}/flip/${block}${query}`, { method: "POST" }).catch(() => null);
      if (!live) return;
      const now = res?.ok ? ((await res.json()) as { state: typeof state }).state : "failed";
      if (!live) return;
      setState(now);
      if (now === "waiting") timer = setTimeout(ask, 1500);
    };
    void ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [at, block, query]);
  return state;
}

/**
 * A page screens over when hovered, with a card to insert picture leaves after its leaf. A photo
 * with a + on it: pictures are what's added (the owner, 2026-12-11).
 */
export function InsertCard({ onInsert }: { onInsert: () => void }) {
  const t = useTranslations("printing");
  return (
    <button
      type="button"
      className="flip-insert"
      aria-label={t("flipInsert")}
      title={t("flipInsert")}
      onClick={onInsert}
    >
      <span className="flip-insert-plus" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {/* The photo, its top right corner left open for the +. */}
          <path d="M12.5 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7.5" />
          <circle cx="7.5" cy="10" r="1.6" />
          <path d="M3 19l5.5-5.5 3.5 3.5 3-3 5 5" />
          <path d="M19 2v7M15.5 5.5h7" strokeWidth="2" />
        </svg>
      </span>
    </button>
  );
}

/** One page of a booklet: the text page's image, or a stand-in for a picture or blank page. */
function FlipPage({
  at,
  page,
  state,
  number,
  onInsert,
  selected,
  onSelect,
  format,
  mirrorMade,
  grid,
  inner,
}: {
  grid: GridView | null;
  inner: number;
  format: PageFormat;
  /** The pages with their sides swapped are made: shown for those that are. */
  mirrorMade: boolean;
  selected: PictureSelection | null;
  onSelect: (page: PictureSelection) => void;
  at: string;
  page: PlannedPage | null;
  state: ArrangementState;
  /** The page's place in the arranged book: where "insert here" puts leaves after its leaf. */
  number: number;
  onInsert: (afterPage: number) => void;
}) {
  const t = useTranslations("printing");
  const text = page?.kind === "text" ? page.text : null;
  const query = flipQuery(page?.kind === "text" && page.mirrored, mirrorMade);
  const images = useFlipBlock(at, text, query);
  // Odd places in the book are right-hand pages.
  const over = grid?.on ? (
    <TextGrid grid={grid} format={format} inner={inner} right={number % 2 === 1} />
  ) : null;
  if (!page) return <div className="flip-page flip-page-none" aria-hidden="true" />;
  if (page.kind === "back") {
    // The empty page before an insert's pictures: chosen as a picture page is, to design it.
    const design = shownOn(state, page.insert, BACK_PAGE);
    const chosen = selected?.insert === page.insert && selected.page === BACK_PAGE;
    return (
      <div className="flip-page flip-page-picture" data-selected={chosen ? "" : undefined}>
        <button
          type="button"
          className="flip-pick"
          aria-label={t("flipPickBack", { number })}
          aria-pressed={chosen}
          onClick={() => onSelect({ insert: page.insert, page: BACK_PAGE })}
        />
        {design && isDesign(design) && design.layers.length > 0 ? (
          <DesignView design={design} format={format} />
        ) : (
          t("backPage")
        )}
        {over}
      </div>
    );
  }
  if (page.kind === "picture") {
    // Its layers, or the single document chosen for it, fitted as it is printed.
    // A spread's page shows its half (designer.md §5.1).
    const part = spreadOn(state, page.insert, page.page);
    const design = shownOn(state, page.insert, page.page);
    const chosen = selected?.insert === page.insert && selected.page === page.page;
    return (
      <div className="flip-page flip-page-picture" data-selected={chosen ? "" : undefined}>
        {/* The whole page is the button: choosing it opens the image tool. */}
        <button
          type="button"
          className="flip-pick"
          aria-label={t("flipPickPicture", { number })}
          aria-pressed={chosen}
          onClick={() => onSelect({ insert: page.insert, page: page.page })}
        />
        {design && isDesign(design) && design.layers.length > 0 ? (
          <DesignView design={design} format={format} half={part?.half} />
        ) : design && !isDesign(design) && design.document ? (
          <>
            <DocumentPageImage
              id={design.document}
              page={design.documentPage}
              style={{ objectFit: design.fit === "fill" ? "cover" : "contain" }}
            />
            {design.caption ? <span className="flip-caption">{design.caption}</span> : null}
          </>
        ) : (
          t("flipPicture")
        )}
        {over}
      </div>
    );
  }
  if (page.kind === "blank")
    return (
      <div className="flip-page flip-page-blank">
        <InsertCard onInsert={() => onInsert(number)} />
        {t("flipBlank")}
        {over}
      </div>
    );
  return (
    <div className="flip-page">
      <InsertCard onInsert={() => onInsert(number)} />
      {images === "done" ? (
        <>
          {/* biome-ignore lint/performance/noImgElement: a private, per-user image the API serves. */}
          <img
            src={`${at}/flip/${page.text}${query}`}
            alt={t("flipTextPage", { number: page.number })}
          />
          {over}
        </>
      ) : images === "failed" ? (
        <span role="alert">{t("flipFailed")}</span>
      ) : (
        <span role="status">{t("flipLoading")}</span>
      )}
    </div>
  );
}

/**
 * The pairs of facing pages in a run of `length`: the first page is a right-hand one, and a booklet
 * starts on a leaf, so the first pair has a right page alone, then (left, right).
 */
export const flipSpreads = (length: number): number => Math.floor(length / 2) + 1;

/**
 * Flipping through one booklet, or a book of another binding whole (book-designer.md §6.6): its pages two at a time as they face each
 * other in the printed book, the text pages as unnumbered images of the kept text (the exact
 * pages are in the PDFs), picture and blank pages marked. Hovering a text page offers a
 * card to insert picture leaves after its leaf.
 */
export function FlipView({
  at,
  state,
  booklet,
  selected,
  onSelect,
  onInsert,
  format,
  spread,
  mirrorMade,
  grid,
  inner,
}: {
  /** The footer's grid, laid over the text pages, and the inside margin built with. */
  grid: GridView | null;
  inner: number;
  mirrorMade: boolean;
  /** The pair of facing pages shown, from 0 (`flipSpreads`): the header's arrows turn it. */
  spread: number;
  /** The release's page, for its shape and the picture pages' elements. */
  format: PageFormat;
  selected: PictureSelection | null;
  onSelect: (page: PictureSelection) => void;
  /** `/api/releases/{id}`. */
  at: string;
  state: ArrangementState;
  /** The pages flipped through: a booklet's, or (any other binding) the whole book's. */
  booklet: Pick<PlannedBooklet, "start" | "length">;
  /** Insert leaves after this page of the arranged book (0 is the front). */
  onInsert: (afterPage: number) => void;
}) {
  const t = useTranslations("printing");
  const pages = state.plan.pages.slice(booklet.start, booklet.start + booklet.length);
  const left = spread === 0 ? null : (pages[2 * spread - 1] ?? null);
  const right = pages[2 * spread] ?? null;
  const leftNumber = booklet.start + 2 * spread;
  // The number printed on a page: text pages only; picture and blank pages are counted, not numbered.
  const label = (p: PlannedPage | null) => (p?.kind === "text" ? String(p.number) : p ? "—" : "");
  return (
    <div className="flip">
      <div
        className="flip-spread"
        style={{ "--page-shape": `${format.width} / ${format.height}` } as CSSProperties}
      >
        <FlipPage
          at={at}
          page={left}
          state={state}
          number={leftNumber}
          onInsert={onInsert}
          selected={selected}
          onSelect={onSelect}
          format={format}
          mirrorMade={mirrorMade}
          grid={grid}
          inner={inner}
        />
        <FlipPage
          at={at}
          page={right}
          state={state}
          number={leftNumber + 1}
          onInsert={onInsert}
          selected={selected}
          onSelect={onSelect}
          format={format}
          mirrorMade={mirrorMade}
          grid={grid}
          inner={inner}
        />
      </div>
      <div className="flip-numbers">
        <span>{label(left)}</span>
        <span>{label(right)}</span>
      </div>
    </div>
  );
}

/**
 * The *Flip through* tool's list: the places to jump to, a book's or a saddle stitch's booklet's,
 * the one being read marked (the owner's design, 2026-12-11).
 */
export function FlipJumps({
  label,
  places,
}: {
  label: string;
  places: readonly {
    key: string;
    name: string;
    detail?: string;
    current: boolean;
    jump: () => void;
  }[];
}) {
  return (
    <ul className="flip-jumps" aria-label={label}>
      {places.map((p) => (
        <li key={p.key}>
          <button type="button" aria-current={p.current ? "true" : undefined} onClick={p.jump}>
            <span>{p.name}</span>
            {p.detail ? <small>{p.detail}</small> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}
