"use client";

import { confirmDialog } from "@scripturetips/dialogs";
import { useTranslations } from "next-intl";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Modal } from "../annotations/Modal.tsx";
import { errorCode, useErrorText } from "../compilations/errors.ts";
import { LocalDateTime } from "../dates.tsx";
import { useHydrated } from "../hydrated.ts";
import { HelpTip } from "../ui/HelpTip.tsx";
import { ArrangeView } from "./ArrangeView.tsx";
import type {
  Checkpoint,
  LayoutOptions,
  LayoutSettings,
  PreviewChapters,
  ReleaseContentView,
  ReleaseState,
} from "./api.ts";
import type { BookChoice } from "./buildEditor.ts";
import {
  boostKey,
  CALIBRATION_RANGE,
  calibrationKey,
  checkpointFor,
  controlsOf,
  DEFAULT_VIEW,
  type FirstPage,
  formOf,
  inUnit,
  keepSpread,
  type MovableState,
  type PreviewView,
  paperFits,
  phaseOf,
  presetOf,
  printFormOf,
  readCalibration,
  readView,
  type SettingsForm,
  type Shown,
  settingsOf,
  sheetOf,
  sizeText,
  spreadOf,
  UNITS,
  type Unit,
  viewKey,
  withLeftOut,
  ZOOMS,
  type Zoom,
} from "./buildEditor.ts";
import { type ContentPanel, ContentTool, type ShownPages } from "./ContentTool.tsx";
import { PDF_FILES, type PdfName, pdfFilesFor } from "./DownloadButton.tsx";
import type { PictureSelection } from "./FlipView.tsx";
import { MeasureInput, usePresetLabel } from "./measure.tsx";
import {
  HEAD_POSITIONS,
  type HeadPosition,
  NUMBER_POSITIONS,
  type NumberPosition,
} from "./positions.ts";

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

type Tool = "content" | "design" | "history" | "downloads";
const TOOLS: readonly Tool[] = ["content", "design", "history", "downloads"];
/** The tools that are a panel of their own, with no second row. */
type Single = "history";
const isSingle = (tool: Tool): tool is Single =>
  tool !== "content" && tool !== "design" && tool !== "downloads";
/** The tools that group others, each with its own, in a second row at the top of its panel. */
type Group = Exclude<Tool, Single>;
type SubTool = ContentPanel | "margins" | "font" | "arrange" | "image" | "download";
/**
 * What a tool's panel shows: one of *Content*'s tools (*Books*, *Annotations*, *Translator's
 * notes*), one of *Design*'s (*Page*, with the page numbers, and *Font*), *History*, or one of *Export
 * PDF*'s: *Arrange pages* and *Download*.
 */
type Panel = SubTool | "history";
const SUB_TOOLS: Record<Group, readonly SubTool[]> = {
  content: ["books", "annotations", "notes", "page"],
  design: ["margins", "font"],
  downloads: ["arrange", "image", "download"],
};
/** A single tool's panel. */
const panelOf = (tool: Single): Panel => tool;

const waiting = (status: string) => status === "queued" || status === "building";

