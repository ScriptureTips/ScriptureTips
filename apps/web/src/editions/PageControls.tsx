"use client";

import { PAGE_LIMITS } from "@scripturetips/book/page";
import {
  BOX_LIMITS,
  type Design,
  type ImageLayer,
  type Layer,
  reordered,
  TEXT_ALIGNS,
  TEXT_SIZE,
  type TextLayer,
  tidyBox,
  withLayer,
  ZOOM_LIMITS,
} from "@scripturetips/designer";
import { useTranslations } from "next-intl";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { type Doc, docName } from "../documents/documents.ts";
import { DocumentPageImage } from "../documents/PageImage.tsx";
import { Thumbnail } from "../documents/Thumbnail.tsx";
import { MIN_DPI } from "./arrangement.ts";
import { DocumentPicker } from "./DocumentPicker.tsx";
import type { MeasureUnit } from "./measure.tsx";
import { imageDpi, newPicture, newText, type PageFormat, TEXT_KINDS } from "./pageDesign.ts";

/** The resolution an image element prints at; null for a PDF, which has no pixels of its own. */
export function dpiOf(page: PageFormat, e: ImageLayer, doc: Doc | null | undefined) {
  if (!doc || doc.file.type === "pdf" || !doc.file.width || !doc.file.height) return null;
  const pixels = { width: doc.file.width, height: doc.file.height };
  return imageDpi(page, page.bleed, pixels, e);
}

/** A number typed in, taken when the field is left or Enter is pressed. */
function NumberField({
  label,
  value,
  min,
  max,
  step = "any",
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number | "any";
  onCommit: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() === "" || !Number.isFinite(n)) return setText(String(value));
    const kept = Math.min(Math.max(n, min), max);
    setText(String(kept));
    if (kept !== value) onCommit(kept);
  };
  return (
    <label>
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          commit();
        }}
      />
    </label>
  );
}

