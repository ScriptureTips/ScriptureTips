"use client";

import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { LocalDateTime } from "../dates.tsx";
import { useHydrated } from "../hydrated.ts";
import { HelpTip } from "../ui/HelpTip.tsx";
import type { Checkpoint, LayoutOptions, LayoutSettings, ReleaseState } from "./api.ts";
import {
  boostKey,
  checkpointFor,
  controlsOf,
  type FirstPage,
  formOf,
  keepSpread,
  phaseOf,
  presetOf,
  type SettingsForm,
  type Shown,
  settingsOf,
  spreadOf,
} from "./buildEditor.ts";
import { DownloadModal } from "./DownloadButton.tsx";

/** A section of the release's books, for the book menu. */
export interface BookChoice {
  id: string;
  label: string;
  books: { osis: string; name: string }[];
}

/** apps/api `PreviewView`. */
interface Preview {
  checkpointId: string;
  book: string;
  boost: boolean;
  first: FirstPage;
  status: "queued" | "building" | "done" | "failed";
  pages: number | null;
  images: number;
  error: string | null;
}

type Tool = "design" | "publishing" | "history";
const TOOLS: readonly Tool[] = ["design", "publishing", "history"];
/** The tools that group others, each with its own, in a second row at the top of its panel. */
type Group = Exclude<Tool, "history">;
type SubTool = "page" | "margins" | "font" | "paper" | "downloads";
const SUB_TOOLS: Record<Group, readonly SubTool[]> = {
  design: ["page", "margins", "font"],
  publishing: ["paper", "downloads"],
};

const waiting = (status: string) => status === "queued" || status === "building";

/**
 * A draft release's build editor (book-designer.md §8): the print settings in tools on the left,
 * with quick mode, *Build PDF* and, once it's built, its results, *Download PDF* and *Publish*;
 * on the right a book's preview, two facing pages at a time. Settings aren't applied by
 * themselves: *Regenerate preview* builds them, saving a checkpoint (*History*). The rules are
 * in `buildEditor.ts`.
 */
