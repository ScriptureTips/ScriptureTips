import type { LayoutOptions, LayoutSettings, PdfBuild } from "../compilations/api.ts";

/** How often a page with a build in progress asks how it's going. */
export const POLL_MS = 3000;

export const pending = (b: PdfBuild) => b.status === "queued" || b.status === "building";

/** The files a printer needs. */
export const PRINT_FILES = [
  { name: "book.pdf", label: "downloadBook" },
  { name: "cover.pdf", label: "downloadCover" },
] as const;

export const printable = (b: PdfBuild) => PRINT_FILES.every((f) => b.files.includes(f.name));

/** A published build's number under its release's: R1E2. Drafts have none. */
export const buildLabel = (release: number, build: number) => `R${release}E${build}`;

/** What a release's heading is made of ("R1 · First printing"). */
export const releaseName = ({ number, title }: { number: number; title: string }) => ({
  number,
  title,
});

/** The preset a page size is, if it's one. */
export const presetOf = (presets: LayoutOptions["presets"], format: LayoutSettings["format"]) =>
  presets.find((p) => p.width === format.width && p.height === format.height)?.id ?? null;
