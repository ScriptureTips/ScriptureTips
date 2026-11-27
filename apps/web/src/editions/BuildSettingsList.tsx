import { useTranslations } from "next-intl";
import type { LayoutOptions, PdfBuild } from "../compilations/api.ts";
import { presetOf } from "./builds.ts";
import { paperName } from "./paperName.ts";

/**
 * A published build's settings, to read and to copy by hand into another build: named and
 * grouped as a draft's form has them (`BuildSettingsForm`).
 */
export function BuildSettingsList({
  build,
  presets,
}: {
  build: PdfBuild;
  presets: LayoutOptions["presets"];
}) {
  const t = useTranslations("editionBuild");
  const tl = useTranslations("layout");
  const tp = useTranslations("pdfBuilds");
  if (!build.settings) return null;
  const { format, fonts } = build.settings;
  const yes = (on: boolean) => (on ? t("yes") : t("no"));
  const size = tl("size", { width: format.width, height: format.height });

  const groups: [string, [string, string | number][]][] = [
    [
      tl("page"),
      [
        [tl("paper"), paperName(presetOf(presets, format), size)],
        [tl("binding"), tp(`bindings.${format.binding}`)],
        [tl("caliper"), format.caliper],
        [tl("color"), yes(format.color)],
        [t("bleed"), format.bleed],
      ],
    ],
    [
      tl("margins"),
      [
        [tl("top"), format.margins.top],
        [tl("bottom"), format.margins.bottom],
        [tl("inner"), format.margins.inner],
        [tl("outer"), format.margins.outer],
        [tl("gutter"), format.gutter],
      ],
    ],
    [
      tl("type"),
      [
        [tl("font"), fonts.body],
        [tl("fontSize"), format.fontSize],
        [tl("leading"), format.leading],
      ],
    ],
  ];
  // What came of them.
  const result: [string, string | number][] = [];
  if (build.scope) result.push([t("scope"), build.scope]);
  if (build.innerMargin !== null) result.push([t("innerPrinted"), build.innerMargin]);
  if (build.renderer) result.push([t("renderer"), build.renderer]);
  if (result.length > 0) groups.push([t("result"), result]);

  return (
    <section className="build-settings" aria-labelledby="build-settings-title">
      <h2 id="build-settings-title">{t("settings")}</h2>
      {groups.map(([name, rows]) => (
        <section key={name}>
          <h3>{name}</h3>
          <dl>
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </section>
  );
}