export function BuildEditor({
  head,
  crumbs,
  state,
  options,
  sections,
  handle,
  back,
}: {
  head: ReactNode;
  crumbs: ReactNode;
  state: ReleaseState;
  options: LayoutOptions;
  sections: BookChoice[];
  handle: string;
  /** *Releases*. */
  back: string;
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const hydrated = useHydrated();
  const release = state.release.id;
  const api = `/api/releases/${release}`;
  const books = sections.flatMap((s) => s.books);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>(state.checkpoints);
  const [form, setForm] = useState<SettingsForm>(() =>
    formOf(
      state.checkpoints[0]?.settings ?? {
        ...options.defaults,
        format: { ...options.defaults.format, ...state.release.page },
      },
    ),
  );
  const [tool, setTool] = useState<Tool>("design");
  // Each group's chosen tool, kept while another tool is open.
  const [subTool, setSubTool] = useState<Record<Group, SubTool>>({
    design: "page",
    publishing: "paper",
  });
  // The panel shown: the group's chosen tool, or *History*.
  const panel: SubTool | "history" = tool === "history" ? "history" : subTool[tool];
  // *Custom* chosen in Common sizes, even while the size still matches a common one.
  const [customSize, setCustomSize] = useState(false);
  const [book, setBook] = useState(books[0]?.osis ?? "");
  const [first, setFirst] = useState<FirstPage>("right");
  const [boost, setBoost] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [spread, setSpread] = useState(0);
  const [generation, setGeneration] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [section, setSection] = useState(sections[0]?.id ?? "ot");
  const [asking, setAsking] = useState<"build" | "download" | "publish" | null>(null);
  const [viewing, setViewing] = useState<Checkpoint | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkpoint = shown ? checkpointFor(checkpoints, shown.settings) : undefined;
  const building = checkpoint ? waiting(checkpoint.status) : false;
  const previewWait =
    failed !== null
      ? "failed"
      : preview === null
        ? null
        : waiting(preview.status)
          ? "waiting"
          : preview.status === "failed"
            ? "failed"
            : "done";
  const phase = phaseOf({ form, shown, preview: previewWait, building });
  const images = preview?.status === "done" ? preview.images : 0;
  const controls = controlsOf({ phase, checkpoint, boost, spread, first, images });

  const reload = useCallback(async () => {
    const res = await fetch(api).catch(() => null);
    if (res?.ok) setCheckpoints(((await res.json()) as ReleaseState).checkpoints);
  }, [api]);

  /** Previews a book with settings, saving them as a checkpoint if none has them. */
  const run = useCallback(
    async (
      settings: LayoutSettings | null,
      change: Partial<Pick<Shown, "book" | "boost" | "first">> = {},
    ) => {
      if (!settings) {
        setFailed("invalid-layout");
        return;
      }
      const next: Shown = { settings, book, boost, first, ...change };
      setMenuOpen(false);
      setError(null);
      setFailed(null);
      setShown(next);
      setForm(formOf(settings));
      setBook(next.book);
      setBoost(next.boost);
      setFirst(next.first);
      setPreview({
        checkpointId: "",
        book: next.book,
        boost: next.boost,
        first: next.first,
        status: "queued",
        pages: null,
        images: 0,
        error: null,
      });
      const res = await fetch(`${api}/previews`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(next),
      }).catch(() => null);
      if (!res?.ok) {
        setFailed(res ? await errorCode(res) : "unavailable");
        return;
      }
      const made = (await res.json()) as { checkpoint: Checkpoint; preview: Preview };
      setPreview(made.preview);
      setGeneration((g) => g + 1);
      await reload();
    },
    [api, book, boost, first, reload],
  );

  // The preview at first: the latest checkpoint's settings (made at once if stored), quick mode
  // as this device remembers it.
  const started = useRef(false);
  useEffect(() => {
    if (!hydrated || started.current) return;
    started.current = true;
    let remembered = false;
    try {
      remembered = window.localStorage.getItem(boostKey(handle)) === "1";
    } catch {}
    run(settingsOf(form), { boost: remembered });
  }, [hydrated, handle, form, run]);

  // A preview being made is asked about until it's done.
  useEffect(() => {
    if (!preview?.checkpointId || !waiting(preview.status)) return;
    const timer = setTimeout(async () => {
      const mode = preview.boost ? "boost" : "full";
      const res = await fetch(
        `${api}/checkpoints/${preview.checkpointId}/previews/${preview.book}/${mode}/${preview.first}`,
      ).catch(() => null);
      if (!res?.ok) return setFailed(res ? await errorCode(res) : "unavailable");
      const now = ((await res.json()) as { preview: Preview }).preview;
      setPreview(now);
      if (now.status === "done") {
        setSpread((s) => keepSpread(s, now.first, now.images));
        setGeneration((g) => g + 1);
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [api, preview]);

  // A full build is asked about until it's done; it carries on when the page is left.
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [building, reload]);

  const setField = (change: Partial<SettingsForm>) => setForm((f) => ({ ...f, ...change }));
  const number = (
    name: keyof SettingsForm,
    label: string,
    limits?: string,
    { readOnly = false, step = "any" }: { readOnly?: boolean; step?: string } = {},
  ) => {
    const range = limits ? options.limits[limits] : undefined;
    return (
      <label>
        <span>{label}</span>
        <input
          type="number"
          step={step}
          min={range?.min}
          max={range?.max}
          value={String(form[name])}
          disabled={controls.locked}
          readOnly={readOnly}
          tabIndex={readOnly ? -1 : undefined}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setField({ [name]: v });
          }}
        />
      </label>
    );
  };

  const restore = async (c: Checkpoint) => {
    const current = settingsOf(form);
    const kept = current !== null && checkpointFor(checkpoints, current) !== undefined;
    if (
      !kept &&
      !(await confirmDialog({
        title: t("restoreTitle"),
        message: t("restoreMessage"),
        confirmLabel: t("restore"),
        cancelLabel: t("cancel"),
      }))
    )
      return;
    setViewing(null);
    await run(c.settings);
  };

  const trash = async (c: Checkpoint) => {
    const sure = await confirmDialog({
      title: t("trashTitle"),
      message: t("trashMessage"),
      confirmLabel: t("delete"),
      cancelLabel: t("cancel"),
      danger: true,
    });
    if (!sure) return;
    const res = await fetch(`${api}/checkpoints/${c.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setError(res ? await errorCode(res) : "unavailable");
    setViewing(null);
    await reload();
  };

  const startBuild = async () => {
    if (!checkpoint) return;
    setAsking(null);
    const res = await fetch(`${api}/checkpoints/${checkpoint.id}/build`, { method: "POST" }).catch(
      () => null,
    );
    if (!res?.ok) return setError(res ? await errorCode(res) : "unavailable");
    await reload();
  };

  const toggleBoost = () => {
    try {
      window.localStorage.setItem(boostKey(handle), boost ? "0" : "1");
    } catch {}
    setSpread(0);
    run(settingsOf(form), { boost: !boost });
  };

  const pages = spreadOf(spread, first, images);
  const image = (n: number | null) =>
    n === null || !preview ? (
      <div className="preview-page blank" />
    ) : (
      // biome-ignore lint/performance/noImgElement: a stored page image, not one Next can optimize
      <img
        className="preview-page"
        src={`${api}/checkpoints/${preview.checkpointId}/previews/${preview.book}/${preview.boost ? "boost" : "full"}/${preview.first}/${n}?g=${generation}`}
        alt={t("pageImage", { page: n })}
      />
    );
  const bookName = books.find((b) => b.osis === book)?.name ?? book;
  const presets = options.presets;
  // A size that matches no common one (from a checkpoint, say) is custom too.
  const size = customSize ? "custom" : presetOf(form, presets);

  return (
    <div className="edition-editor build-editor">
      <aside className="edition-aside">
        {head}
        {/* The toolbox: the tools as tabs on top of the chosen tool's panel; *Design*'s and
         *Publishing*'s own tools are a second row in their panels. */}
        <div className="toolbox-frame">
          <div role="toolbar" aria-label={t("tools")} className="build-tools">
            {TOOLS.map((k) => (
              <button
                key={k}
                type="button"
                className="tool-button"
                aria-pressed={tool === k}
                aria-label={t(`tool.${k}`)}
                title={t(`tool.${k}`)}
                disabled={controls.covered || !hydrated}
                onClick={() => setTool(k)}
              >
                <ToolIcon tool={k} />
              </button>
            ))}
          </div>
          <section className="toolbox account-form" aria-labelledby="toolbox-heading">
            {tool !== "history" ? (
              <div role="toolbar" aria-label={t(`subTools.${tool}`)} className="design-tools">
                {SUB_TOOLS[tool].map((k) => (
                  <button
                    key={k}
                    type="button"
                    className="tool-button"
                    aria-pressed={panel === k}
                    aria-label={t(`tool.${k}`)}
                    title={t(`tool.${k}`)}
                    disabled={controls.covered || !hydrated}
                    onClick={() => setSubTool((s) => ({ ...s, [tool]: k }))}
                  >
                    <ToolIcon tool={k} />
                  </button>
                ))}
              </div>
            ) : null}
            <h2 id="toolbox-heading">{t(`tool.${panel}`)}</h2>
            {panel === "page" ? (
              <>
                <label>
                  <span>{t("commonSizes")}</span>
                  <select
                    value={size}
                    disabled={controls.locked}
                    onChange={(e) => {
                      const p = presets.find((x) => x.id === e.currentTarget.value);
                      setCustomSize(!p);
                      if (p) setField({ width: String(p.width), height: String(p.height) });
                    }}
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {t(`presets.${p.id}`)}
                      </option>
                    ))}
                    <option value="custom">{t("custom")}</option>
                  </select>
                </label>
                {/* Typed in only for a custom size; a common size fills them in. */}
                <div className="field-pair">
                  {number("width", t("width"), "width", { readOnly: size !== "custom" })}
                  {number("height", t("height"), "height", { readOnly: size !== "custom" })}
                </div>
              </>
            ) : null}
            {panel === "margins" ? (
              <>
                {number("top", t("top"), "margin")}
                {number("bottom", t("bottom"), "margin")}
                {number("inner", t("inside"), "margin")}
                {number("outer", t("outside"), "margin")}
                {number("gutter", t("gutter"), "gutter")}
                <small>{t("insideHelp")}</small>
              </>
            ) : null}
            {panel === "font" ? (
              <>
                <label>
                  <span>{t("font")}</span>
                  <select
                    value={form.font}
                    disabled={controls.locked}
                    onChange={(e) => setField({ font: e.currentTarget.value })}
                  >
                    {options.fonts.body.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </label>
                {number("fontSize", t("fontSize"), "fontSize", { step: "0.1" })}
                {number("leading", t("leading"), "leading", { step: "0.1" })}
              </>
            ) : null}
            {panel === "paper" ? (
              <>
                <label>
                  <span>{t("binding")}</span>
                  <select
                    value={form.binding}
                    disabled={controls.locked}
                    onChange={(e) =>
                      setField({ binding: e.currentTarget.value as SettingsForm["binding"] })
                    }
                  >
                    {options.bindings.map((b) => (
                      <option key={b} value={b}>
                        {t(`bindings.${b}`)}
                      </option>
                    ))}
                  </select>
                </label>
                {number("caliper", t("caliper"), "caliper")}
                <small>{t("caliperHelp")}</small>
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={form.color}
                    disabled={controls.locked}
                    onChange={(e) => setField({ color: e.currentTarget.checked })}
                  />
                  <span>{t("color")}</span>
                </label>
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={form.bleed}
                    disabled={controls.locked}
                    onChange={(e) => setField({ bleed: e.currentTarget.checked })}
                  />
                  <span>{t("bleed")}</span>
                </label>
                <small>{t("bleedHelp")}</small>
              </>
            ) : null}
            {panel === "downloads" ? (
              <div className="build-actions">
                {controls.buildFailed ? (
                  <p role="alert" className="error">
                    {t("buildFailed")}
                  </p>
                ) : null}
                {controls.hasPdf && checkpoint ? (
                  <>
                    <dl className="build-results" aria-label={t("results")}>
                      <dt>{t("resultPages")}</dt>
                      <dd>{checkpoint.pages}</dd>
                      <dt>{t("resultSpine")}</dt>
                      <dd>{t("mm", { value: checkpoint.spine ?? 0 })}</dd>
                      <dt>{t("resultInside")}</dt>
                      <dd>{t("mm", { value: checkpoint.innerMargin ?? 0 })}</dd>
                      <dt>{t("resultRenderer")}</dt>
                      <dd>{checkpoint.renderer}</dd>
                    </dl>
                    <div className="actions">
                      <button
                        type="button"
                        className="action-button secondary"
                        aria-haspopup="dialog"
                        disabled={controls.buildOff}
                        onClick={() => setAsking("download")}
                      >
                        {t("download")}
                      </button>
                      <button
                        type="button"
                        className="action-button"
                        aria-haspopup="dialog"
                        disabled={controls.publishOff}
                        onClick={() => setAsking("publish")}
                      >
                        {t("publish")}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p>{t("buildIntro")}</p>
                    <button
                      type="button"
                      className="action-button"
                      aria-haspopup="dialog"
                      disabled={controls.buildOff || !checkpoint}
                      onClick={() => setAsking("build")}
                    >
                      {t("buildPdf")}
                    </button>
                  </>
                )}
              </div>
            ) : null}
            {panel === "history" ? (
              <ul className="checkpoints">
                {checkpoints.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-current={checkpoint?.id === c.id ? "true" : undefined}
                      disabled={controls.locked}
                      onClick={() => setViewing(c)}
                    >
                      <LocalDateTime at={c.createdAt} />
                      <span>
                        {t("size", {
                          width: c.settings.format.width,
                          height: c.settings.format.height,
                        })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </div>
        {error ? (
          <p role="alert" className="error">
            {text(error)}
          </p>
        ) : null}
      </aside>
      <div className="edition-main">
        {crumbs}
        {/* The preview pane: a header toolbar with the book, the page turns and the preview modes. */}
        <section className="preview-pane" aria-label={t("preview")}>
          <div className="preview-bar">
            <div className="preview-book">
              <h2>
                <button
                  type="button"
                  aria-expanded={menuOpen}
                  disabled={controls.locked}
                  onClick={() => setMenuOpen((o) => !o)}
                >
                  {bookName}
                </button>
              </h2>
              {boost ? (
                <span className="page-count muted" title={t("boostCount")}>
                  {t("pageCount", { pages: 2 })}
                </span>
              ) : preview?.pages ? (
                <span className="page-count">{t("pageCount", { pages: preview.pages })}</span>
              ) : null}
              {menuOpen ? (
                <div className="book-picker">
                  <div role="tablist" aria-label={t("booksBySection")}>
                    {sections.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        role="tab"
                        aria-selected={section === s.id}
                        onClick={() => setSection(s.id)}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <div role="tabpanel">
                    {sections
                      .find((s) => s.id === section)
                      ?.books.map((b) => (
                        <button
                          key={b.osis}
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setSpread(0);
                            run(settingsOf(form), { book: b.osis });
                          }}
                        >
                          {b.name}
                        </button>
                      ))}
                  </div>
                </div>
              ) : null}
            </div>
            <div className="preview-turn">
              <button
                type="button"
                className="turn"
                aria-label={t("previousPage")}
                disabled={controls.prevOff}
                onClick={() => setSpread((s) => s - 1)}
              >
                ‹
              </button>
              <button
                type="button"
                className="turn"
                aria-label={t("nextPage")}
                disabled={controls.nextOff}
                onClick={() => setSpread((s) => s + 1)}
              >
                ›
              </button>
            </div>
            <div className="preview-modes">
              {/* The help icon is a button, so it sits beside the label rather than in it. */}
              <div className="boost-field">
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={boost}
                    disabled={controls.boostOff || !hydrated}
                    onChange={toggleBoost}
                  />
                  <span>{t("boost")}</span>
                </label>
                <HelpTip label={t("boostHelpLabel")}>{t("boostHelp")}</HelpTip>
              </div>
              <fieldset aria-label={t("pageView")} className="page-view">
                {(["left", "right"] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    className="tool-button"
                    aria-pressed={first === side}
                    aria-label={t(`first.${side}`)}
                    title={t(`first.${side}`)}
                    disabled={controls.locked}
                    onClick={() => run(settingsOf(form), { first: side })}
                  >
                    <svg
                      aria-hidden="true"
                      width="26"
                      height="20"
                      viewBox="0 0 26 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    >
                      <rect
                        x="1"
                        y="1"
                        width="11"
                        height="18"
                        fill={side === "left" ? "currentColor" : "none"}
                      />
                      <rect
                        x="14"
                        y="1"
                        width="11"
                        height="18"
                        fill={side === "right" ? "currentColor" : "none"}
                      />
                    </svg>
                  </button>
                ))}
              </fieldset>
            </div>
          </div>
          <fieldset aria-label={t("previewPages")} className="preview">
            <div className="preview-spread">
              {image(pages.left)}
              {image(pages.right)}
              {phase === "stale" ? (
                <div className="preview-over">
                  <button
                    type="button"
                    className="action-button"
                    onClick={() => run(settingsOf(form))}
                  >
                    {t("regenerate")}
                  </button>
                </div>
              ) : null}
              {phase === "previewFailed" ? (
                <div role="alert" className="preview-over">
                  <p>{failed && failed !== "unavailable" ? text(failed) : t("previewFailed")}</p>
                  <button
                    type="button"
                    className="action-button"
                    onClick={() => run(settingsOf(form))}
                  >
                    {t("tryAgain")}
                  </button>
                </div>
              ) : null}
              {phase === "generating" ? (
                <div className="preview-over" role="status" aria-label={t("generating")}>
                  <span className="spinner" aria-hidden="true" />
                </div>
              ) : null}
            </div>
          </fieldset>
        </section>
      </div>
      {building ? (
        <div role="status" className="build-wait cover">
          <span className="spinner" aria-hidden="true" />
          <p>{t("building")}</p>
        </div>
      ) : null}
      {asking === "build" ? (
        <Modal title={t("buildPdf")} closeLabel={t("close")} onClose={() => setAsking(null)}>
          <p>{t("buildWarning")}</p>
          <div className="actions">
            <button
              type="button"
              className="action-button secondary"
              onClick={() => setAsking(null)}
            >
              {t("cancel")}
            </button>
            <button type="button" className="action-button" onClick={startBuild}>
              {t("buildPdf")}
            </button>
          </div>
        </Modal>
      ) : null}
      {asking === "download" && checkpoint ? (
        <DownloadModal
          base={`${api}/checkpoints/${checkpoint.id}/files`}
          onClose={() => setAsking(null)}
          onDownload={(f) => {
            if (f === "cover") return;
            // The download marks it; the list says so once the file has been sent.
            setTimeout(reload, 1500);
          }}
        />
      ) : null}
      {asking === "publish" && checkpoint ? (
        <PublishModal
          api={api}
          checkpoint={checkpoint.id}
          declaration={state.declaration}
          back={back}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {viewing ? (
        <Modal
          title={new Date(viewing.createdAt).toLocaleString()}
          closeLabel={t("close")}
          onClose={() => setViewing(null)}
        >
          <CheckpointDetails settings={viewing.settings} presets={presets} />
          <div className="actions">
            <button type="button" className="action-button" onClick={() => restore(viewing)}>
              {t("restore")}
            </button>
            <button
              type="button"
              className="action-button danger"
              disabled={checkpoint?.id === viewing.id}
              onClick={() => trash(viewing)}
            >
              {t("delete")}
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

/** *Publish*: the declaration form; *Publish* stays off until it's named and the box is ticked. */
function PublishModal({
  api,
  checkpoint,
  declaration,
  back,
  onClose,
}: {
  api: string;
  checkpoint: string;
  declaration: number;
  back: string;
  onClose: () => void;
}) {
  const t = useTranslations("printing");
  const text = useErrorText();
  const [name, setName] = useState("");
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title={t("publishTitle")} closeLabel={t("close")} onClose={onClose}>
      <form
        className="account-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const res = await fetch(`${api}/publish`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ checkpoint, name: name.trim(), declaration, accepted: true }),
          }).catch(() => null);
          if (res?.ok) return window.location.assign(back);
          setError(text(res ? await errorCode(res) : "unavailable"));
          setBusy(false);
        }}
      >
        <p className="warning">{t("publishWarning")}</p>
        <label>
          <span>{t("publicationName")}</span>
          <input
            name="name"
            required
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
          />
        </label>
        <label className="choice">
          <input
            type="checkbox"
            checked={declared}
            onChange={(e) => setDeclared(e.currentTarget.checked)}
          />
          <span>{t("declaration")}</span>
        </label>
        {error ? (
          <p role="alert" className="error">
            {error}
          </p>
        ) : null}
        <div className="actions">
          <button type="button" className="action-button secondary" onClick={onClose}>
            {t("cancel")}
          </button>
          <button
            type="submit"
            className="action-button"
            disabled={busy || !name.trim() || !declared}
          >
            {t("publish")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** A checkpoint's settings, all of them, named as the tools name them. */
function CheckpointDetails({
  settings,
  presets,
}: {
  settings: LayoutSettings;
  presets: LayoutOptions["presets"];
}) {
  const t = useTranslations("printing");
  const f = settings.format;
  const preset = presetOf(formOf(settings), presets);
  const mm = (value: number) => t("mm", { value });
  const groups: [string, [string, string][]][] = [
    [
      t("tool.page"),
      [
        [t("width"), mm(f.width)],
        [t("height"), mm(f.height)],
        [t("commonSizes"), preset === "custom" ? t("custom") : t(`presets.${preset}`)],
      ],
    ],
    [
      t("tool.margins"),
      [
        [t("top"), mm(f.margins.top)],
        [t("bottom"), mm(f.margins.bottom)],
        [t("inside"), mm(f.margins.inner)],
        [t("outside"), mm(f.margins.outer)],
        [t("gutter"), mm(f.gutter)],
      ],
    ],
    [
      t("tool.font"),
      [
        [t("font"), settings.fonts.body],
        [t("fontSize"), t("points", { value: f.fontSize })],
        [t("leading"), t("points", { value: f.leading })],
      ],
    ],
    [
      t("tool.paper"),
      [
        [t("binding"), t(`bindings.${f.binding}`)],
        [t("caliper"), t("perPage", { value: f.caliper })],
        [t("color"), f.color ? t("yes") : t("no")],
        [t("bleedShort"), f.bleed > 0 ? mm(f.bleed) : t("none")],
      ],
    ],
  ];
  return (
    <div className="checkpoint-details">
      {groups.map(([title, rows]) => (
        <section key={title}>
          <h3>{title}</h3>
          <dl>
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

/** The tools' icons, as the wireframes draw them. */
function ToolIcon({ tool }: { tool: Tool | SubTool }) {
  return (
    <svg
      aria-hidden="true"
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      {tool === "design" ? (
        <>
          <path d="M3 21l3.5-1 11-11-2.5-2.5-11 11z" />
          <path d="M14 6.5l2.5 2.5" />
          <path d="M13 21h8" />
        </>
      ) : null}
      {tool === "page" ? <rect x="5" y="3" width="14" height="18" /> : null}
      {tool === "margins" ? (
        <>
          <rect x="5" y="3" width="14" height="18" />
          <rect x="8" y="6" width="8" height="12" strokeDasharray="2 2" />
        </>
      ) : null}
      {tool === "font" ? (
        <>
          <path d="M5 20L12 4l7 16" />
          <path d="M8 14h8" />
        </>
      ) : null}
      {tool === "publishing" ? (
        <>
          <path d="M6 9V3h12v6" />
          <rect x="3" y="9" width="18" height="8" rx="1" />
          <path d="M7 14h10v7H7z" />
        </>
      ) : null}
      {tool === "downloads" ? (
        <>
          <path d="M12 3v12" />
          <path d="M7 10l5 5 5-5" />
          <path d="M4 19h16" />
        </>
      ) : null}
      {tool === "paper" ? (
        <>
          <path d="M4 5h7a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4z" />
          <path d="M20 5h-7a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h7z" />
        </>
      ) : null}
      {tool === "history" ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 3" />
        </>
      ) : null}
    </svg>
  );
}