/**
 * A draft release's build editor (book-designer.md §8): the print settings in tools on the left,
 * with quick mode, *Generate pages* and, once it's built, its results, *Download PDF* and *Publish*;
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
  unit,
  back,
}: {
  head: ReactNode;
  crumbs: ReactNode;
  state: ReleaseState;
  options: LayoutOptions;
  sections: BookChoice[];
  handle: string;
  /** The account's preferred unit: the guides' and ruler's until one is picked on this device. */
  unit: "mm" | "in";
  /** Where publishing goes: the release, now locked. */
  back: string;
}) {
  const paperNames = useTranslations("documents");
  const t = useTranslations("printing");
  const text = useErrorText();
  const hydrated = useHydrated();
  const release = state.release.id;
  const api = `/api/releases/${release}`;
  const books = useMemo(() => sections.flatMap((s) => s.books), [sections]);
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
    content: "books",
    design: "margins",
    downloads: "arrange",
  });
  // The picture page being worked on, chosen in the arranging view; choosing one opens *Image*.
  const [picture, setPicture] = useState<PictureSelection | null>(null);
  const choosePicture = (page: PictureSelection | null) => {
    setPicture(page);
    if (!page) return;
    setTool("downloads");
    setSubTool((s) => ({ ...s, downloads: "image" }));
  };
  // The panel shown: *Design*'s chosen tool, *Paper and binding*, *History* or *Export PDF*.
  // Under 72rem: the *Tools* menu, and the tool it opened in a modal.
  const [toolsOpen, setToolsOpen] = useState(false);
  // The preview's zoom: both pages across the pane, one page across it, or as printed.
  const [zoom, setZoom] = useState<Zoom>(DEFAULT_VIEW.zoom);
  // The guides along the pages' edges, and the movable ruler (the footer's toggles).
  const [guides, setGuides] = useState<PreviewView["guides"]>(DEFAULT_VIEW.guides);
  const [movable, setMovable] = useState<MovableState>(DEFAULT_VIEW.ruler);
  // The screen's calibration: how much larger a CSS millimeter is drawn at *Actual size*.
  const [calibration, setCalibration] = useState(1);
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number } | null>(null);
  const [toolModal, setToolModal] = useState<Panel | null>(null);
  const toolsMenu = useRef<HTMLDivElement>(null);
  // The menu closes on Escape or a press outside it.
  useEffect(() => {
    if (!toolsOpen) return;
    const outside = (e: PointerEvent) => {
      if (!toolsMenu.current?.contains(e.target as Node)) setToolsOpen(false);
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setToolsOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [toolsOpen]);
  // *Custom* chosen in Page size, even while the size still matches a common one.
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
  const [asking, setAsking] = useState<"build" | "publish" | null>(null);
  const [viewing, setViewing] = useState<Checkpoint | null>(null);
  const [error, setError] = useState<string | null>(null);
  // What the release holds, for *Content* (book-designer.md §8).
  const [held, setHeld] = useState<ReleaseContentView | null>(null);
  useEffect(() => {
    let gone = false;
    fetch(`${api}/content`)
      .then(async (res) => (res.ok ? ((await res.json()) as ReleaseContentView) : null))
      .catch(() => null)
      .then((v) => {
        if (!gone && v) setHeld(v);
      });
    return () => {
      gone = true;
    };
  }, [api]);

  const checkpoint = shown ? checkpointFor(checkpoints, shown.settings) : undefined;
  const built = checkpoint?.status === "done";
  // The built PDFs' sizes in bytes, for *Export PDF*.
  const [sizes, setSizes] = useState<Partial<Record<PdfName, number | null>>>({});
  // The PDFs being made again with an arrangement (book-designer.md §6.6): the editor is
  // covered, as for a build.
  const remaking =
    checkpoint?.arrangement.status === "queued" || checkpoint?.arrangement.status === "building";
  const building = checkpoint ? waiting(checkpoint.status) || remaking : false;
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
  // *Download* waits for a build to be made: the first, or after the settings changed.
  const downloadOff = !built || controls.buildOff || checkpoint?.needsBuild === true;
  // *Image* works on the picture page chosen in the arranging view: off until one is.
  const imageOff = !picture || downloadOff;
  const panel: Panel = isSingle(tool)
    ? panelOf(tool)
    : tool === "downloads" &&
        ((subTool.downloads === "download" && downloadOff) ||
          (subTool.downloads === "image" && imageOff))
      ? "arrange"
      : subTool[tool];
  // The arrangement fills the main column once the PDF is built, while the settings still match;
  // *Image* works on a page of it, so it stays.
  const showArrange = (panel === "arrange" || panel === "image") && built && !controls.buildOff;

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
      // Only a ticked book is previewed: the first that is, if this one isn't.
      const ticked = books.filter((b) => !settings.content?.books?.includes(b.osis));
      const asked = change.book ?? book;
      const fallback = ticked[0]?.osis;
      if (!fallback) {
        setFailed("nothing-ticked");
        return;
      }
      const next: Shown = {
        settings,
        boost,
        first,
        ...change,
        book: ticked.some((b) => b.osis === asked) ? asked : fallback,
      };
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
    [api, book, books, boost, first, reload],
  );

  // The preview at first: the latest checkpoint's settings (made at once if stored), quick mode
  // and the view (zoom, first page, guides, ruler) as this device remembers them.
  const started = useRef(false);
  // The remembered view has been read, so changes to it are stored.
  const [viewRead, setViewRead] = useState(false);
  useEffect(() => {
    if (!hydrated || started.current) return;
    started.current = true;
    let remembered = false;
    let view = readView(null, unit);
    try {
      remembered = window.localStorage.getItem(boostKey(handle)) === "1";
      view = readView(window.localStorage.getItem(viewKey(handle)), unit);
      setCalibration(readCalibration(window.localStorage.getItem(calibrationKey(handle))));
    } catch {}
    setZoom(view.zoom);
    setGuides(view.guides);
    setMovable(view.ruler);
    setViewRead(true);
    run(settingsOf(form), { boost: remembered, first: view.first });
  }, [hydrated, handle, unit, form, run]);

  // The view, remembered on this device for this user once it has been read.
  useEffect(() => {
    if (!viewRead) return;
    const view: PreviewView = { zoom, first, guides, ruler: movable };
    try {
      window.localStorage.setItem(viewKey(handle), JSON.stringify(view));
    } catch {}
  }, [viewRead, handle, zoom, first, guides, movable]);

  // The calibration, remembered on this device for this user once it has been read.
  useEffect(() => {
    if (!viewRead) return;
    try {
      window.localStorage.setItem(calibrationKey(handle), String(calibration));
    } catch {}
  }, [viewRead, handle, calibration]);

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

  // The PDFs being made again with an arrangement (book-designer.md §6.6): followed until done.
  useEffect(() => {
    if (!remaking) return;
    const timer = setInterval(reload, 2000);
    return () => clearInterval(timer);
  }, [remaking, reload]);

  // The sizes of the PDFs, once the checkpoint's are built.
  const builtId = checkpoint?.status === "done" && checkpoint.ready ? checkpoint.id : null;
  useEffect(() => {
    setSizes({});
    if (!builtId) return;
    let live = true;
    (async () => {
      const res = await fetch(`${api}/checkpoints/${builtId}/files`).catch(() => null);
      if (!res?.ok || !live) return;
      const { files } = (await res.json()) as { files: Record<string, number | null> };
      if (live) setSizes(Object.fromEntries(PDF_FILES.map((f) => [f, files[`${f}.pdf`] ?? null])));
    })();
    return () => {
      live = false;
    };
  }, [api, builtId]);

  // A full build is asked about until it's done; it carries on when the page is left.
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [building, reload]);

  const setField = (change: Partial<SettingsForm>) => setForm((f) => ({ ...f, ...change }));
  // The form's print fields are the shown checkpoint's own: kept in step with it, so a new
  // checkpoint made from the form is bound as the shown one is.
  const printKey = checkpoint ? JSON.stringify(checkpoint.print) : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when its print settings change.
  useEffect(() => {
    if (!checkpoint) return;
    setForm((f) => ({ ...f, ...printFormOf(checkpoint.print) }));
  }, [printKey]);
  // Binding, paper thickness and booklets are saved on the checkpoint at once, with no new preview.
  // A built book's arrangement or print settings changed: its PDFs are made again from the kept
  // text. A binding that sets the text differently needs a whole build instead.
  const needsBuild = !built || checkpoint?.needsBuild === true;
  const needsMaking = built && !needsBuild && checkpoint?.ready === false && !remaking;
  const makeFiles = async () => {
    if (!checkpoint) return;
    setError(null);
    const res = await fetch(`${api}/checkpoints/${checkpoint.id}/arrange`, {
      method: "POST",
    }).catch(() => null);
    if (!res?.ok) setError(res ? await errorCode(res) : "unavailable");
    await reload();
  };
  const [designSlot, setDesignSlot] = useState<HTMLElement | null>(null);
  const sheetsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savePrint = async (change: Partial<SettingsForm>) => {
    const next = { ...form, ...change };
    // Perfect and case bindings set the inside margin by the page count (dynamic), the others
    // don't (static): moving between them on a built book forces a new build.
    const dynamic = (b: string) => b === "perfect" || b === "case";
    if (
      checkpoint?.status === "done" &&
      !checkpoint.needsBuild &&
      dynamic(checkpoint.print.binding) !== dynamic(next.binding) &&
      !(await confirmDialog({
        title: t("rebuildTitle"),
        message: t("rebuildMessage"),
        confirmLabel: t("rebuildContinue"),
        cancelLabel: t("cancel"),
      }))
    )
      return;
    setField(change);
    const s = checkpoint ? settingsOf(next) : null;
    if (!checkpoint || !s) return;
    const { binding, caliper, booklet } = s.format;
    const res = await fetch(`${api}/checkpoints/${checkpoint.id}/print`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ binding, caliper, ...(booklet ? { booklet } : {}) }),
    }).catch(() => null);
    if (!res?.ok) {
      setError(res ? await errorCode(res) : "unavailable");
      await reload();
      return;
    }
    setError(null);
    await reload();
  };
  // A saddle-stitched book's sheets are this paper until another is chosen.
  // A width and height in mm, in the account's preferred unit, for the sheet paper's words.
  const measured = (width: number, height: number) => ({
    width: inUnit(width, unit),
    height: inUnit(height, unit),
    unit,
  });
  const presetLabel = usePresetLabel(unit);
  const sheet = sheetOf(form, options.booklet.papers);
  // Typing in a booklet field keeps the paper shown, so it's sent with the settings.
  // `save`: a choice from a list is saved on the checkpoint at once, typed numbers when left.
  const setSheet = (change: Partial<SettingsForm>, save = false) =>
    save ? savePrint({ ...sheet, ...change }) : setField({ ...sheet, ...change });
  const sheetFits = paperFits(
    { width: Number(sheet.sheetWidth), height: Number(sheet.sheetHeight) },
    Number(form.width),
    Number(form.height),
  );
  const number = (
    name: keyof SettingsForm,
    label: string,
    limits?: string,
    {
      readOnly = false,
      step = "any",
      help,
      onCommit,
    }: {
      readOnly?: boolean;
      step?: string;
      help?: { label: string; text: string };
      onCommit?: () => void;
    } = {},
  ) => {
    const range = limits ? options.limits[limits] : undefined;
    const props = {
      type: "number",
      step,
      min: range?.min,
      max: range?.max,
      value: String(form[name]),
      disabled: controls.locked,
      readOnly,
      tabIndex: readOnly ? -1 : undefined,
      onBlur: onCommit,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        setField({ [name]: e.currentTarget.value });
      },
    } as const;
    // A help icon is a button, which a label can't hold: the label and the icon sit side by side.
    return help ? (
      <div className="field">
        <span className="field-label">
          <label htmlFor={`field-${name}`}>{label}</label>
          <HelpTip label={help.label}>{help.text}</HelpTip>
        </span>
        <input {...props} id={`field-${name}`} />
      </div>
    ) : (
      <label>
        <span>{label}</span>
        <input {...props} />
      </label>
    );
  };
  // A margin or the space between columns, in the account's unit (the form holds mm).
  const length = (
    name: "top" | "bottom" | "inner" | "outer" | "gutter",
    label: "top" | "bottom" | "inside" | "outside" | "gutter",
    limits = "margin",
  ) => (
    <MeasureInput
      label={t(label, { unit })}
      mm={String(form[name])}
      unit={unit}
      onMm={(mm) => setField({ [name]: mm })}
      min={options.limits[limits]?.min}
      max={options.limits[limits]?.max}
      disabled={controls.locked}
    />
  );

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
    // The tool's modal (under 72rem) would cover the editor's waiting spinner.
    setToolModal(null);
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
  // The chapters on each of the preview's pages, for *Notes on this page*: null for a preview made
  // before they were kept.
  const [chapters, setChapters] = useState<PreviewChapters | null | undefined>(undefined);
  const previewKey =
    preview?.status === "done"
      ? `${preview.checkpointId}/previews/${preview.book}/${preview.boost ? "boost" : "full"}/${preview.first}`
      : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again for each preview made
  useEffect(() => {
    setChapters(undefined);
    if (!previewKey) return;
    let live = true;
    fetch(`${api}/checkpoints/${previewKey}/chapters?g=${generation}`)
      .then((res) =>
        res.ok ? (res.json() as Promise<{ chapters: PreviewChapters | null }>) : null,
      )
      .then((r) => {
        if (live) setChapters(r ? r.chapters : null);
      })
      .catch(() => {
        if (live) setChapters(null);
      });
    return () => {
      live = false;
    };
  }, [api, previewKey, generation]);
  const shownPages = pagesShown(preview, chapters, pages);
  // Zoomed in, a new spread starts at its first page (its right one when the left is blank).
  const leftBlank = pages.left === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the spread or zoom changes
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = leftBlank ? el.scrollWidth : 0;
  }, [spread, zoom, leftBlank]);
  // The page as printed: its trim size plus the bleed on each side, as the preview images are.
  const printed = shown?.settings.format;
  // At *Actual size*, scaled by the screen's calibration.
  const actualWidth = printed
    ? `${(printed.width + 2 * printed.bleed) * calibration}mm`
    : undefined;
  const rulers = guides.on && printed && images > 0 ? { ...printed, unit: guides.unit } : null;
  const image = (n: number | null) =>
    n === null || !preview ? (
      <div className="preview-page blank" />
    ) : (
      // biome-ignore lint/performance/noImgElement: a stored page image, not one Next can optimize
      <img
        className="preview-page"
        draggable={false}
        src={`${api}/checkpoints/${preview.checkpointId}/previews/${preview.book}/${preview.boost ? "boost" : "full"}/${preview.first}/${n}?g=${generation}`}
        alt={t("pageImage", { page: n })}
      />
    );
  const bookName = books.find((b) => b.osis === book)?.name ?? book;
  const presets = options.presets;
  // A size that matches no common one (from a checkpoint, say) is custom too.
  const size = customSize ? "custom" : presetOf(form, presets);

  /** A tool's fields and actions: in the left column's toolbox, or in a modal under 72rem. */
  const panelContent = (p: Panel) => (
    <>
      {p === "books" || p === "annotations" || p === "notes" || p === "page" ? (
        <ContentTool
          panel={p}
          api={api}
          sections={sections}
          view={held}
          value={form.content}
          onChange={(content) => setField({ content })}
          onImported={(view, added) => {
            setHeld(view);
            // The API left the import out of the checkpoints made before it: the settings shown
            // are one of them.
            setShown((s) => (s ? { ...s, settings: withLeftOut(s.settings, added) } : s));
            reload();
          }}
          disabled={controls.locked}
          draft={state.release.publishedAt === null}
          pages={shownPages}
        />
      ) : null}
      {p === "margins" ? (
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
                  {presetLabel(p)}
                </option>
              ))}
              <option value="custom">{t("custom")}</option>
            </select>
          </label>
          {/* Typed in only for a custom size; a common size fills them in. */}
          <div className="field-pair">
            {(["width", "height"] as const).map((k) => (
              <MeasureInput
                key={k}
                label={t(k, { unit })}
                mm={form[k]}
                unit={unit}
                onMm={(mm) => setField({ [k]: mm })}
                min={options.limits[k]?.min}
                max={options.limits[k]?.max}
                readOnly={size !== "custom"}
                disabled={controls.locked}
              />
            ))}
          </div>
          <h3 className="toolbox-subheading">
            {t("marginsHeading")}
            <HelpTip label={t("insideHelpLabel")}>{t("insideHelp")}</HelpTip>
          </h3>
          {/* Two columns, each half the width: top and bottom on the left, inside and outside on
              the right; the space between the columns alone below, at the left. */}
          <div className="field-pair margins-grid">
            <div className="margin-column">
              {length("top", "top")}
              {length("bottom", "bottom")}
            </div>
            <div className="margin-column">
              {length("inner", "inside")}
              {length("outer", "outside")}
            </div>
          </div>
          <div className="field-pair">{length("gutter", "gutter", "gutter")}</div>
          <div className="help-row">
            <label className="choice">
              <input
                type="checkbox"
                checked={form.bleed}
                disabled={controls.locked}
                onChange={(e) => setField({ bleed: e.currentTarget.checked })}
              />
              <span>{t("bleed")}</span>
            </label>
            <HelpTip label={t("bleedHelpLabel")}>{t("bleedHelp")}</HelpTip>
          </div>
          {/* The page numbers and the running head, under the margins they sit in. */}
          <h3 className="toolbox-subheading">{t("tool.numbers")}</h3>
          <label>
            <span>{t("numbersAt")}</span>
            <select
              value={form.numbers}
              disabled={controls.locked}
              onChange={(e) => {
                const numbers = e.currentTarget.value as NumberPosition;
                // The running head moves out of the page number's way.
                const head =
                  numbers === form.head
                    ? (HEAD_POSITIONS.find((h) => h !== numbers) ?? form.head)
                    : form.head;
                setField({ numbers, head });
              }}
            >
              {NUMBER_POSITIONS.map((v) => (
                <option key={v} value={v}>
                  {t(`positions.${v}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t("headAt")}</span>
            <select
              value={form.head}
              disabled={controls.locked}
              onChange={(e) => setField({ head: e.currentTarget.value as HeadPosition })}
            >
              {HEAD_POSITIONS.filter((v) => v !== form.numbers).map((v) => (
                <option key={v} value={v}>
                  {t(`positions.${v}`)}
                </option>
              ))}
            </select>
          </label>
          <small>{t("numbersHelp")}</small>
        </>
      ) : null}
      {p === "font" ? (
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
      {p === "arrange" ? (
        <>
          <label>
            <span>{t("binding")}</span>
            <select
              value={form.binding}
              disabled={controls.locked}
              onChange={(e) =>
                setSheet({ binding: e.currentTarget.value as SettingsForm["binding"] }, true)
              }
            >
              {options.bindings.map((b) => (
                <option key={b} value={b}>
                  {t(`bindings.${b}`)}
                </option>
              ))}
            </select>
          </label>
          {form.binding === "saddle" ? (
            <>
              <div className="field-pair">
                <label>
                  <span>{t("bookletSheets")}</span>
                  <input
                    type="number"
                    step="1"
                    min={options.booklet.sheets.min}
                    max={options.booklet.sheets.max}
                    value={form.sheets}
                    disabled={controls.locked}
                    onChange={(e) => {
                      // Saved as it's changed (the arrows don't leave the field), after a pause.
                      const sheets = e.currentTarget.value;
                      setSheet({ sheets });
                      if (sheetsTimer.current) clearTimeout(sheetsTimer.current);
                      sheetsTimer.current = setTimeout(() => savePrint({ ...sheet, sheets }), 500);
                    }}
                    onBlur={() => savePrint({})}
                  />
                </label>
                {/* A booklet's pages (4 to a sheet) times the paper's thickness a page. */}
                <div className="field">
                  <span className="field-label">{t("bookletThickness")}</span>
                  <output className="field-output">
                    {t("mm", {
                      value:
                        Math.round(
                          (Number(form.sheets) || 0) * 4 * (Number(form.caliper) || 0) * 100,
                        ) / 100,
                    })}
                  </output>
                </div>
              </div>
              <label>
                <span>{t("bookletPaper")}</span>
                <select
                  value={sheet.paper}
                  disabled={controls.locked}
                  onChange={(e) => {
                    const p = options.booklet.papers.find((x) => x.id === e.currentTarget.value);
                    setSheet(
                      p
                        ? {
                            paper: p.id,
                            sheetWidth: String(p.width),
                            sheetHeight: String(p.height),
                          }
                        : { paper: "custom" },
                      true,
                    );
                  }}
                >
                  {options.booklet.papers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {t("paperOption", {
                        name: paperNames(`paper.${p.id}`),
                        ...measured(p.width, p.height),
                      })}
                    </option>
                  ))}
                  <option value="custom">{t("custom")}</option>
                </select>
              </label>
              {/* Typed in only for a custom paper; a named one fills them in. */}
              <div className="field-pair">
                {(["sheetWidth", "sheetHeight"] as const).map((k) => {
                  const custom = sheet.paper === "custom";
                  return (
                    <label key={k}>
                      <span>{t(k === "sheetWidth" ? "width" : "height", { unit: "mm" })}</span>
                      <input
                        type="number"
                        step="any"
                        min={options.booklet.paper.min}
                        max={options.booklet.paper.max}
                        value={sheet[k]}
                        disabled={controls.locked}
                        readOnly={!custom}
                        tabIndex={custom ? undefined : -1}
                        aria-invalid={sheetFits ? undefined : true}
                        aria-describedby={sheetFits ? undefined : "sheet-paper-error"}
                        onChange={(e) => setSheet({ [k]: e.currentTarget.value })}
                        onBlur={() => savePrint({})}
                      />
                    </label>
                  );
                })}
              </div>
              {sheetFits ? null : (
                <p id="sheet-paper-error" role="alert" className="error">
                  {t("sheetPaperTooSmall", measured(2 * Number(form.width), Number(form.height)))}
                </p>
              )}
            </>
          ) : null}
          <div className="field-pair">
            {number("caliper", t("caliper"), "caliper", {
              help: { label: t("caliperHelpLabel"), text: t("caliperHelp") },
              onCommit: () => savePrint({}),
            })}
            {/* The whole book: its pages times the paper's thickness a page. */}
            <div className="field">
              {checkpoint?.pages ? (
                <>
                  <span className="field-label">{t("totalThickness")}</span>
                  <output className="field-output">
                    {t("mm", {
                      value: Math.round(checkpoint.pages * (Number(form.caliper) || 0) * 10) / 10,
                    })}
                  </output>
                </>
              ) : null}
            </div>
          </div>
          {form.binding === "saddle" ? (
            <small>
              {t("bookletHelp", {
                pages: (Number(form.sheets) || 0) * 4,
              })}
            </small>
          ) : null}
          {/* The build: on whenever one has to be run, the first time or after a change. */}
          <div className="build-actions">
            {controls.buildFailed ? (
              <p role="alert" className="error">
                {t("buildFailed")}
              </p>
            ) : null}
            {built && !checkpoint?.needsBuild ? null : (
              <p>{t(checkpoint?.needsBuild ? "buildNeeded" : "buildIntro")}</p>
            )}
            {/* Not the last step: its help says what comes after (the owner, 2026-12-05). */}
            <div className="build-button">
              <button
                type="button"
                className="action-button"
                aria-haspopup="dialog"
                disabled={controls.buildOff || !checkpoint || (!needsBuild && !needsMaking)}
                onClick={needsBuild || !built ? () => setAsking("build") : () => void makeFiles()}
              >
                {t("buildPdf")}
              </button>
              <HelpTip label={t("buildHelpLabel")}>{t("buildHelp")}</HelpTip>
            </div>
          </div>
        </>
      ) : null}
      {p === "image" ? (
        // The chosen picture page's image: filled in by the arranging view.
        <div ref={setDesignSlot} className="arrange-design-slot" />
      ) : null}
      {p === "download" ? (
        <div className="build-actions">
          {checkpoint?.status === "done" && !checkpoint.ready ? (
            <>
              {remaking ? (
                <p role="status">{t("arrangeMaking")}</p>
              ) : checkpoint.arrangement.status === "failed" ? (
                <p role="alert" className="error">
                  {t("arrangeFailed")}
                </p>
              ) : (
                <p>{t("arrangeOutdated")}</p>
              )}
              <button
                type="button"
                className="action-button"
                disabled={remaking}
                onClick={() => {
                  setToolModal(null);
                  setTool("downloads");
                  setSubTool((s) => ({ ...s, downloads: "arrange" }));
                }}
              >
                {t("tool.arrange")}
              </button>
            </>
          ) : controls.hasPdf && checkpoint ? (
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
              {/* The three PDFs, each with its size and a download link; *Publish* under them. */}
              <ul className="pdf-files" aria-label={t("download")}>
                {pdfFilesFor(checkpoint.print.binding).map((f) => {
                  const bytes = sizes[f];
                  const name = t("downloadFile", { file: t(`files.${f}`) });
                  return (
                    <li key={f}>
                      <span>
                        {t(`files.${f}`)}
                        {typeof bytes === "number" ? (
                          <span className="pdf-size"> ({sizeText(bytes)})</span>
                        ) : null}
                      </span>
                      <a
                        className="icon-button"
                        href={`${api}/checkpoints/${checkpoint.id}/files/${f}.pdf`}
                        download
                        title={name}
                        aria-disabled={controls.buildOff || undefined}
                        onClick={(e) => {
                          if (controls.buildOff) {
                            e.preventDefault();
                            return;
                          }
                          // The print or reading PDF marks it downloaded, once it has been sent.
                          if (f !== "cover") setTimeout(reload, 1500);
                        }}
                      >
                        <svg
                          aria-hidden="true"
                          width="22"
                          height="22"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path d="M12 3v12" />
                          <path d="M7 10l5 5 5-5" />
                          <path d="M4 17v4h16v-4" />
                        </svg>
                        <span className="visually-hidden">{name}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                className="action-button publish-button"
                aria-haspopup="dialog"
                disabled={controls.publishOff}
                onClick={() => setAsking("publish")}
              >
                {t("publish")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {p === "history" ? (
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
    </>
  );

  return (
    <div className="edition-editor build-editor">
      {crumbs}
      <aside className="edition-aside">
        {head}
        {/* The toolbox: the tools as tabs on top of the chosen tool's panel; *Design*'s own
         tools are a second row in its panel. */}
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
          <section
            className="toolbox account-form"
            // The *Image* panel has no heading (the owner's call): the designer's tabs start it.
            {...(panel === "image"
              ? { "aria-label": t(`tool.${panel}`) }
              : { "aria-labelledby": "toolbox-heading" })}
          >
            {!isSingle(tool) ? (
              <div role="toolbar" aria-label={t(`subTools.${tool}`)} className="design-tools">
                {SUB_TOOLS[tool].map((k) => (
                  <button
                    key={k}
                    type="button"
                    className="tool-button"
                    aria-pressed={panel === k}
                    aria-label={t(`tool.${k}`)}
                    title={
                      k === "download" && downloadOff
                        ? t("downloadBuildFirst")
                        : k === "image" && imageOff
                          ? t("imageChoosePage")
                          : t(`tool.${k}`)
                    }
                    disabled={
                      controls.covered ||
                      !hydrated ||
                      (k === "download" && downloadOff) ||
                      (k === "image" && imageOff)
                    }
                    onClick={() => {
                      // *Arrange pages* closes the page open in the page editor.
                      if (k === "arrange") setPicture(null);
                      setSubTool((s) => ({ ...s, [tool]: k }));
                    }}
                  >
                    <ToolIcon tool={k} />
                  </button>
                ))}
              </div>
            ) : null}
            {panel === "image" ? null : <h2 id="toolbox-heading">{t(`tool.${panel}`)}</h2>}
            {panelContent(panel)}
          </section>
        </div>
        {error ? (
          <p role="alert" className="error">
            {text(error)}
          </p>
        ) : null}
      </aside>
      <div className="edition-main">
        {showArrange && checkpoint ? (
          checkpoint.needsBuild ? (
            // The text was set for another binding: the column stays here, saying so.
            <section className="arrange" aria-label={t("tool.arrange")}>
              <p role="status">{t("buildNeeded")}</p>
            </section>
          ) : (
            <ArrangeView
              api={api}
              checkpoint={checkpoint}
              onChanged={reload}
              designSlot={designSlot}
              selected={picture}
              onSelect={choosePicture}
              designing={panel === "image"}
              unit={unit}
            />
          )
        ) : null}
        {/* The preview pane: a header toolbar with the book, the page turns and the preview modes. */}
        <section
          className="preview-pane"
          aria-label={t("preview")}
          hidden={showArrange && !!checkpoint}
        >
          <div className="preview-bar">
            <div className="preview-book">
              {/* Under 72rem the tools are a menu here, each opening in a modal, in place of the
                  left column's toolbox (globals.css shows one or the other). */}
              <div className="tools-menu" ref={toolsMenu}>
                <button
                  type="button"
                  className="tools-menu-button"
                  aria-expanded={toolsOpen}
                  aria-label={t("tools")}
                  title={t("tools")}
                  disabled={controls.covered || !hydrated}
                  onClick={() => setToolsOpen((o) => !o)}
                >
                  {/* A burger: three lines. */}
                  <svg
                    viewBox="0 0 24 24"
                    width="22"
                    height="22"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M4 6h16M4 12h16M4 18h16" />
                  </svg>
                </button>
                {toolsOpen ? (
                  <div className="tools-menu-panel">
                    {TOOLS.map((k) =>
                      isSingle(k) ? (
                        <button
                          key={k}
                          type="button"
                          className="tools-menu-item"
                          aria-haspopup="dialog"
                          onClick={() => {
                            setToolsOpen(false);
                            setToolModal(panelOf(k));
                          }}
                        >
                          <ToolIcon tool={k} />
                          {t(`tool.${k}`)}
                        </button>
                      ) : (
                        <fieldset key={k} className="tools-menu-group">
                          <legend className="tools-menu-heading">
                            <ToolIcon tool={k} />
                            {t(`tool.${k}`)}
                          </legend>
                          {SUB_TOOLS[k].map((sk) => (
                            <button
                              key={sk}
                              type="button"
                              className="tools-menu-item"
                              aria-haspopup="dialog"
                              disabled={
                                (sk === "download" && downloadOff) || (sk === "image" && imageOff)
                              }
                              onClick={() => {
                                setToolsOpen(false);
                                // *Arrange pages* also fills the main column, behind its modal.
                                if (sk === "arrange" || sk === "image") {
                                  // *Arrange pages* closes the page open in the page editor.
                                  if (sk === "arrange") setPicture(null);
                                  setTool(k);
                                  setSubTool((s) => ({ ...s, [k]: sk }));
                                }
                                setToolModal(sk);
                              }}
                            >
                              <ToolIcon tool={sk} />
                              {t(`tool.${sk}`)}
                            </button>
                          ))}
                        </fieldset>
                      ),
                    )}
                  </div>
                ) : null}
              </div>
              {/* The book and its page count, kept together (a row of its own on a phone). */}
              <div className="preview-title">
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
              </div>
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
                      ?.books.filter((b) => !form.content.books?.includes(b.osis))
                      .map((b) => (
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
            {/* Zoomed past the pane, the pages scroll sideways; a mouse drags them. */}
            <div
              ref={scroller}
              className={`preview-scroll zoom-${zoom}`}
              style={actualWidth ? ({ "--page-width": actualWidth } as CSSProperties) : undefined}
              onPointerDown={(e) => {
                const el = e.currentTarget;
                if (e.pointerType !== "mouse" || e.button !== 0) return;
                if (el.scrollWidth <= el.clientWidth) return;
                drag.current = { x: e.clientX, left: el.scrollLeft };
                el.setPointerCapture(e.pointerId);
                el.classList.add("dragging");
              }}
              onPointerMove={(e) => {
                if (drag.current)
                  e.currentTarget.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
              }}
              onPointerUp={(e) => {
                drag.current = null;
                e.currentTarget.classList.remove("dragging");
              }}
              onPointerCancel={(e) => {
                drag.current = null;
                e.currentTarget.classList.remove("dragging");
              }}
            >
              {/* The spread, with the rulers outside it when on: above and below each page, and
                  down both outer edges. */}
              <div className={`preview-sheet${rulers ? " ruled" : ""}`}>
                {rulers ? (
                  <div className="ruler-top">
                    <Ruler axis="x" length={rulers.width} bleed={rulers.bleed} unit={rulers.unit} />
                    <Ruler axis="x" length={rulers.width} bleed={rulers.bleed} unit={rulers.unit} />
                  </div>
                ) : null}
                {rulers ? (
                  <Ruler axis="y" length={rulers.height} bleed={rulers.bleed} unit={rulers.unit} />
                ) : null}
                <div className="preview-spread">
                  {image(pages.left)}
                  {image(pages.right)}
                  {/* With bleed, the page images reach past the trim: its line shows where the
                      paper is cut. */}
                  {printed && printed.bleed > 0 && images > 0 ? (
                    <div className="preview-trims" aria-hidden="true">
                      {[pages.left, pages.right].map((n, i) => (
                        <div key={i === 0 ? "left" : "right"}>
                          {n === null ? null : (
                            <span
                              className="preview-trim"
                              style={{
                                inset: `${(printed.bleed / (printed.height + 2 * printed.bleed)) * 100}% ${(printed.bleed / (printed.width + 2 * printed.bleed)) * 100}%`,
                              }}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
                {rulers ? (
                  <Ruler
                    axis="y"
                    length={rulers.height}
                    bleed={rulers.bleed}
                    unit={rulers.unit}
                    end
                  />
                ) : null}
                {/* Over the pages and the rulers around them. */}
                {movable.on && printed && images > 0 ? (
                  <MovableRuler
                    unit={movable.unit}
                    page={printed}
                    state={movable}
                    onChange={(change) => setMovable((m) => ({ ...m, ...change }))}
                    calibration={calibration}
                    onCalibration={setCalibration}
                  />
                ) : null}
                {rulers ? (
                  <div className="ruler-top ruler-bottom">
                    <Ruler
                      axis="x"
                      length={rulers.width}
                      bleed={rulers.bleed}
                      unit={rulers.unit}
                      end
                    />
                    <Ruler
                      axis="x"
                      length={rulers.width}
                      bleed={rulers.bleed}
                      unit={rulers.unit}
                      end
                    />
                  </div>
                ) : null}
              </div>
            </div>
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
          </fieldset>
          <div className="preview-foot">
            {/* Toggles; hovered, long-pressed, or with the up arrow, each shows its units. */}
            <div className="ruler-tools">
              <UnitToggle
                label={t("guides")}
                on={guides.on}
                unit={guides.unit}
                disabled={!hydrated}
                onToggle={() => setGuides((g) => ({ ...g, on: !g.on }))}
                onUnit={(unit) => setGuides({ on: true, unit, chosen: true })}
              >
                <RulerIcon />
              </UnitToggle>
              <UnitToggle
                label={t("rulerButton")}
                on={movable.on}
                unit={movable.unit}
                disabled={!hydrated}
                onToggle={() => setMovable((m) => ({ ...m, on: !m.on }))}
                onUnit={(unit) => setMovable((m) => ({ ...m, on: true, unit, chosen: true }))}
              >
                <MovableRulerIcon />
              </UnitToggle>
            </div>
            <fieldset aria-label={t("zoom")} className="zoom-modes">
              {ZOOMS.map((z) => (
                <button
                  key={z}
                  type="button"
                  className="tool-button"
                  aria-pressed={zoom === z}
                  aria-label={t(`zooms.${z}`)}
                  title={t(`zooms.${z}`)}
                  disabled={!hydrated}
                  onClick={() => setZoom(z)}
                >
                  <ZoomIcon zoom={z} />
                </button>
              ))}
            </fieldset>
          </div>
        </section>
      </div>
      {building ? (
        <div role="status" className="build-wait cover">
          <span className="spinner" aria-hidden="true" />
          <p>{t(remaking ? "arrangeMaking" : "building")}</p>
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
      {asking === "publish" && checkpoint ? (
        <PublishModal
          api={api}
          checkpoint={checkpoint.id}
          declaration={state.declaration}
          back={back}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {toolModal ? (
        <Modal
          title={t(`tool.${toolModal}`)}
          closeLabel={t("close")}
          onClose={() => setToolModal(null)}
        >
          <div className="account-form toolbox-modal">
            {panelContent(toolModal)}
            {/* *Export PDF* has its own buttons; × closes it. */}
            {toolModal === "download" ? null : (
              <button
                type="button"
                className="action-button tool-done"
                onClick={() => setToolModal(null)}
              >
                {t("done")}
              </button>
            )}
          </div>
        </Modal>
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
  const paperNames = useTranslations("documents");
  const f = settings.format;
  const preset = presetOf(formOf(settings), presets);
  // The details are in mm, as the settings are kept.
  const presetLabel = usePresetLabel("mm");
  const mm = (value: number) => t("mm", { value });
  const groups: [string, [string, string][]][] = [
    [
      t("marginsHeading"),
      [
        [t("top", { unit: "mm" }), mm(f.margins.top)],
        [t("bottom", { unit: "mm" }), mm(f.margins.bottom)],
        [t("inside", { unit: "mm" }), mm(f.margins.inner)],
        [t("outside", { unit: "mm" }), mm(f.margins.outer)],
        [t("gutter", { unit: "mm" }), mm(f.gutter)],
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
      t("tool.numbers"),
      [
        [t("numbersAt"), t(`positions.${f.numbers ?? "top-outer"}`)],
        [t("headAt"), t(`positions.${f.head ?? "top-center"}`)],
      ],
    ],
    [
      t("tool.paper"),
      [
        [t("width", { unit: "mm" }), mm(f.width)],
        [t("height", { unit: "mm" }), mm(f.height)],
        [
          t("commonSizes"),
          preset === "custom"
            ? t("custom")
            : presetLabel(
                presets.find((p) => p.id === preset) ?? { id: preset, width: 0, height: 0 },
              ),
        ],
        [t("binding"), t(`bindings.${f.binding}`)],
        ...(f.binding === "saddle"
          ? [
              [
                t("bookletShort"),
                f.booklet
                  ? t("bookletSummary", {
                      sheets: f.booklet.sheets,
                      paper: paperNames(`paper.${f.booklet.paper}`),
                    })
                  : t("bookletDefault"),
              ] as [string, string],
            ]
          : []),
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
      {tool === "content" ? (
        <>
          <path d="M5 4h11l3 3v13H5z" />
          <path d="M8 10h8M8 14h8M8 18h5" />
        </>
      ) : null}
      {tool === "books" ? (
        <>
          <path d="M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4z" />
          <path d="M20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z" />
        </>
      ) : null}
      {tool === "annotations" ? (
        <>
          <path d="M4 4h16v12H9l-5 4z" />
          <path d="M8 9h8M8 12h5" />
        </>
      ) : null}
      {tool === "notes" ? (
        <>
          <path d="M6 3h12v18H6z" />
          <path d="M9 8h6M9 12h6" />
          <path d="M9 17h2" />
          <circle cx="15" cy="17" r="0.5" />
        </>
      ) : null}
      {tool === "page" ? (
        <>
          <rect x="5" y="3" width="14" height="18" />
          <path d="M8 7h8M8 10h8" />
          <path d="M8 16h3M8 18.5h5" />
          <path d="M5 14h14" strokeDasharray="1.5 1.5" />
        </>
      ) : null}
      {tool === "design" ? (
        <>
          <path d="M3 21l3.5-1 11-11-2.5-2.5-11 11z" />
          <path d="M14 6.5l2.5 2.5" />
          <path d="M13 21h8" />
        </>
      ) : null}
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
      {tool === "arrange" ? (
        <>
          <rect x="3" y="4" width="8" height="16" rx="1" />
          <rect x="13" y="4" width="8" height="16" rx="1" />
        </>
      ) : null}
      {tool === "downloads" ? (
        <>
          <path d="M6 9V3h12v6" />
          <rect x="3" y="9" width="18" height="8" rx="1" />
          <path d="M7 14h10v7H7z" />
        </>
      ) : null}
      {tool === "image" ? (
        <>
          <rect x="3" y="4" width="18" height="16" rx="1" />
          <circle cx="9" cy="10" r="2" />
          <path d="M3 18l6-5 4 3 3-2 5 4" />
        </>
      ) : null}
      {tool === "download" ? (
        <>
          <path d="M12 3v12" />
          <path d="M7 10l5 5 5-5" />
          <path d="M4 19h16" />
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

/** The zoom modes' icons: two pages side by side, one page, and a ruler for the size as printed. */
function ZoomIcon({ zoom }: { zoom: Zoom }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {zoom === "spread" ? (
        <>
          <rect x="2.5" y="4" width="9" height="16" rx="0.8" />
          <rect x="12.5" y="4" width="9" height="16" rx="0.8" />
        </>
      ) : zoom === "page" ? (
        <>
          <rect x="6" y="3" width="12" height="18" rx="0.8" />
          <path d="M9 8h6M9 11.5h6M9 15h4" />
        </>
      ) : (
        <text
          x="12"
          y="16.5"
          textAnchor="middle"
          fontSize="11"
          fontWeight="700"
          fill="currentColor"
          stroke="none"
        >
          1:1
        </text>
      )}
    </svg>
  );
}

/** Each unit's ticks, in its own units: the smallest, the middle ones, and the labelled ones. */
const TICKS: Record<Unit, { mm: number; minor: number; mid: number; major: number }> = {
  mm: { mm: 1, minor: 1, mid: 5, major: 10 },
  in: { mm: 25.4, minor: 0.125, mid: 0.5, major: 1 },
  pt: { mm: 25.4 / 72, minor: 6, mid: 36, major: 72 },
};

/**
 * A ruler along one edge of a page's image: 0 at the trim, the bleed before it. Ticks are placed
 * by percentage, so the ruler fits the page at any zoom.
 */
function Ruler({
  axis,
  length,
  bleed,
  unit,
  end = false,
}: {
  axis: "x" | "y";
  /** The trim size along this edge, in millimeters. */
  length: number;
  bleed: number;
  unit: Unit;
  /** The ruler below or to the right of the paper: its ticks on its top or left, next to it. */
  end?: boolean;
}) {
  const k = TICKS[unit];
  const total = length + 2 * bleed;
  const first = Math.ceil(-bleed / k.mm / k.minor);
  const last = Math.floor((length + bleed) / k.mm / k.minor);
  const ticks: ReactNode[] = [];
  for (let i = first; i <= last; i++) {
    const v = Math.round(i * k.minor * 1000) / 1000;
    const at = `${((v * k.mm + bleed) / total) * 100}%`;
    const major = Math.abs(v % k.major) < 1e-6;
    const mid = !major && Math.abs(v % k.mid) < 1e-6;
    ticks.push(
      <span
        key={i}
        className={`ruler-tick${major ? " major" : mid ? " mid" : ""}`}
        style={axis === "x" ? { left: at } : { top: at }}
      >
        {major && v > 0 ? <span className="ruler-label">{v}</span> : null}
      </span>,
    );
  }
  return (
    <div className={`ruler ruler-${axis}${end ? " ruler-end" : ""}`} aria-hidden="true">
      {ticks}
    </div>
  );
}

/**
 * A toggle for the guides or the movable ruler, with a menu of its units: shown on hover (a
 * mouse), a long press (touch or pen), or the up arrow, Shift+F10 or the context menu key.
 * Choosing a unit turns it on.
 */
function UnitToggle({
  label,
  on,
  unit,
  disabled,
  onToggle,
  onUnit,
  children,
}: {
  label: string;
  on: boolean;
  unit: Unit;
  disabled: boolean;
  onToggle: () => void;
  onUnit: (unit: Unit) => void;
  children: ReactNode;
}) {
  const t = useTranslations("printing");
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A long press opened the menu: the click that ends it doesn't toggle.
  const held = useRef(false);
  const later = (fn: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  // The timer goes with the toggle.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Escape, or a press outside it, closes the menu.
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      box.current?.querySelector<HTMLButtonElement>(".ruler-button")?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const name = t(`rulerUnits.${unit}`);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hover only shows the menu, which the button's keys open too
    <div
      ref={box}
      className="unit-toggle"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse" && !disabled) later(() => setOpen(true), 150);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") later(() => setOpen(false), 250);
      }}
    >
      <button
        type="button"
        className="tool-button ruler-button"
        aria-pressed={on}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t("unitNow", { name: label, unit: name })}
        disabled={disabled}
        onPointerDown={(e) => {
          held.current = false;
          if (e.pointerType === "mouse") return;
          later(() => {
            held.current = true;
            setOpen(true);
          }, 500);
        }}
        onPointerUp={(e) => {
          if (e.pointerType !== "mouse") cancel();
        }}
        onPointerCancel={cancel}
        // A long press on touch would bring the browser's own menu.
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (held.current) {
            held.current = false;
            return;
          }
          onToggle();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
            e.preventDefault();
            setOpen(true);
            requestAnimationFrame(() =>
              box.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus(),
            );
          }
        }}
      >
        {children}
      </button>
      {open ? (
        <div role="menu" aria-label={t("unitsOf", { name: label })} className="unit-menu">
          {UNITS.map((u) => (
            <button
              key={u}
              type="button"
              role="menuitemradio"
              aria-checked={u === unit}
              onClick={() => {
                onUnit(u);
                setOpen(false);
              }}
            >
              {t(`rulerUnits.${u}`)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Ctrl+L's step in each unit: about an inch. */
const LENGTH_STEP: Record<Unit, number> = { mm: 25, in: 1, pt: 72 };
/** The calibration ruler's length in each unit: 100 mm, 4 in, or 288 pt (4 in). */
const CALIBRATE_LENGTH: Record<Unit, number> = { mm: 100, in: 4, pt: 72 * 4 };
/** The length field's step in each unit. */
const LENGTH_FINE: Record<Unit, number> = { mm: 1, in: 0.125, pt: 1 };

/** An angle as 0 to 359 degrees. */
const turned = (angle: number) => ((Math.round(angle) % 360) + 360) % 360;

/**
 * A ruler laid over the pages, to measure with. Pressing and dragging moves it (mouse, finger or
 * pen). A tap, a right-click, Enter or the context menu key opens its menu: its turn and length,
 * each a slider with a field to type in, and *Close*. A left click focuses it (outlined), and then:
 * the arrow keys move it (Shift: further), R turns it 90° clockwise (Shift+R the other way),
 * Ctrl+R by 5° (Ctrl+Shift+R the other way), Ctrl+L makes it about an inch longer (Ctrl+Shift+L
 * shorter). Touch has no shortcuts; its menu does all of it.
 */
function MovableRuler({
  unit,
  page,
  state,
  onChange,
  calibration,
  onCalibration,
}: {
  unit: Unit;
  page: LayoutSettings["format"];
  state: MovableState;
  onChange: (change: Partial<MovableState>) => void;
  calibration: number;
  onCalibration: (scale: number) => void;
}) {
  const t = useTranslations("printing");
  const grip = useRef<HTMLButtonElement>(null);
  const press = useRef<{ x: number; y: number; at: MovableState; moved: boolean } | null>(null);
  // The menu, where it was opened, and whether from the keyboard (focus goes back to the ruler
  // when it closes then; after a tap or a right-click the ruler is left without its outline).
  const [menu, setMenu] = useState<{ x: number; y: number; keys: boolean } | null>(null);
  const k = TICKS[unit];
  const pageWide = page.width + 2 * page.bleed;
  const pageHigh = page.height + 2 * page.bleed;
  // Long enough to cross the whole spread, corner to corner.
  const longest = Math.ceil(Math.hypot(2 * pageWide, pageHigh));
  // The shortest is one step: about an inch (25 mm, 1 in or 72 pt).
  const shortest = LENGTH_STEP[unit] * k.mm;
  const length = Math.min(Math.max(state.length ?? page.width, shortest), longest);
  const setLength = (mm: number) => onChange({ length: Math.min(Math.max(mm, shortest), longest) });

  /** Moves its middle by pixels, keeping it on the sheet: the pages and the rulers around them. */
  const moveBy = (from: MovableState, dx: number, dy: number) => {
    const spread = grip.current?.closest(".preview-sheet");
    if (!spread) return;
    const within = (v: number) => Math.min(Math.max(v, 0), 1);
    onChange({
      x: within(from.x + dx / spread.clientWidth),
      y: within(from.y + dy / spread.clientHeight),
    });
  };

  const openMenu = (x: number, y: number, keys = false) => setMenu({ x, y, keys });
  const closeMenu = () => {
    const keys = menu?.keys ?? false;
    setMenu(null);
    if (keys) grip.current?.focus();
    else grip.current?.blur();
  };

  return (
    <>
      <div
        className="movable-ruler"
        style={{
          left: `${state.x * 100}%`,
          top: `${state.y * 100}%`,
          // To the pages' scale: a page is half the spread (the sheet less the rulers' room on
          // each side, and the 2px between the pages).
          width: `calc((100% - 2 * var(--ruler-room, 0px) - 2px) / 2 * ${length / pageWide})`,
          transform: `translate(-50%, -50%) rotate(${state.angle}deg)`,
        }}
      >
        <Ruler axis="x" length={length} bleed={0} unit={unit} />
        <span className="movable-ruler-unit" aria-hidden="true">
          {unit}
        </span>
        <button
          ref={grip}
          type="button"
          className="movable-ruler-grip"
          aria-label={t("movableRuler")}
          aria-haspopup="dialog"
          aria-expanded={menu !== null}
          aria-keyshortcuts="R Shift+R Control+R Control+Shift+R Control+L Control+Shift+L"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            // Not the pages' own drag.
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            press.current = { x: e.clientX, y: e.clientY, at: state, moved: false };
          }}
          onPointerMove={(e) => {
            const p = press.current;
            if (!p) return;
            const dx = e.clientX - p.x;
            const dy = e.clientY - p.y;
            if (!p.moved && Math.hypot(dx, dy) < 4) return;
            p.moved = true;
            moveBy(p.at, dx, dy);
          }}
          onPointerUp={(e) => {
            const p = press.current;
            press.current = null;
            // A drag leaves it unfocused, without the outline; a click focuses it for its shortcuts.
            if (p?.moved) e.currentTarget.blur();
            // A tap (not a mouse click, which only focuses it) opens the menu.
            if (p && !p.moved && e.pointerType !== "mouse") openMenu(e.clientX, e.clientY);
          }}
          onPointerCancel={() => {
            press.current = null;
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            openMenu(e.clientX, e.clientY);
          }}
          onClick={(e) => {
            // Enter or Space (no pointer): the menu, below the ruler.
            if (e.detail !== 0) return;
            const box = e.currentTarget.getBoundingClientRect();
            openMenu(box.left + box.width / 2, box.bottom, true);
          }}
          onKeyDown={(e) => {
            const key = e.key.toLowerCase();
            const ctrl = e.ctrlKey || e.metaKey;
            const back = e.shiftKey ? -1 : 1;
            if (key === "r" && !e.altKey) {
              e.preventDefault();
              onChange({ angle: turned(state.angle + back * (ctrl ? 5 : 90)) });
              return;
            }
            if (key === "l" && ctrl && !e.altKey) {
              e.preventDefault();
              const step = LENGTH_STEP[unit] * k.mm;
              setLength(length + back * step);
              return;
            }
            if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
              e.preventDefault();
              const box = e.currentTarget.getBoundingClientRect();
              openMenu(box.left + box.width / 2, box.bottom, true);
              return;
            }
            const by = e.shiftKey ? 10 : 1;
            const arrows: Partial<Record<string, [number, number]>> = {
              ArrowLeft: [-by, 0],
              ArrowRight: [by, 0],
              ArrowUp: [0, -by],
              ArrowDown: [0, by],
            };
            const d = arrows[e.key];
            if (!d) return;
            e.preventDefault();
            moveBy(state, d[0], d[1]);
          }}
        />
      </div>
      {menu ? (
        <RulerMenu
          at={menu}
          angle={state.angle}
          onAngle={(angle) => onChange({ angle: turned(angle) })}
          length={length / k.mm}
          lengthRange={[shortest / k.mm, longest / k.mm]}
          lengthStep={LENGTH_FINE[unit]}
          lengthSnap={LENGTH_STEP[unit]}
          unit={unit}
          onLength={(v) => setLength(v * k.mm)}
          calibration={calibration}
          onCalibration={onCalibration}
          onDismiss={closeMenu}
        />
      ) : null}
    </>
  );
}

/**
 * The movable ruler's menu, by the point it was opened from (kept in the window): its turn and
 * length, and *Close*. *Close*, Escape or a press outside it closes the menu; the ruler stays.
 * Scrolling doesn't: a phone's keyboard, opening for its fields, scrolls the page.
 */
function RulerMenu({
  at,
  angle,
  onAngle,
  length,
  lengthRange,
  lengthStep,
  lengthSnap,
  unit,
  onLength,
  calibration,
  onCalibration,
  onDismiss,
}: {
  at: { x: number; y: number };
  angle: number;
  onAngle: (angle: number) => void;
  length: number;
  lengthRange: [number, number];
  lengthStep: number;
  /** The length slider's step: about an inch. */
  lengthSnap: number;
  unit: Unit;
  onLength: (v: number) => void;
  calibration: number;
  onCalibration: (scale: number) => void;
  onDismiss: () => void;
}) {
  const t = useTranslations("printing");
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number }>({ left: at.x, top: at.y });

  /** Keeps it in the window: under the point it was opened from, or over it if there's no room. */
  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const EDGE = 8;
    const { width, height } = el.getBoundingClientRect();
    setPlace({
      left: Math.min(Math.max(at.x - width / 2, EDGE), window.innerWidth - width - EDGE),
      top: Math.max(
        EDGE,
        at.y + 8 + height > window.innerHeight - EDGE
          ? Math.max(at.y - 8 - height, EDGE)
          : at.y + 8,
      ),
    });
  }, [at]);

  // Fitted, and focused, once it's laid out.
  useEffect(() => {
    fit();
    box.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [fit]);

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onDismiss();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onDismiss();
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [onDismiss]);

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={t("movableRuler")}
      className="ruler-menu"
      style={{ left: place.left, top: place.top }}
      // Its presses are its own: the pages' drag, around it, would take the pointer (and the click
      // with it) while the pages are wider than the pane.
      onPointerDown={(e) => e.stopPropagation()}
    >
      <SliderField
        label={t("rotate")}
        value={angle}
        min={0}
        max={359}
        step={1}
        snap={{ min: 0, max: 355, step: 5 }}
        suffix="°"
        onChange={onAngle}
        steps={[
          {
            label: t("rotateBack"),
            icon: "↺",
            // To the multiple of 45° before it.
            onClick: () => onAngle((Math.ceil(angle / 45) - 1) * 45),
          },
          {
            label: t("rotateOn"),
            icon: "↻",
            // To the multiple of 45° after it.
            onClick: () => onAngle((Math.floor(angle / 45) + 1) * 45),
          },
        ]}
      />
      <SliderField
        label={t("rulerLength")}
        value={length}
        min={lengthRange[0]}
        max={lengthRange[1]}
        step={lengthStep}
        snap={{
          min: lengthSnap,
          max: Math.max(lengthSnap, Math.floor(lengthRange[1] / lengthSnap) * lengthSnap),
          step: lengthSnap,
        }}
        suffix={unit}
        onChange={onLength}
        steps={[
          {
            label: t("shorter"),
            icon: "−",
            onClick: () => onLength(Math.max(length - lengthSnap, lengthRange[0])),
          },
          {
            label: t("longer"),
            icon: "+",
            onClick: () => onLength(Math.min(length + lengthSnap, lengthRange[1])),
          },
        ]}
      />
      {/* Calibrating: a real ruler held against the screen, the scale changed until it matches. */}
      {/* Taller once open: fitted again. */}
      <details className="calibrate" onToggle={fit}>
        <summary>{t("calibrate")}</summary>
        <p>{t("calibrateHelp")}</p>
        <div className="calibrate-strip">
          <div
            className="calibrate-ruler"
            style={{ width: `${CALIBRATE_LENGTH[unit] * TICKS[unit].mm * calibration}mm` }}
          >
            <Ruler
              axis="x"
              length={CALIBRATE_LENGTH[unit] * TICKS[unit].mm}
              bleed={0}
              unit={unit}
            />
          </div>
        </div>
        <SliderField
          label={t("scale")}
          value={Math.round(calibration * 1000) / 10}
          min={CALIBRATION_RANGE.min * 100}
          max={CALIBRATION_RANGE.max * 100}
          step={0.1}
          snap={{ min: CALIBRATION_RANGE.min * 100, max: CALIBRATION_RANGE.max * 100, step: 0.5 }}
          suffix="%"
          onChange={(v) => onCalibration(Math.round(v * 10) / 1000)}
          steps={[
            {
              label: t("smaller"),
              icon: "−",
              onClick: () =>
                onCalibration(
                  Math.max(Math.round(calibration * 1000 - 1) / 1000, CALIBRATION_RANGE.min),
                ),
            },
            {
              label: t("larger"),
              icon: "+",
              onClick: () =>
                onCalibration(
                  Math.min(Math.round(calibration * 1000 + 1) / 1000, CALIBRATION_RANGE.max),
                ),
            },
          ]}
        />
      </details>
      <button type="button" className="action-button secondary" onClick={onDismiss}>
        {t("closeRuler")}
      </button>
    </div>
  );
}

/**
 * A slider with a field beside it to type the value in; a typed value counts once it's in range.
 * The slider snaps to rounder values (`snap`) than the field takes (`step`).
 */
function SliderField({
  label,
  value,
  min,
  max,
  step,
  snap,
  suffix,
  onChange,
  steps = [],
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  snap: { min: number; max: number; step: number };
  suffix: string;
  /** Buttons beside the label, a step each way. */
  steps?: { label: string; icon: string; onClick: () => void }[];
  onChange: (v: number) => void;
}) {
  const id = useId();
  const shown = String(Math.round(value / step) * step).replace(/(\.\d{0,3})\d*$/, "$1");
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="slider-field">
      {/* The label, the field to type in, and the steps; the slider across underneath. */}
      <div className="slider-field-head">
        <label htmlFor={`${id}-range`}>{label}</label>
        <span className="slider-value">
          <input
            type="number"
            aria-label={label}
            min={min}
            max={max}
            step={step}
            value={draft ?? shown}
            onChange={(e) => {
              const text = e.currentTarget.value;
              setDraft(text);
              const v = Number(text);
              if (text !== "" && Number.isFinite(v) && v >= min && v <= max) onChange(v);
            }}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => {
              if (e.key === "Enter") setDraft(null);
            }}
          />
          <span aria-hidden="true">{suffix}</span>
        </span>
        <span className="slider-steps">
          {steps.map((s) => (
            <button
              key={s.label}
              type="button"
              className="slider-step"
              aria-label={s.label}
              title={s.label}
              onClick={() => {
                setDraft(null);
                s.onClick();
              }}
            >
              <span aria-hidden="true">{s.icon}</span>
            </button>
          ))}
        </span>
      </div>
      <input
        id={`${id}-range`}
        type="range"
        min={snap.min}
        max={snap.max}
        step={snap.step}
        value={value}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
    </div>
  );
}

/** The movable ruler button's icon: a ruler at a slant. */
function MovableRulerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <g transform="rotate(-45 12 12)">
        <rect x="1" y="8.5" width="22" height="7" rx="0.8" />
        <path d="M5 8.5v3M9 8.5v4M13 8.5v3M17 8.5v4" />
      </g>
    </svg>
  );
}

/** The ruler button's icon. */
function RulerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <rect x="2" y="8" width="20" height="8" rx="0.8" />
      <path d="M6 8v3M10 8v4.5M14 8v3M18 8v4.5" />
    </svg>
  );
}

/**
 * What the preview's spread shows, for *Notes on this page*: its book and the chapters on its two
 * pages, from the first to the last.
 */
function pagesShown(
  preview: Preview | null,
  chapters: PreviewChapters | null | undefined,
  pages: { left: number | null; right: number | null },
): ShownPages {
  if (!preview || preview.status !== "done" || chapters === undefined) return { state: "waiting" };
  if (chapters === null) return { state: "old" };
  const on = [pages.left, pages.right]
    .map((n) => (n === null ? null : (chapters[n - 1] ?? null)))
    .filter((c): c is [number, number] => c !== null);
  if (on.length === 0) return { state: "none" };
  return {
    state: "ready",
    book: preview.book,
    from: Math.min(...on.map((c) => c[0])),
    to: Math.max(...on.map((c) => c[1])),
  };
}
