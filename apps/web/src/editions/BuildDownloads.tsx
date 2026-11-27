import { useTranslations } from "next-intl";
import type { PdfBuild } from "../compilations/api.ts";
import { PRINT_FILES } from "./builds.ts";

/** Links to a build's book and cover, those of them that are stored. */
export function BuildDownloads({ slug, build }: { slug: string; build: PdfBuild }) {
  const t = useTranslations("editionBuild");
  const stored = PRINT_FILES.filter((f) => build.files.includes(f.name));
  if (stored.length === 0) return null;
  return (
    <p className="build-actions">
      {stored.map((f) => (
        <a
          key={f.name}
          className="action-button"
          href={`/api/compilations/${slug}/pdf-builds/${build.id}/${f.name}`}
          download
        >
          {t(f.label)}
        </a>
      ))}
    </p>
  );
}
