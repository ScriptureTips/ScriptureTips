"use client";

import { same } from "@scripturetips/book";
import { useTranslations } from "next-intl";
import {
  type CSSProperties,
  Fragment,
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
import { useHydrated } from "../hydrated.ts";
import { Collapse } from "../ui/Collapse.tsx";
import { HelpTip } from "../ui/HelpTip.tsx";
import { RestingSection } from "../ui/RestingSection.tsx";
import { ArrangeView } from "./ArrangeView.tsx";
import type {
  Build,
  LayoutOptions,
  LayoutSettings,
  PreviewChapters,
  ReleaseContentView,
  ReleaseState,
} from "./api.ts";
import type { ArrangementState, Flipping } from "./arrangement.ts";
import { useKeepMine } from "./askKeepMine.tsx";
import type { BookChoice } from "./buildEditor.ts";
import {
  annotationWords,
  boostKey,
  buildPending,
  CALIBRATION_RANGE,
  calibrationKey,
  contentLeftOut,
  contentPutBack,
  controlsOf,
  DEFAULT_VIEW,
  type FirstPage,
  flipEdge,
  formOf,
  includedBooks,
  inUnit,
  keepSpread,
  leafFits,
  type MovableState,
  noteWords,
  PRINT_FIELDS,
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
  type Unit,
  viewKey,
  withLeftOut,
  ZOOMS,
  type Zoom,
} from "./buildEditor.ts";
import {
  type ContentPanel,
  ContentTool,
  type ShownPages,
  shownPageSize,
  usePageNotes,
} from "./ContentTool.tsx";
import { PDF_FILES, type PdfName, pdfFilesFor } from "./DownloadButton.tsx";
import type { Snapshot } from "./editorHistory.ts";
import type { PictureSelection } from "./FlipView.tsx";
import { HistoryButtons } from "./HistoryButtons.tsx";
import { settingsLines } from "./keepCompare.ts";
import { MarginsBook } from "./MarginsBook.tsx";
import { Compensation, MeasureInput, usePresetLabel } from "./measure.tsx";
import { openDesigner } from "./openDesigner.ts";
import { PreviewStatus } from "./PreviewStatus.tsx";
import {
  HEAD_POSITIONS,
  type HeadPosition,
  NUMBER_POSITIONS,
  type NumberPosition,
  SHEET_PLACES,
  type SheetPlace,
} from "./positions.ts";
import { stepLabel } from "./stepLabel.ts";
import { rebaseForm, useReleaseStamp } from "./sync.ts";
import { useTabTitle } from "./tabTitle.ts";
import { UnitToggle } from "./UnitToggle.tsx";
import { useEditorHistory } from "./useEditorHistory.ts";

/** apps/api `PreviewView`. */
interface Preview {
  /** Shown while it's asked for: not yet the server's. */
  local?: true;
  book: string;
  boost: boolean;
  first: FirstPage;
  status: "queued" | "building" | "done" | "failed";
  pages: number | null;
  images: number;
  error: string | null;
}

/** The tools, each grouping its own, in a second row at the top of its panel. */
type Tool = "content" | "design" | "layout" | "compile";
const TOOLS: readonly Tool[] = ["design", "content", "layout", "compile"];
/** How long quick mode waits after a change before previewing it (ms): typing a number. */
const QUICK_DELAY_MS = 300;
type SubTool =
  | ContentPanel
  | "margins"
  | "font"
  | "paper"
  | "image"
  | "arrange"
  | "flip"
  | "download";
/**
 * What a tool's panel shows: one of *Content*'s tools (*Books*, *Annotations*, *Translator's
 * notes*), one of *Design*'s (*Page*, with the page numbers, *Font*, and *Paper*, with the
 * binding), one of *Arrange*'s
 * (*Arrange pages*, with *Flip through* while flipping and *Image*, the open picture page's
 * design, while one is), or *Compile*'s *Download*. What's done to the release (renaming, copying
 * and deleting it) is the cog menu in the toolbox's header (`actions`).
 */
type Panel = SubTool;
const SUB_TOOLS: Record<Tool, readonly SubTool[]> = {
  content: ["books", "annotations", "notes", "page"],
  design: ["font", "margins", "paper"],
  layout: ["arrange"],
  compile: ["download"],
};

const waiting = (status: string) => status === "queued" || status === "building";

/**
 * A draft release's build editor (book-designer.md §8): the print settings in tools on the left,
 * with quick mode, *Generate pages* and, once it's built, its results, *Download PDF* and *Publish*;
 * on the right a book's preview, two facing pages at a time. Settings aren't applied by
 * themselves: *Regenerate preview* builds them, saving them on the release. The release has one
 * build: while the settings differ from those it was made with, its pages, picture pages and PDFs
 * are shown read-only until they're generated again. The rules are in `buildEditor.ts`.
 */
export function BuildEditor({
  head,
  figure,
  actions,
  crumbs,
  state,
  options,
  sections,
  handle,
  unit,
  back,
}: {
  /** The logo, the edition's name and the release's: the toolbox's header. */
  head: ReactNode;
  /** The composition figure of the compilation the release was made from, under the header. */
  figure: ReactNode;
  /** Renaming, copying and deleting the release (`ReleaseActions`): a cog menu in the header. */
  actions: ReactNode;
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
  const keepMine = useKeepMine((k) => t(k));
  const tr = (k: string, v?: Record<string, string | number>) => t(k as never, v as never);
  const text = useErrorText();
  const hydrated = useHydrated();
  const release = state.release.id;
  const api = `/api/releases/${release}`;
  const books = useMemo(() => sections.flatMap((s) => s.books), [sections]);
  const [build, setBuild] = useState<Build>(state.build);
  const [form, setForm] = useState<SettingsForm>(() => formOf(state.build.settings));
  // The form as the server last had it: a save sends it, so only what was changed here is saved.
  const synced = useRef<SettingsForm>({
    ...formOf(state.build.settings),
    ...printFormOf(state.build.print),
  });
  // Counts the changes made elsewhere, and says so for a few seconds.
  const [sync, setSync] = useState(0);
  const [elsewhere, setElsewhere] = useState(false);
  useEffect(() => {
    if (!elsewhere) return;
    const timer = setTimeout(() => setElsewhere(false), 6000);
    return () => clearTimeout(timer);
  }, [elsewhere]);
  // A release opens on its workspace, *Arrange pages* (the owner's design, 2026-12-11).
  const [tool, setTool] = useState<Tool>("layout");
  // Each group's chosen tool, kept while another tool is open.
  const [subTool, setSubTool] = useState<Record<Tool, SubTool>>({
    content: "books",
    design: "font",
    layout: "arrange",
    compile: "download",
  });
  // Flipping through, and where: its own tool of *Arrange*, there only while it is (the owner's
  // design, 2026-12-11), listing the books or booklets to jump to.
  const [flipping, setFlipping] = useState<Flipping | null>(null);
  const [flipSlot, setFlipSlot] = useState<HTMLElement | null>(null);
  // *Arrange pages* chosen: back to the arrangement, from a page or from flipping through.
  const toArrangement = () => {
    setPicture(null);
    setFlipping(null);
  };
  // The picture page being designed, opened from the workspace or flipping through: *Image*, a
  // tool of *Arrange* while it is, loads its design.
  const [picture, setPicture] = useState<PictureSelection | null>(null);
  const choosePicture = (page: PictureSelection | null) => {
    setPicture(page);
    if (page) setTool("layout");
    setSubTool((s) => ({
      ...s,
      layout: page ? "image" : s.layout === "image" ? "arrange" : s.layout,
    }));
  };
  const subTools = (k: Tool): readonly SubTool[] => {
    if (k !== "layout") return SUB_TOOLS[k];
    if (picture) return ["arrange", "image"];
    return flipping ? ["arrange", "flip"] : SUB_TOOLS[k];
  };
  // The panel shown: the chosen tool's chosen tool.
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
  // Undo and redo: the settings changed while the editor is open, and the page design's steps.
  // One stack for the session: neither a new preview nor a build clears it.
  const history = useEditorHistory<SettingsForm>((to, from) => putBack(to, from));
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
  const [error, setError] = useState<string | null>(null);
  // What the release holds, for *Content* (book-designer.md §8).
  const [held, setHeld] = useState<ReleaseContentView | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again after a change elsewhere.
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
  }, [api, sync]);

  // The release's pages, generated once at least: the last build's, kept while another is pending.
  const built = build.builtSettings !== null;
  // A build is pending (book-designer.md §8): the pages are shown as they are, read-only.
  const pending = buildPending(build, form);
  // The built PDFs' sizes in bytes, for *Download*.
  const [sizes, setSizes] = useState<Partial<Record<PdfName, number | null>>>({});
  // The PDFs being made again with an arrangement (book-designer.md §6.6): the editor is
  // covered, as for a build.
  const remaking = build.arrangement.status === "queued" || build.arrangement.status === "building";
  const building = waiting(build.status) || remaking;
  // The text set again with its sides swapped (for leaves between books that share a sheet), made
  // behind: nothing waits for it but the PDFs, and the pages shown that need it.
  const mirroring = build.status === "done" && waiting(build.mirror);
  // Asked for the PDFs, and waiting for the mirrored text they need (the owner, 2026-12-12: the
  // PDFs are made only when asked for, at the download).
  const finishing = build.arrangement.status === "waiting";
  // The tab says so, for a tab left behind (the owner's request, 2026-12-10).
  useTabTitle(
    building || finishing,
    build.status === "failed" || build.arrangement.status === "failed",
    {
      generating: t("tabGenerating"),
      ready: t("tabReady"),
      failed: t("tabFailed"),
    },
  );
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
  const controls = controlsOf({ phase, build, boost, spread, first, images });
  // *Download* waits for the first build; while another is pending it's shown, read-only.
  // Open while the PDFs are being finished too, to say so.
  // The PDFs themselves are made there when they're asked for, so it's open once the pages are built.
  const downloadOff = build.status !== "done" && !finishing;
  const panel: Panel =
    tool === "compile" && downloadOff
      ? "arrange"
      : tool === "layout" && subTool.layout === "image" && !(picture && built)
        ? "arrange"
        : tool === "layout" && subTool.layout === "arrange" && flipping
          ? "flip"
          : subTool[tool];
  // The settings section woken from its summary (`RestingSection`), one at a time: all rest again
  // when another tool is chosen.
  const [awake, setAwake] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: rests when the tool shown changes
  useEffect(() => setAwake(null), [panel, toolModal]);
  // The arrangement fills the main column once pages are generated, and *Image* works on a page
  // of it. While a build is pending they're read-only.
  // Flipping through, its pages are the ones looked at: *Notes on this page* opens over them,
  // leaving them in view (the owner, 2026-12-12).
  const onFlip = !!flipping && !picture && (panel === "arrange" || panel === "flip");
  const notesOverFlip = useRef(false);
  if (panel !== "page") notesOverFlip.current = onFlip;
  const flipShown = built && (onFlip || (panel === "page" && !!flipping && notesOverFlip.current));
  const [flipVerses, setFlipVerses] = useState<[string | null, string | null]>([null, null]);
  const showArrange =
    ((panel === "arrange" || panel === "flip" || panel === "image") && built) || flipShown;

  const reload = useCallback(async () => {
    const res = await fetch(api).catch(() => null);
    if (res?.ok) setBuild(((await res.json()) as ReleaseState).build);
  }, [api]);

  // The form as it is now, for a change made after an await.
  const formNow = useRef(form);
  formNow.current = form;
  const settle = useRef(async () => {});

  /** Previews a book with settings, saving them on the release. */
  const run = useCallback(
    async (
      settings: LayoutSettings | null,
      change: Partial<Pick<Shown, "book" | "boost" | "first">> = {},
      /** Quick mode following the form (`follow`): the form stays as typed. */
      following = false,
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
      if (!following) setForm(formOf(settings));
      setBook(next.book);
      setBoost(next.boost);
      setFirst(next.first);
      setPreview({
        local: true,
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
        body: JSON.stringify({ ...next, base: settingsOf(synced.current) ?? settings }),
      }).catch(() => null);
      if (!res?.ok) {
        const code = res ? await errorCode(res) : "unavailable";
        if (code === "changed-elsewhere") return void settle.current();
        setFailed(code);
        return;
      }
      const made = (await res.json()) as { build: Build; preview: Preview };
      setBuild(made.build);
      // Merged with another device's changes: they're taken into the form.
      const sent = { ...formNow.current, ...formOf(settings) };
      const theirs = { ...formOf(made.build.settings), ...printFormOf(made.build.print) };
      synced.current = theirs;
      if (!same(settingsOf(theirs), settingsOf(sent))) {
        setForm((f) => rebaseForm(f, sent, theirs).form);
        setElsewhere(true);
      }
      setPreview(made.preview);
      setGeneration((g) => g + 1);
    },
    [api, book, books, boost, first],
  );

  // The preview at first: the release's settings (made at once if stored), quick mode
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

  // Quick mode previews each change at once (book-designer.md §8): once the typing pauses, and
  // once the preview before is made.
  useEffect(() => {
    if (!boost || phase !== "stale" || !shown) return;
    const settings = settingsOf(form);
    if (!settings) return;
    const timer = setTimeout(() => run(settings, {}, true), QUICK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [boost, phase, shown, form, run]);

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
    if (!preview || preview.local || !waiting(preview.status)) return;
    const timer = setTimeout(async () => {
      const mode = preview.boost ? "boost" : "full";
      const res = await fetch(`${api}/previews/${preview.book}/${mode}/${preview.first}`).catch(
        () => null,
      );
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

  useEffect(() => {
    if (!mirroring) return;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [mirroring, reload]);

  // The sizes of the PDFs, once they're built: read again for each made.
  const madeKey = controls.hasPdf ? `${build.pages} ${build.arrangement.made}` : null;
  useEffect(() => {
    setSizes({});
    if (!madeKey) return;
    let live = true;
    (async () => {
      const res = await fetch(`${api}/files`).catch(() => null);
      if (!res?.ok || !live) return;
      const { files } = (await res.json()) as { files: Record<string, number | null> };
      if (live) setSizes(Object.fromEntries(PDF_FILES.map((f) => [f, files[`${f}.pdf`] ?? null])));
    })();
    return () => {
      live = false;
    };
  }, [api, madeKey]);

  // A full build is asked about until it's done; it carries on when the page is left.
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [building, reload]);

  /** "Undo: top margin 15 mm": what a step changed, for the button's tooltip. */
  const named = (step: (typeof history)["nextUndo"], which: "undo" | "redo") => {
    const what = stepLabel(step, (k, v) => t(k as never, v as never), unit);
    return what ? t(`history.${which}`, { what }) : null;
  };
  /** The user changes the settings (and *Custom* in Page size): a step to undo. */
  const setField = (change: Partial<SettingsForm>, custom = customSize) => {
    history.record({ form, customSize }, { form: { ...form, ...change }, customSize: custom });
    setForm((f) => ({ ...f, ...change }));
    if (custom !== customSize) setCustomSize(custom);
  };
  /** Takes in what another tab or device saved. */
  const takeIn = async () => {
    const res = await fetch(api).catch(() => null);
    if (!res?.ok) return;
    const next = (await res.json()) as ReleaseState;
    // Published elsewhere, it's locked: the page is read again.
    if (next.release.publishedAt !== state.release.publishedAt) return window.location.reload();
    setBuild(next.build);
    const theirs = { ...formOf(next.build.settings), ...printFormOf(next.build.print) };
    if (!same(settingsOf(theirs), settingsOf(synced.current))) {
      const was = formNow.current;
      const taken = rebaseForm(was, synced.current, theirs);
      synced.current = taken.base;
      // A save of this tab's own still on its way changes nothing here: only another's does.
      if (taken.form !== was) {
        setForm(taken.form);
        history.clear();
        setElsewhere(true);
        // The preview shown follows, if it showed the form as it was.
        const now = settingsOf(taken.form);
        if (!taken.clashed && shown && now && same(shown.settings, settingsOf(was))) void run(now);
      }
    }
    // What's still being changed in the designer is saved before its page is read again.
    openDesigner()?.flush();
    setSync((n) => n + 1);
  };
  useReleaseStamp(
    api,
    () => void takeIn(),
    () => window.location.assign("/bible-printing"),
  );
  // A preview's save refused: the same setting was changed on both.
  settle.current = async () => {
    const res = await fetch(api).catch(() => null);
    if (!res?.ok) return;
    const next = (await res.json()) as ReleaseState;
    const theirs = { ...formOf(next.build.settings), ...printFormOf(next.build.print) };
    const mine = formNow.current;
    const taken = rebaseForm(mine, synced.current, theirs);
    // What's still different, whichever side: told in words.
    const clashing = (Object.keys(theirs) as (keyof SettingsForm)[]).filter(
      (k) => !same(taken.form[k], theirs[k]),
    );
    const keep = await keepMine.ask(settingsLines(taken.form, theirs, clashing, tr, unit));
    synced.current = theirs;
    setBuild(next.build);
    history.clear();
    // What was changed on both stays as it is here (still in `taken.base` as it was), or is theirs.
    const form = { ...taken.form };
    if (!keep)
      for (const key of Object.keys(theirs) as (keyof SettingsForm)[])
        if (!same(taken.base[key], theirs[key])) Object.assign(form, { [key]: theirs[key] });
    setForm(form);
    const settings = settingsOf(form);
    if (settings) await run(settings);
  };
  // The form's print fields are the release's own: kept in step with them.
  const printKey = JSON.stringify(build.print);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when its print settings change.
  useEffect(() => {
    setForm((f) => ({ ...f, ...printFormOf(build.print) }));
    synced.current = { ...synced.current, ...printFormOf(build.print) };
  }, [printKey]);
  // The workspace with no pages generated yet: a card to generate them. Nothing is
  // generated until it's chosen (the owner, 2026-12-11); the button waits for the preview of the
  // settings as they are, and a change not previewed yet shows the preview, which says so.
  const startCard =
    (panel === "arrange" || panel === "image") &&
    !built &&
    !building &&
    (shown === null || phase === "current" || phase === "generating");
  const makeFiles = async () => {
    setError(null);
    const res = await fetch(`${api}/arrange`, { method: "POST" }).catch(() => null);
    if (!res?.ok) setError(res ? await errorCode(res) : "unavailable");
    await reload();
  };
  const [designSlot, setDesignSlot] = useState<HTMLElement | null>(null);
  // The pages as the arranging view last had them.
  const [arranged, setArranged] = useState<{
    pages: number;
    text: number;
    pictures: number;
  } | null>(null);
  const sheetsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * Saves the print settings on the release (`record`: as the user's change, a step to undo);
   * false when the user called it off.
   */
  const savePrint = async (change: Partial<SettingsForm>, record = true): Promise<boolean> => {
    const next = { ...form, ...change };
    // A binding in the other group (bound or flat) leaves a build pending: the pages are kept
    // until then, read-only, and Undo puts the binding back.
    if (record) setField(change);
    else setForm((f) => ({ ...f, ...change }));
    const s = settingsOf(next);
    if (!s) return true;
    const printIn = (f: SettingsForm) => {
      const format = settingsOf(f)?.format;
      if (!format) return null;
      const { binding, caliper, booklet, sheet: leaf } = format;
      return {
        binding,
        caliper,
        ...(booklet ? { booklet } : {}),
        ...(leaf ? { sheet: leaf } : {}),
      };
    };
    let print = printIn(next);
    let from = build.print;
    for (;;) {
      const res = await fetch(`${api}/print`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        // The base in the form's own terms, so only what was changed differs from it.
        body: JSON.stringify({ print, base: printIn({ ...next, ...printFormOf(from) }) ?? from }),
      }).catch(() => null);
      if (res?.ok) {
        setError(null);
        break;
      }
      const code = res ? await errorCode(res) : "unavailable";
      if (code !== "changed-elsewhere") {
        setError(code);
        break;
      }
      const there = await fetch(api).catch(() => null);
      if (!there?.ok) break;
      const theirsPrint = ((await there.json()) as ReleaseState).build.print;
      const theirForm = { ...next, ...printFormOf(theirsPrint) };
      if (!(await keepMine.ask(settingsLines(next, theirForm, PRINT_FIELDS, tr, unit)))) break;
      from = theirsPrint;
      print = printIn({ ...next, ...printFormOf(from), ...change });
    }
    await reload();
    return true;
  };
  /**
   * Undo or redo puts back the fields a step changed (`useEditorHistory`), from `from` to `to`,
   * leaving the others as they are now: the print fields saved on the release, as changing them
   * does, the rest only in the form. False when the user called it off.
   */
  async function putBack(
    to: Snapshot<SettingsForm>,
    from: Snapshot<SettingsForm>,
  ): Promise<boolean> {
    const keys = (Object.keys(to.form) as (keyof SettingsForm)[]).filter(
      (k) => JSON.stringify(to.form[k]) !== JSON.stringify(from.form[k]),
    );
    const change: Partial<SettingsForm> = Object.fromEntries(keys.map((k) => [k, to.form[k]]));
    const print = PRINT_FIELDS.filter((k) => keys.includes(k));
    if (
      print.length > 0 &&
      !(await savePrint(Object.fromEntries(print.map((k) => [k, to.form[k]])), false))
    )
      return false;
    setForm((f) => ({ ...f, ...change }));
    if (to.customSize !== from.customSize) setCustomSize(to.customSize);
    return true;
  }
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
  // `save`: a choice from a list is saved on the release at once, typed numbers when left.
  const setSheet = (change: Partial<SettingsForm>, save = false) =>
    save ? savePrint({ ...sheet, ...change }) : setField({ ...sheet, ...change });
  const bookletThickness =
    Math.round((Number(form.sheets) || 0) * 4 * (Number(form.caliper) || 0) * 100) / 100;
  const totalThickness = Math.round((build.pages ?? 0) * (Number(form.caliper) || 0) * 10) / 10;
  const sheetsValid = (() => {
    const n = Number(form.sheets);
    return (
      Number.isInteger(n) && n >= options.booklet.sheets.min && n <= options.booklet.sheets.max
    );
  })();
  const sheetFits = paperFits(
    { width: Number(sheet.sheetWidth), height: Number(sheet.sheetHeight) },
    Number(form.width),
    Number(form.height),
  );
  // Another binding's sheet paper: none until one is chosen.
  const setLeaf = (change: Partial<SettingsForm>, save = false) =>
    save ? savePrint(change) : setField(change);
  const leafOk =
    form.leafPaper === "" ||
    leafFits(
      { width: Number(form.leafWidth), height: Number(form.leafHeight) },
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
      disabled: controls.settingsLocked,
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
      disabled={controls.settingsLocked}
    />
  );

  const startBuild = async () => {
    setAsking(null);
    // The tool's modal (under 72rem) would cover the editor's waiting spinner.
    setToolModal(null);
    const res = await fetch(`${api}/build`, { method: "POST" }).catch(() => null);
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
  // The preview last made, and its settings' format: while the next is made, it stays on the desk
  // under *Generating*, so the pane keeps its size (the owner's request, 2026-12-08).
  const [lastMade, setLastMade] = useState<{
    preview: Preview;
    generation: number;
    format: LayoutSettings["format"];
  } | null>(null);
  useEffect(() => {
    if (preview?.status === "done" && shown)
      setLastMade({ preview, generation, format: shown.settings.format });
  }, [preview, generation, shown]);
  const keeping = preview !== null && waiting(preview.status) && lastMade !== null;
  const drawn = keeping
    ? lastMade
    : preview && shown
      ? { preview, generation, format: shown.settings.format }
      : null;
  const drawnImages = drawn?.preview.status === "done" ? drawn.preview.images : 0;
  const drawnPages = keeping && drawn ? spreadOf(spread, drawn.preview.first, drawnImages) : pages;
  // The chapters on each of the preview's pages, for *Notes on this page*: null for a preview made
  // before they were kept.
  const [chapters, setChapters] = useState<PreviewChapters | null | undefined>(undefined);
  const previewKey =
    preview?.status === "done"
      ? `${preview.book}/${preview.boost ? "boost" : "full"}/${preview.first}`
      : null;
  useEffect(() => {
    setChapters(undefined);
    if (!previewKey) return;
    let live = true;
    fetch(`${api}/previews/${previewKey}/chapters?g=${generation}`)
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
  const shownPages = flipShown
    ? versesShown(books, flipVerses)
    : pagesShown(preview, chapters, pages);
  const pageNotes = usePageNotes(api, shownPages);
  const onPage = held ? shownPageSize(held, shownPages, pageNotes, form.content) : null;
  // *Notes on this page* is only for a page being looked at that has some (the owner,
  // 2026-12-11): off in the arranging view, but on while flipping through. Left on while it's
  // open, to close it.
  const pageOff = panel !== "page" && ((showArrange && !flipShown) || startCard || !onPage?.any);
  // Zoomed in, a new spread starts at its first page (its right one when the left is blank).
  const leftBlank = pages.left === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the spread or zoom changes
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = leftBlank ? el.scrollWidth : 0;
  }, [spread, zoom, leftBlank]);
  // The page as printed: its trim size plus the bleed on each side, as the preview images are.
  const printed = drawn?.format ?? shown?.settings.format;
  // At *Actual size*, scaled by the screen's calibration.
  const actualWidth = printed
    ? `${(printed.width + 2 * printed.bleed) * calibration}mm`
    : undefined;
  const rulers = guides.on && printed && drawnImages > 0 ? { ...printed, unit: guides.unit } : null;
  const image = (n: number | null) =>
    n === null || !drawn ? (
      <div className="preview-page blank" />
    ) : (
      // biome-ignore lint/performance/noImgElement: a stored page image, not one Next can optimize
      <img
        className="preview-page"
        draggable={false}
        src={`${api}/previews/${drawn.preview.book}/${drawn.preview.boost ? "boost" : "full"}/${drawn.preview.first}/${n}?g=${drawn.generation}`}
        alt={t("pageImage", { page: n })}
        // Its page's shape while it loads, so the pane doesn't shrink and grow.
        style={{
          aspectRatio: `${drawn.format.width + 2 * drawn.format.bleed} / ${drawn.format.height + 2 * drawn.format.bleed}`,
        }}
      />
    );
  const bookName = books.find((b) => b.osis === book)?.name ?? book;
  const presets = options.presets;
  // A size that matches no common one (stored with the release, say) is custom too.
  const size = customSize ? "custom" : presetOf(form, presets);

  // A field out of its limits (or empty) keeps its section awake, so what stops the preview shows.
  const outOfLimits = (name: keyof SettingsForm, limits: string) => {
    const text = String(form[name]).trim();
    const n = Number(text);
    const range = options.limits[limits];
    return (
      text === "" ||
      !Number.isFinite(n) ||
      (range !== undefined && (n < range.min || n > range.max))
    );
  };
  const shownLength = (mm: string) => {
    const n = Number(mm);
    return Number.isFinite(n) && mm.trim() !== "" ? String(inUnit(n, unit)) : mm;
  };
  /** A section of a tool's settings, at rest as its summary (`RestingSection`). */
  const restSection = (
    key: string,
    title: string,
    summary: React.ReactNode,
    invalid: boolean,
    fields: React.ReactNode,
    help?: React.ReactNode,
  ) => (
    <RestingSection
      title={title}
      summary={summary}
      help={help}
      awake={awake === key || invalid}
      onToggle={() => setAwake((a) => (a === key ? null : key))}
      // Until the page has hydrated a press would be lost.
      disabled={controls.settingsLocked || !hydrated}
    >
      {fields}
    </RestingSection>
  );
  const preset = presets.find((x) => x.id === size);
  const margins = {
    top: shownLength(String(form.top)),
    bottom: shownLength(String(form.bottom)),
    inner: shownLength(String(form.inner)),
    outer: shownLength(String(form.outer)),
  };

  // The parts the saddle stitch's sheet paper and another binding's share.
  const paperLine = (paper: string, width: string, height: string) =>
    t("paperOption", {
      name: paper === "custom" ? t("custom") : paperNames(`paper.${paper}`),
      ...measured(Number(width), Number(height)),
    });
  const paperOptions = () => (
    <>
      {options.booklet.papers.map((p) => (
        <option key={p.id} value={p.id}>
          {t("paperOption", {
            name: paperNames(`paper.${p.id}`),
            ...measured(p.width, p.height),
          })}
        </option>
      ))}
      <option value="custom">{t("custom")}</option>
    </>
  );
  /** A paper's width and height: typed in only for a custom paper; a named one fills them in. */
  const paperSides = <K extends "sheetWidth" | "sheetHeight" | "leafWidth" | "leafHeight">(
    keys: readonly [K, K],
    custom: boolean,
    values: Pick<SettingsForm, K>,
    fits: boolean,
    set: (change: Partial<SettingsForm>) => void,
  ) => (
    <div className="field-pair">
      {keys.map((k, i) => (
        <label key={k}>
          <span>{t(i === 0 ? "width" : "height", { unit: "mm" })}</span>
          <input
            type="number"
            step="any"
            min={options.booklet.paper.min}
            max={options.booklet.paper.max}
            value={values[k]}
            disabled={controls.settingsLocked}
            readOnly={!custom}
            tabIndex={custom ? undefined : -1}
            aria-invalid={fits ? undefined : true}
            aria-describedby={fits ? undefined : "sheet-paper-error"}
            onChange={(e) => set({ [k]: e.currentTarget.value })}
            onBlur={() => savePrint({})}
          />
        </label>
      ))}
    </div>
  );
  const placeField = (onPlace: (place: SheetPlace) => void) => (
    <label>
      <span>{t("place")}</span>
      <select
        value={form.place}
        disabled={controls.settingsLocked}
        onChange={(e) => onPlace(e.currentTarget.value as SheetPlace)}
      >
        {SHEET_PLACES.map((v) => (
          <option key={v} value={v}>
            {t(`places.${v}`)}
          </option>
        ))}
      </select>
      <small>{t("placeHelp", { edge: flipEdge(form) })}</small>
    </label>
  );

  /** The words a *Content* tool prints, for its heading in the accordion; null for the rest. */
  const wordsOf = (k: SubTool): number | null => {
    if (!held) return null;
    if (k === "books") return includedBooks(held.books, form.content.books).words;
    if (k === "annotations") return annotationWords(held.collections, form.content.annotations);
    return k === "notes" ? noteWords(held.notes, form.content.notes) : null;
  };

  /** A tool's fields and actions: in the left column's toolbox, or in a modal under 72rem. */
  const panelContent = (p: Panel) => (
    <>
      {p === "books" || p === "annotations" || p === "notes" || p === "page" ? (
        <ContentTool
          panel={p}
          handle={handle}
          api={api}
          sections={sections}
          view={held}
          value={form.content}
          onChange={(content) => setField({ content })}
          onImported={(view, added, ticked) => {
            setHeld(view);
            // The API left the import out of the settings saved before it: the settings shown
            // are those.
            setShown((s) => (s ? { ...s, settings: withLeftOut(s.settings, added) } : s));
            // The form, and each step before, leave it out too (the owner's design, 2026-12-08):
            // what was ticked to import it is then printed, a step of its own, so undoing it
            // leaves the import in, ticked off.
            const base = {
              ...formNow.current,
              content: contentLeftOut(formNow.current.content, added),
            };
            history.rebase((f) => ({ ...f, content: contentLeftOut(f.content, added) }));
            // The server's settings leave it out too: not a change from another device.
            synced.current = {
              ...synced.current,
              content: contentLeftOut(synced.current.content, added),
            };
            setForm(base);
            if (ticked) {
              const next = { ...base, content: contentPutBack(base.content, ticked) };
              history.record({ form: base, customSize }, { form: next, customSize });
              setForm(next);
            }
            reload();
          }}
          disabled={controls.settingsLocked}
          draft={state.release.publishedAt === null}
          pages={shownPages}
          pageNotes={pageNotes}
        />
      ) : null}
      {p === "margins" ? (
        <>
          {restSection(
            "size",
            t("commonSizes"),
            preset
              ? presetLabel(preset)
              : t("sizeAtRest", measured(Number(form.width), Number(form.height))),
            outOfLimits("width", "width") || outOfLimits("height", "height"),
            <>
              <label>
                <span>{t("commonSizes")}</span>
                <select
                  value={size}
                  disabled={controls.settingsLocked}
                  onChange={(e) => {
                    const p = presets.find((x) => x.id === e.currentTarget.value);
                    setField(p ? { width: String(p.width), height: String(p.height) } : {}, !p);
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
                    disabled={controls.settingsLocked}
                  />
                ))}
              </div>
            </>,
          )}
          {restSection(
            "margins",
            t("marginsHeading"),
            <>
              <MarginsBook
                width={String(form.width)}
                height={String(form.height)}
                top={String(form.top)}
                bottom={String(form.bottom)}
                inner={String(form.inner)}
                outer={String(form.outer)}
                gutter={String(form.gutter)}
                shown={margins}
              />
              <span className="visually-hidden">{t("marginsAtRest", { ...margins, unit })}</span>
              <span className="rest-line">
                {t("gutterAtRest", { value: shownLength(String(form.gutter)), unit })}
              </span>
              {form.bleed ? <span className="rest-line">{t("bleedAtRest")}</span> : null}
            </>,
            (["top", "bottom", "inner", "outer"] as const).some((k) => outOfLimits(k, "margin")) ||
              outOfLimits("gutter", "gutter"),
            <>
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
                    disabled={controls.settingsLocked}
                    onChange={(e) => setField({ bleed: e.currentTarget.checked })}
                  />
                  <span>{t("bleed")}</span>
                </label>
                <HelpTip label={t("bleedHelpLabel")}>{t("bleedHelp")}</HelpTip>
              </div>
            </>,
            <HelpTip label={t("insideHelpLabel")}>{t("insideHelp")}</HelpTip>,
          )}
        </>
      ) : null}
      {p === "font" ? (
        <>
          {restSection(
            "font",
            t("font"),
            t("fontAtRest", { font: form.font, size: form.fontSize, leading: form.leading }),
            outOfLimits("fontSize", "fontSize") || outOfLimits("leading", "leading"),
            <>
              <label>
                <span>{t("font")}</span>
                <select
                  value={form.font}
                  disabled={controls.settingsLocked}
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
            </>,
          )}
          {/* The page numbers and the running head, with the type (the owner's place for them, 2026-12-08). */}
          {restSection(
            "numbers",
            t("tool.numbers"),
            <>
              <span className="rest-line">
                {t("atRest", { label: t("numbersAt"), value: t(`positions.${form.numbers}`) })}
              </span>
              <span className="rest-line">
                {t("atRest", { label: t("headAt"), value: t(`positions.${form.head}`) })}
              </span>
            </>,
            false,
            <>
              <label>
                <span>{t("numbersAt")}</span>
                <select
                  value={form.numbers}
                  disabled={controls.settingsLocked}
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
                  disabled={controls.settingsLocked}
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
            </>,
          )}
        </>
      ) : null}
      {p === "flip" ? <div ref={setFlipSlot} /> : null}
      {p === "paper" ? (
        <>
          {/*
           * The sheets the book is printed on, first in *Paper*: a saddle stitch's hold two
           * pages a side (the owner's place, 2026-12-08), another binding's one (2026-12-10).
           */}
          {form.binding === "saddle"
            ? restSection(
                "paper",
                t("bookletPaper"),
                <>
                  <span className="rest-line">
                    {paperLine(sheet.paper, sheet.sheetWidth, sheet.sheetHeight)}
                  </span>
                  <span className="rest-line">{t(`places.${form.place}`)}</span>
                </>,
                !sheetFits,
                <>
                  <label>
                    <span>{t("bookletPaper")}</span>
                    <select
                      value={sheet.paper}
                      disabled={controls.settingsLocked}
                      onChange={(e) => {
                        const p = options.booklet.papers.find(
                          (x) => x.id === e.currentTarget.value,
                        );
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
                      {paperOptions()}
                    </select>
                  </label>
                  {paperSides(
                    ["sheetWidth", "sheetHeight"],
                    sheet.paper === "custom",
                    sheet,
                    sheetFits,
                    setSheet,
                  )}
                  {sheetFits ? null : (
                    <p id="sheet-paper-error" role="alert" className="error">
                      {t(
                        "sheetPaperTooSmall",
                        measured(2 * Number(form.width), Number(form.height)),
                      )}
                    </p>
                  )}
                  {placeField((place) => setSheet({ place }, true))}
                  <Compensation
                    x={form.offsetX}
                    y={form.offsetY}
                    preferred={unit}
                    disabled={controls.settingsLocked}
                    onChange={(change) => setSheet(change)}
                    onLeave={() => savePrint({})}
                  />
                </>,
              )
            : restSection(
                "paper",
                t("bookletPaper"),
                form.leafPaper === "" ? (
                  t("sameAsPage")
                ) : (
                  <>
                    <span className="rest-line">
                      {paperLine(form.leafPaper, form.leafWidth, form.leafHeight)}
                    </span>
                    <span className="rest-line">{t(`places.${form.place}`)}</span>
                  </>
                ),
                !leafOk,
                <>
                  <label>
                    <span>{t("bookletPaper")}</span>
                    <select
                      value={form.leafPaper}
                      disabled={controls.settingsLocked}
                      onChange={(e) => {
                        const id = e.currentTarget.value;
                        const p = options.booklet.papers.find((x) => x.id === id);
                        setLeaf(
                          p
                            ? {
                                leafPaper: p.id,
                                leafWidth: String(p.width),
                                leafHeight: String(p.height),
                              }
                            : id === ""
                              ? { leafPaper: "", leafWidth: "", leafHeight: "" }
                              : // A custom paper starts at the page's own size.
                                {
                                  leafPaper: "custom",
                                  leafWidth: form.leafWidth || form.width,
                                  leafHeight: form.leafHeight || form.height,
                                },
                          true,
                        );
                      }}
                    >
                      <option value="">{t("sameAsPage")}</option>
                      {paperOptions()}
                    </select>
                  </label>
                  {form.leafPaper === "" ? null : (
                    <>
                      {paperSides(
                        ["leafWidth", "leafHeight"],
                        form.leafPaper === "custom",
                        form,
                        leafOk,
                        setLeaf,
                      )}
                      {leafOk ? null : (
                        <p id="sheet-paper-error" role="alert" className="error">
                          {t(
                            "leafPaperTooSmall",
                            measured(Number(form.width), Number(form.height)),
                          )}
                        </p>
                      )}
                      {placeField((place) => setLeaf({ place }, true))}
                      <Compensation
                        x={form.offsetX}
                        y={form.offsetY}
                        preferred={unit}
                        disabled={controls.settingsLocked}
                        onChange={(change) => setLeaf(change)}
                        onLeave={() => savePrint({})}
                      />
                    </>
                  )}
                </>,
              )}
          {/* A saddle-stitched book's booklets with its binding (the owner's place, 2026-12-08). */}
          {restSection(
            "binding",
            t("binding"),
            <>
              <span className="rest-line">{t(`bindings.${form.binding}`)}</span>
              {form.binding === "saddle" ? (
                <span className="rest-line">
                  {t("sheetsAtRest", {
                    sheets: Number(form.sheets) || 0,
                    pages: (Number(form.sheets) || 0) * 4,
                    thickness: bookletThickness,
                  })}
                </span>
              ) : null}
            </>,
            form.binding === "saddle" && !sheetsValid,
            <>
              <label>
                <span>{t("binding")}</span>
                <select
                  value={form.binding}
                  disabled={controls.settingsLocked || form.binding === "saddle"}
                  onChange={(e) => {
                    const binding = e.currentTarget.value as SettingsForm["binding"];
                    // A booklet's sheet holds two pages, another binding's one: the position
                    // chosen on one isn't carried to the other.
                    const other = (binding === "saddle") !== (form.binding === "saddle");
                    setSheet({ binding, ...(other ? { place: "center" as const } : {}) }, true);
                  }}
                >
                  {options.bindings
                    .filter((b) => (b === "saddle") === (form.binding === "saddle"))
                    .map((b) => (
                      <option key={b} value={b}>
                        {t(`bindings.${b}`)}
                      </option>
                    ))}
                </select>
                {form.binding === "saddle" ? <small>{t("bindingSaddleFixed")}</small> : null}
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
                        disabled={controls.settingsLocked}
                        onChange={(e) => {
                          // Saved as it's changed (the arrows don't leave the field), after a pause.
                          const sheets = e.currentTarget.value;
                          setSheet({ sheets });
                          if (sheetsTimer.current) clearTimeout(sheetsTimer.current);
                          sheetsTimer.current = setTimeout(
                            () => savePrint({ ...sheet, sheets }),
                            500,
                          );
                        }}
                        onBlur={() => savePrint({})}
                      />
                    </label>
                    {/* A booklet's pages (4 to a sheet) times the paper's thickness a page. */}
                    <div className="field">
                      <span className="field-label">{t("bookletThickness")}</span>
                      <output className="field-output">
                        {t("mm", { value: bookletThickness })}
                      </output>
                    </div>
                  </div>
                  <small>{t("bookletHelp", { pages: (Number(form.sheets) || 0) * 4 })}</small>
                </>
              ) : null}
            </>,
          )}
          {restSection(
            "caliper",
            t("caliperTitle"),
            <>
              <span className="rest-line">{t("perPage", { value: form.caliper })}</span>
              {build.pages ? (
                <span className="rest-line">
                  {t("atRest", {
                    label: t("totalThickness"),
                    value: t("mm", { value: totalThickness }),
                  })}
                </span>
              ) : null}
            </>,
            outOfLimits("caliper", "caliper"),
            <div className="field-pair">
              {number("caliper", t("caliper"), "caliper", {
                help: { label: t("caliperHelpLabel"), text: t("caliperHelp") },
                onCommit: () => savePrint({}),
              })}
              {/* The whole book: its pages times the paper's thickness a page. */}
              <div className="field">
                {build.pages ? (
                  <>
                    <span className="field-label">{t("totalThickness")}</span>
                    <output className="field-output">{t("mm", { value: totalThickness })}</output>
                  </>
                ) : null}
              </div>
            </div>,
          )}
        </>
      ) : null}
      {p === "arrange" ? (
        // How to use the workspace, and the book's pages (the owner, 2026-12-11).
        <>
          <p>{t(form.binding === "saddle" ? "arrangeHelpBooklets" : "arrangeHelpBooks")}</p>
          <dl className="build-results" aria-label={t("results")}>
            {(
              [
                ["pictures", arranged?.pictures ?? null],
                ["text", arranged?.text ?? null],
                ["pages", arranged?.pages ?? build.pages],
              ] as const
            ).map(([key, value]) => (
              <Fragment key={key}>
                <dt>{t(`totals.${key}`)}</dt>
                <dd>{value === null ? "—" : t("totals.value", { value })}</dd>
              </Fragment>
            ))}
          </dl>
        </>
      ) : null}
      {p === "arrange" && controls.buildFailed ? (
        <div className="build-actions">
          <p role="alert" className="error">
            {t("buildFailed")}
          </p>
        </div>
      ) : null}
      {p === "image" ? (
        // The chosen picture page's image: filled in by the arranging view.
        <div ref={setDesignSlot} className="arrange-design-slot" />
      ) : null}
      {p === "download" ? (
        <div className="build-actions" data-pending={pending ? "" : undefined} inert={pending}>
          {finishing ? (
            <p role="status">{t("downloadFinishing")}</p>
          ) : build.status === "done" && !build.ready ? (
            <>
              {remaking ? (
                <p role="status">{t("arrangeMaking")}</p>
              ) : build.arrangement.status === "failed" ? (
                <p role="alert" className="error">
                  {t("arrangeFailed")}
                </p>
              ) : (
                <p>{t("arrangeOutdated")}</p>
              )}
              {/* The PDFs are made when they're asked for, here (the owner, 2026-12-12). */}
              <button
                type="button"
                className="action-button"
                disabled={remaking || !hydrated}
                onClick={() => void makeFiles()}
              >
                {t("arrangeMake")}
              </button>
            </>
          ) : controls.hasPdf ? (
            <>
              <dl className="build-results" aria-label={t("results")}>
                <dt>{t("resultPages")}</dt>
                <dd>{build.pages}</dd>
                <dt>{t("resultSpine")}</dt>
                <dd>{t("mm", { value: build.spine ?? 0 })}</dd>
                <dt>{t("resultInside")}</dt>
                <dd>{t("mm", { value: build.innerMargin ?? 0 })}</dd>
                <dt>{t("resultRenderer")}</dt>
                <dd>{build.renderer}</dd>
              </dl>
              {/* The three PDFs, each with its size and a download link; *Publish* under them. */}
              <ul className="pdf-files" aria-label={t("download")}>
                {pdfFilesFor(build.print.binding).map((f) => {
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
                        href={`${api}/files/${f}.pdf`}
                        download
                        title={name}
                        aria-disabled={controls.buildOff || pending || undefined}
                        onClick={(e) => {
                          if (controls.buildOff || pending) {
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
                disabled={controls.publishOff || pending}
                onClick={() => setAsking("publish")}
              >
                {t("publish")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </>
  );

  // The preview pane is hidden while *Arrange pages* (and the page editor) or its *Generate now*
  // card fills the main column: its undo and redo then go above them, and under 72rem its tools
  // menu, so they can still be reached. One of each is mounted at a time (undo's keys are its).
  const paneHidden = showArrange || startCard;
  const historyButtons = (
    <HistoryButtons
      undoTitle={named(history.nextUndo, "undo")}
      redoTitle={named(history.nextRedo, "redo")}
      empty={!history.nextUndo && !history.nextRedo}
      canUndo={history.canUndo(pending)}
      canRedo={history.canRedo(pending)}
      onUndo={() => void history.undo(pending)}
      onRedo={() => void history.redo(pending)}
      disabled={controls.covered || controls.settingsLocked || !hydrated}
    />
  );
  /** A tool chosen in the *Tools* menu (under 72rem): it opens in a modal. */
  const openFromMenu = (k: Tool, sk: SubTool) => {
    setToolsOpen(false);
    // A tool also fills the main column behind its modal (the preview, or the
    // workspace): the editor opens on the workspace. *Download* leaves it as is.
    if (sk !== "flip" && sk !== "download") {
      // *Arrange pages* closes the page open in the page editor.
      if (sk === "arrange") toArrangement();
      setTool(k);
      setSubTool((s) => ({ ...s, [k]: sk }));
    }
    if (sk === "flip") {
      setTool(k);
      setSubTool((s) => ({ ...s, layout: "arrange" }));
    }
    if (sk === "download") setFlipping(null);
    // The workspace has no settings of its own to show in a modal.
    if (sk !== "arrange" || controls.buildFailed) setToolModal(sk);
  };

  const toolsMenuEl = (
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
          {TOOLS.map((k) => (
            <fieldset key={k} className="tools-menu-group">
              <legend className="tools-menu-heading">
                {k === "layout" ? (
                  <button type="button" onClick={() => openFromMenu(k, "arrange")}>
                    <ToolIcon tool={k} />
                    {t(`tool.${k}`)}
                  </button>
                ) : (
                  <>
                    <ToolIcon tool={k} />
                    {t(`tool.${k}`)}
                  </>
                )}
              </legend>
              {subTools(k)
                .filter((sk) => sk !== "arrange")
                .map((sk) => (
                  <button
                    key={sk}
                    type="button"
                    className="tools-menu-item"
                    aria-haspopup="dialog"
                    disabled={(sk === "download" && downloadOff) || (sk === "page" && pageOff)}
                    onClick={() => openFromMenu(k, sk)}
                  >
                    <ToolIcon tool={sk} />
                    {t(`tool.${sk}`)}
                  </button>
                ))}
            </fieldset>
          ))}
        </div>
      ) : null}
    </div>
  );

  // What the stale preview doesn't show yet, said as the changes themselves (the owner,
  // 2026-12-12: nothing vague), the first few.
  const staleLines = shown
    ? settingsLines(
        form,
        { ...formOf(shown.settings), ...printFormOf(build.print) },
        Object.keys(form) as (keyof SettingsForm)[],
        tr,
        unit,
      ).mine
    : [];
  const staleText =
    staleLines.length > 0
      ? t("previewStaleChanged", {
          changes:
            staleLines.slice(0, 3).join(", ") +
            (staleLines.length > 3 ? ` +${staleLines.length - 3}` : ""),
        })
      : t("previewStaleText");

  // The preview's state, in the toolbox's header.
  const previewStatus = (
    <PreviewStatus
      phase={phase}
      boost={boost}
      disabled={!hydrated || controls.covered}
      // On every tool but the arrangement, whose workspace has it in the middle, whenever a build
      // is pending (the owner, 2026-12-10 and 2026-12-12).
      build={{
        needed: pending && !showArrange,
        disabled: controls.buildOff,
        onBuild: () => setAsking("build"),
      }}
    />
  );

  // The accordion's open tool closed by pressing it again; another one shown opens.
  const [folded, setFolded] = useState(false);
  // One group open at a time (the owner, 2026-12-11), with none of its tools: a heading only shows
  // its list. The tool shown some other way (a page opened) opens its group and itself.
  const shownGroup = TOOLS.find((k) => subTools(k).includes(panel));
  // What *Arrange*'s box holds, kept while it slides shut.
  const layoutPanel = subTools("layout").includes(panel) ? panel : "arrange";
  const [openGroup, setOpenGroup] = useState<Tool | null>(shownGroup ?? null);
  // The top-level button last pressed, deep blue, shut or open (the owner, 2026-12-11).
  const [chosenGroup, setChosenGroup] = useState<Tool | null>(shownGroup ?? null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the tool shown
  useEffect(() => {
    setFolded(false);
    if (shownGroup) setChosenGroup(shownGroup);
    setOpenGroup(shownGroup ?? null);
  }, [panel]);
  /** A tool of the toolbox's accordion chosen: it opens, and the main column follows it. */
  const openPanel = (k: Tool, sk: SubTool) => {
    // *Arrange pages* closes the page open in the page editor.
    if (sk === "arrange") toArrangement();
    if (sk === "download") setFlipping(null);
    setTool(k);
    // *Flip through* is the arrangement's, shown while it is.
    setSubTool((s) => ({ ...s, [k]: sk === "flip" ? "arrange" : sk }));
  };

  return (
    <div className="edition-editor build-editor">
      {crumbs}
      <aside className="edition-aside">
        {/* The toolbox, the column's full height (the owner's design, 2026-12-08): the edition's
         name and the release's as its header, then an accordion (the owner, 2026-12-11): a heading
         for each group, its tools under it, the chosen one opening to its panel. */}
        <div className="toolbox-frame">
          <header className="toolbox-head">
            {head}
            {/* What's done to the release: the header's top right (the owner's design, 2026-12-09). */}
            <div className="toolbox-actions">
              {previewStatus}
              {actions}
            </div>
          </header>
          {figure ? <div className="toolbox-figure">{figure}</div> : null}
          <div className="toolbox-accordion">
            {TOOLS.map((k) => (
              <div key={k} className="accordion-group">
                <h3 className="accordion-heading">
                  <button
                    type="button"
                    aria-expanded={openGroup === k}
                    data-active={chosenGroup === k ? "" : undefined}
                    title={k === "compile" && downloadOff ? t("downloadBuildFirst") : undefined}
                    disabled={controls.covered || !hydrated || (k === "compile" && downloadOff)}
                    onClick={() => {
                      setChosenGroup(k);
                      // *Arrange* is its own tool: it shows the workspace and its settings, and
                      // pressed again with them showing, closes.
                      if (k === "layout" && !(openGroup === k && panel === "arrange")) {
                        openPanel(k, "arrange");
                        setOpenGroup(k);
                        return;
                      }
                      setOpenGroup((g) => (g === k ? null : k));
                      setFolded(true);
                    }}
                  >
                    <ToolIcon tool={k} />
                    {t(`tool.${k}`)}
                  </button>
                </h3>
                {/* Flipping through or a page open, their content takes its place. */}
                {k === "layout" ? (
                  <Collapse open={openGroup === k && subTools(k).includes(panel)}>
                    <div className="accordion-item">
                      <section
                        className="toolbox account-form"
                        aria-label={t(`tool.${layoutPanel}`)}
                      >
                        {panelContent(layoutPanel)}
                      </section>
                    </div>
                  </Collapse>
                ) : null}
                <Collapse open={openGroup === k && k !== "layout"}>
                  {(k === "layout" ? [] : subTools(k)).map((sk) => {
                    const open = panel === sk && !folded;
                    const off = (sk === "download" && downloadOff) || (sk === "page" && pageOff);
                    const count = sk === "page" && !pageOff ? onPage : null;
                    const words = wordsOf(sk);
                    return (
                      <div key={sk} className="accordion-item">
                        {/* Its heading and toolbox, one card, shadowed while open. */}
                        <div className="accordion-card" data-open={open ? "" : undefined}>
                          <h4>
                            <button
                              type="button"
                              className="accordion-tool"
                              aria-label={t(`tool.${sk}`)}
                              aria-describedby={
                                words === null && !count ? undefined : `words-${sk}`
                              }
                              aria-expanded={open}
                              title={off && sk === "download" ? t("downloadBuildFirst") : undefined}
                              disabled={controls.covered || !hydrated || off}
                              onClick={() => {
                                // The open one closes, the main column left as it is.
                                setFolded(open);
                                if (!open) openPanel(k, sk);
                              }}
                            >
                              <ToolIcon tool={sk} />
                              {t(`tool.${sk}`)}
                              {count ? (
                                <span id={`words-${sk}`} className="tool-words">
                                  {t("content.pageSize", {
                                    chapters: count.chapters,
                                    words: count.words,
                                    book:
                                      books.find((b) => b.osis === count.book)?.name ?? count.book,
                                  })}
                                </span>
                              ) : null}
                              {words === null ? null : (
                                <span id={`words-${sk}`} className="tool-words">
                                  {sk === "books" && held ? (
                                    <>
                                      {t(
                                        "content.booksCount",
                                        includedBooks(held.books, form.content.books),
                                      )}
                                      ,{" "}
                                    </>
                                  ) : null}
                                  {t("content.annotationsSize", { words })}
                                </span>
                              )}
                            </button>
                          </h4>
                          <Collapse open={open}>
                            <section className="toolbox account-form" aria-label={t(`tool.${sk}`)}>
                              {panelContent(sk)}
                            </section>
                          </Collapse>
                        </div>
                      </div>
                    );
                  })}
                </Collapse>
              </div>
            ))}
          </div>
        </div>
        {keepMine.node}
        {elsewhere ? (
          <p role="status" className="sync-note">
            {t("syncUpdated")}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="error">
            {text(error)}
          </p>
        ) : null}
      </aside>
      <div className="edition-main">
        {/* *Generate now*'s card has no header of its own: undo, redo and the tools above it. */}
        {startCard ? (
          <div className="main-tools">
            {toolsMenuEl}
            {historyButtons}
          </div>
        ) : null}
        {startCard ? (
          // No pages generated to arrange (none yet, or set for another binding): a card in the
          // preview's place, generating them as the preview's state does (the owner's design,
          // 2026-12-08).
          <section className="build-start" aria-label={t("tool.arrange")}>
            <div className="build-start-card">
              <p>{t(built ? "buildNeeded" : "buildNotYet")}</p>
              <button
                type="button"
                className="action-button"
                disabled={controls.buildOff || !hydrated}
                // The card says it takes a few minutes: no question first (the owner, 2026-12-12).
                onClick={() => void startBuild()}
              >
                {t("buildNow")}
              </button>
            </div>
          </section>
        ) : showArrange ? (
          <ArrangeView
            flipping={flipping}
            onFlipping={(to) => {
              setFlipping(to);
              // A place chosen in the tool's modal (under 72rem) is shown behind it.
              setToolModal(null);
            }}
            flipSlot={flipSlot}
            menu={toolsMenuEl}
            onCounts={setArranged}
            onVerses={(first, last) => setFlipVerses([first, last])}
            onBack={() => {
              // Always to the workspace's tiles (the owner, 2026-12-12).
              toArrangement();
              setTool("layout");
              setSubTool((s) => ({ ...s, layout: "arrange" }));
            }}
            tools={historyButtons}
            api={api}
            build={build}
            readOnly={pending}
            rebuild={
              pending
                ? {
                    text: t("rebuildPending"),
                    label: t("buildPdf"),
                    title: t("buildStale"),
                    disabled: controls.buildOff || !hydrated,
                    onClick: () => void startBuild(),
                  }
                : undefined
            }
            onChanged={reload}
            designSlot={designSlot}
            selected={picture}
            onSelect={choosePicture}
            sync={sync}
            onElsewhere={() => setElsewhere(true)}
            designing={panel === "image"}
            unit={unit}
          />
        ) : null}
        {/* The preview pane: a header toolbar with the book, the page turns and the preview modes. */}
        <section className="preview-pane" aria-label={t("preview")} hidden={paneHidden}>
          <div className="preview-bar">
            <div className="preview-book">
              {/* Under 72rem the tools are a menu here, each opening in a modal, in place of the
                  left column's toolbox (globals.css shows one or the other). */}
              {paneHidden ? null : toolsMenuEl}
              {/* The book and its page count, kept together (a row of its own on a phone); undo
                  and redo before them (the owner's place for them, 2026-12-08). */}
              <div className="preview-title">
                {paneHidden ? null : historyButtons}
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
              {/* Under 72rem, where the toolbox's tabs aren't: before quick mode; on a phone,
                  beside the tools menu. */}
              {previewStatus}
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
                  {image(drawnPages.left)}
                  {image(drawnPages.right)}
                  {/* With bleed, the page images reach past the trim: its line shows where the
                      paper is cut. */}
                  {printed && printed.bleed > 0 && drawnImages > 0 ? (
                    <div className="preview-trims" aria-hidden="true">
                      {[drawnPages.left, drawnPages.right].map((n, i) => (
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
                {movable.on && printed && drawnImages > 0 ? (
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
            {/* Stale: the pages faded (the owner's design, 2026-12-08), still turned, scrolled and
                used; the preview's state says how to make them again. */}
            {phase === "stale" && !boost ? (
              <div className="preview-over stale">
                <div className="build-start-card">
                  <p>{staleText}</p>
                  <button
                    type="button"
                    className="action-button"
                    title={t("previewStale")}
                    disabled={!hydrated || controls.covered}
                    onClick={() => run(settingsOf(form))}
                  >
                    {t("regenerate")}
                  </button>
                </div>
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
        <Modal
          title={t("buildPdf")}
          closeLabel={t("close")}
          onClose={() => setAsking(null)}
          // Not the last step: its help says what comes after (the owner, 2026-12-05), beside
          // the title (2026-12-08).
          help={<HelpTip label={t("buildHelpLabel")}>{t("buildHelp")}</HelpTip>}
        >
          {built ? <p>{t("buildNeeded")}</p> : null}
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
      {asking === "publish" ? (
        <PublishModal
          api={api}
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
            {/* The preview's state, the header's being behind the modal: on every tool, to
                generate the pages whenever a build is pending (the owner, 2026-12-10). */}
            <div className="modal-status">{previewStatus}</div>
            {panelContent(toolModal)}
            {/* *Download* has its own buttons; × closes it. */}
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
    </div>
  );
}

/** *Publish*: the declaration form; *Publish* stays off until it's named and the box is ticked. */
function PublishModal({
  api,
  declaration,
  back,
  onClose,
}: {
  api: string;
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
            body: JSON.stringify({ name: name.trim(), declaration, accepted: true }),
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
      {tool === "flip" ? (
        <>
          <path d="M3 5h8v14H3z" />
          <path d="M13 5h8v14h-8z" />
          <path d="M6 12h3M15 12h3" />
        </>
      ) : null}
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
      {tool === "paper" ? (
        <>
          <path d="M7 3h9l3 3v11H7z" />
          <path d="M16 3v3h3" />
          <path d="M4 7v14h11" />
        </>
      ) : null}
      {tool === "font" ? (
        <>
          <path d="M5 20L12 4l7 16" />
          <path d="M8 14h8" />
        </>
      ) : null}
      {tool === "arrange" || tool === "layout" ? (
        <>
          <rect x="3" y="4" width="8" height="16" rx="1" />
          <rect x="13" y="4" width="8" height="16" rx="1" />
        </>
      ) : null}
      {tool === "compile" ? (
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
function versesShown(
  books: readonly { osis: string; name: string }[],
  [first, last]: readonly [string | null, string | null],
): ShownPages {
  // "1 Samuel 3:4": the book's name ("Psalm" before a chapter), then chapter and verse. A spread
  // that runs into the next book shows the notes of the one it starts in.
  const read = (v: string | null) => {
    const m = v ? /^(.+) (\d+):\d+/.exec(v) : null;
    const book = m ? books.find((b) => b.name === m[1] || b.name === `${m[1]}s`) : undefined;
    return m && book ? { book: book.osis, chapter: Number(m[2]) } : null;
  };
  const from = read(first) ?? read(last);
  if (!from) return { state: "none" };
  const to = read(last);
  return {
    state: "ready",
    book: from.book,
    from: from.chapter,
    to: to?.book === from.book ? to.chapter : from.chapter,
  };
}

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