/** A slider shown as it moves, and saved where it's let go. */
function Slider({
  label,
  value,
  min,
  max,
  step,
  onPreview,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onPreview: (value: number) => void;
  onCommit: () => void;
}) {
  return (
    <label>
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onPreview(Number(e.currentTarget.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        onBlur={onCommit}
      />
    </label>
  );
}

/** A color: shown as it's picked, saved when the picker is closed or the field left. */
function ColorField({
  label,
  value,
  onPreview,
  onCommit,
}: {
  label: string;
  value: string;
  onPreview: (value: string) => void;
  onCommit: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(onCommit);
  latest.current = onCommit;
  // React's onChange is the `input` event: the native `change` is the picker's choice made.
  useEffect(() => {
    const el = input.current;
    const done = () => setTimeout(() => latest.current());
    el?.addEventListener("change", done);
    return () => el?.removeEventListener("change", done);
  }, []);
  return (
    <label>
      <span>{label}</span>
      <input
        ref={input}
        type="color"
        value={value}
        onChange={(e) => onPreview(e.currentTarget.value)}
        onBlur={onCommit}
      />
    </label>
  );
}

/**
 * The chosen page's elements, in words: adding them, choosing one, and everything about the chosen
 * one, so a page can be designed without dragging.
 */
export function PageControls({
  design,
  page,
  unit,
  docs,
  names,
  selected,
  onSelect,
  onPreview,
  onCommit,
  onDelete,
}: {
  design: Design;
  page: PageFormat;
  unit: MeasureUnit;
  docs: Record<string, Doc | null>;
  names: Record<string, string>;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onPreview: (design: Design) => void;
  onCommit: (design: Design) => void;
  onDelete: (id: string) => void;
}) {
  const t = useTranslations("printing.pageEditor");
  // The element a document is being chosen for: "new" for a picture being added.
  const [choosing, setChoosing] = useState<string | null>(null);
  const element = design.layers.find((e) => e.id === selected);
  const full = design.layers.length >= PAGE_LIMITS.maxLayers;
  const add = (made: Layer) => {
    onCommit(withLayer(design, made));
    onSelect(made.id);
  };
  const pick = (doc: Doc) => {
    const target = choosing;
    setChoosing(null);
    if (target === "new") return add(newPicture(design.layers, doc.id));
    const found = design.layers.find((e) => e.id === target);
    if (found?.type === "image")
      onCommit(withLayer(design, { ...found, asset: doc.id, assetPage: 1 }));
  };
  return (
    <>
      <fieldset className="page-group">
        <legend>{t("add")}</legend>
        <div className="actions">
          <button
            type="button"
            className="action-button secondary"
            disabled={full}
            onClick={() => setChoosing("new")}
          >
            {t("addPicture")}
          </button>
          {TEXT_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              className="action-button secondary"
              disabled={full}
              onClick={() => add(newText(design.layers, kind, t(`words.${kind}`), page.width))}
            >
              {t(`addText.${kind}`)}
            </button>
          ))}
        </div>
      </fieldset>
      {full ? <small>{t("full", { max: PAGE_LIMITS.maxLayers })}</small> : null}
      {design.layers.length === 0 ? (
        <p className="arrange-design-hint">{t("empty")}</p>
      ) : (
        <fieldset className="page-element-list">
          <legend>{t("elements")}</legend>
          {/* Front first, as they cover each other. */}
          {[...design.layers].reverse().map((e) => {
            const dpi = e.type === "image" ? dpiOf(page, e, docs[e.asset ?? ""]) : null;
            return (
              <button
                key={e.id}
                type="button"
                className="page-element-item"
                aria-pressed={selected === e.id}
                onClick={() => onSelect(e.id)}
              >
                {names[e.id]}
                {dpi !== null && dpi < MIN_DPI ? (
                  <span className="warning"> {t("lowMark")}</span>
                ) : null}
              </button>
            );
          })}
        </fieldset>
      )}
      {element ? (
        <fieldset key={element.id} className="page-properties">
          <legend>{names[element.id]}</legend>
          {element.type === "image" ? (
            <PictureFields
              element={element}
              page={page}
              doc={docs[element.asset ?? ""]}
              onChoose={() => setChoosing(element.id)}
              onPreview={(e) => onPreview(withLayer(design, e))}
              onCommit={(e) => onCommit(withLayer(design, e))}
              onSave={() => onCommit(design)}
            />
          ) : (
            <TextFields
              element={element}
              onPreview={(e) => onPreview(withLayer(design, e))}
              onCommit={(e) => onCommit(withLayer(design, e))}
              onSave={() => onCommit(design)}
            />
          )}
          <BoxFields
            element={element}
            page={page}
            unit={unit}
            onCommit={(e) => onCommit(withLayer(design, e))}
          />
          <div className="actions">
            <button
              type="button"
              className="action-button secondary"
              disabled={design.layers.at(-1)?.id === element.id}
              onClick={() =>
                onCommit(reordered(design, element.id, design.layers.indexOf(element) + 1))
              }
            >
              {t("forward")}
            </button>
            <button
              type="button"
              className="action-button secondary"
              disabled={design.layers[0]?.id === element.id}
              onClick={() =>
                onCommit(reordered(design, element.id, design.layers.indexOf(element) - 1))
              }
            >
              {t("backward")}
            </button>
            <button
              type="button"
              className="action-button danger"
              onClick={() => onDelete(element.id)}
            >
              {t("delete")}
            </button>
          </div>
        </fieldset>
      ) : null}
      {choosing ? <DocumentPicker onClose={() => setChoosing(null)} onPick={pick} /> : null}
    </>
  );
}

function PictureFields({
  element,
  page,
  doc,
  onChoose,
  onPreview,
  onCommit,
  onSave,
}: {
  element: ImageLayer;
  page: PageFormat;
  /** Undefined until it's read, null where it can't be. */
  doc: Doc | null | undefined;
  onChoose: () => void;
  onPreview: (e: ImageLayer) => void;
  onCommit: (e: ImageLayer) => void;
  /** Save what's previewed. */
  onSave: () => void;
}) {
  const t = useTranslations("printing");
  const te = useTranslations("printing.pageEditor");
  const pages = doc?.file.type === "pdf" ? (doc.file.pages ?? 1) : 1;
  const dpi = dpiOf(page, element, doc);
  const percent = (v: number) => Math.round(v * 100);
  return (
    <>
      <div className="arrange-design-document">
        {doc ? (
          <>
            {element.assetPage > 1 ? (
              <DocumentPageImage id={doc.id} page={element.assetPage} className="document-thumb" />
            ) : (
              <Thumbnail doc={doc} />
            )}
            <span>{docName(doc)}</span>
          </>
        ) : (
          <span>
            {!element.asset ? te("noPicture") : doc === null ? te("missing") : t("designLoading")}
          </span>
        )}
      </div>
      <button type="button" className="action-button secondary page-single" onClick={onChoose}>
        {t(element.asset ? "designChange" : "designChoose")}
      </button>
      {pages > 1 ? (
        <NumberField
          label={t("designDocumentPage", { pages })}
          value={element.assetPage}
          min={1}
          max={pages}
          step={1}
          onCommit={(n) => onCommit({ ...element, assetPage: Math.round(n) })}
        />
      ) : null}
      <label>
        <span>{te("fit")}</span>
        <select
          value={element.fit}
          onChange={(e) => onCommit({ ...element, fit: e.currentTarget.value as "fill" | "fit" })}
        >
          <option value="fill">{te("fits.fill")}</option>
          <option value="fit">{te("fits.fit")}</option>
        </select>
      </label>
      <Slider
        label={te("zoom", { percent: percent(element.zoom) })}
        value={element.zoom}
        min={ZOOM_LIMITS.min}
        max={ZOOM_LIMITS.max}
        step={0.05}
        onPreview={(zoom) => onPreview({ ...element, zoom })}
        onCommit={onSave}
      />
      <Slider
        label={te("panAcross")}
        value={percent(element.focus.x)}
        min={0}
        max={100}
        step={1}
        onPreview={(v) => onPreview({ ...element, focus: { ...element.focus, x: v / 100 } })}
        onCommit={onSave}
      />
      <Slider
        label={te("panDown")}
        value={percent(element.focus.y)}
        min={0}
        max={100}
        step={1}
        onPreview={(v) => onPreview({ ...element, focus: { ...element.focus, y: v / 100 } })}
        onCommit={onSave}
      />
      {dpi !== null && dpi < MIN_DPI ? (
        <p role="alert" className="warning">
          {t("designLowDpi", { dpi, min: MIN_DPI })}
        </p>
      ) : dpi !== null ? (
        <small>{t("designDpi", { dpi })}</small>
      ) : null}
    </>
  );
}

function TextFields({
  element,
  onPreview,
  onCommit,
  onSave,
}: {
  element: TextLayer;
  onPreview: (e: TextLayer) => void;
  onCommit: (e: TextLayer) => void;
  onSave: () => void;
}) {
  const t = useTranslations("printing.pageEditor");
  return (
    <>
      <label>
        <span>{t("text")}</span>
        <textarea
          rows={3}
          maxLength={PAGE_LIMITS.maxText}
          value={element.text}
          onChange={(e) =>
            onPreview({ ...element, text: e.currentTarget.value.replaceAll("\0", "") })
          }
          onBlur={onSave}
        />
      </label>
      <NumberField
        label={t("size")}
        value={element.size}
        min={TEXT_SIZE.min}
        max={TEXT_SIZE.max}
        onCommit={(size) => onCommit({ ...element, size })}
      />
      <label>
        <span>{t("align")}</span>
        <select
          value={element.align}
          onChange={(e) =>
            onCommit({ ...element, align: e.currentTarget.value as TextLayer["align"] })
          }
        >
          {TEXT_ALIGNS.map((a) => (
            <option key={a} value={a}>
              {t(`aligns.${a}`)}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="choices">
        <legend>{t("style")}</legend>
        <label className="choice">
          <input
            type="checkbox"
            checked={element.bold}
            onChange={(e) => onCommit({ ...element, bold: e.currentTarget.checked })}
          />
          <span>{t("bold")}</span>
        </label>
        <label className="choice">
          <input
            type="checkbox"
            checked={element.italic}
            onChange={(e) => onCommit({ ...element, italic: e.currentTarget.checked })}
          />
          <span>{t("italic")}</span>
        </label>
      </fieldset>
      <ColorField
        label={t("color")}
        value={element.color}
        onPreview={(color) => onPreview({ ...element, color })}
        onCommit={onSave}
      />
    </>
  );
}

/** The element's place and size, in the account's unit, from the page's top left. */
function BoxFields({
  element,
  page,
  unit,
  onCommit,
}: {
  element: Layer;
  page: PageFormat;
  unit: MeasureUnit;
  onCommit: (e: Layer) => void;
}) {
  const t = useTranslations("printing.pageEditor");
  const perUnit = unit === "mm" ? 1 : 25.4;
  const digits = unit === "mm" ? 10 : 1000;
  const field = (name: "x" | "y" | "w" | "h", limits: { min: number; max: number }) => {
    const across = (name === "x" || name === "w" ? page.width : page.height) / perUnit;
    const shown = (fraction: number) => Math.round(fraction * across * digits) / digits;
    return (
      <NumberField
        label={t(`box.${name}`, { unit })}
        value={shown(element.box[name])}
        min={shown(limits.min)}
        max={shown(limits.max)}
        onCommit={(v) =>
          onCommit({ ...element, box: tidyBox({ ...element.box, [name]: v / across }) })
        }
      />
    );
  };
  return (
    <div className="page-box-fields">
      {field("x", BOX_LIMITS.position)}
      {field("y", BOX_LIMITS.position)}
      {field("w", BOX_LIMITS.size)}
      {field("h", BOX_LIMITS.size)}
    </div>
  );
}
