import { getTranslations } from "next-intl/server";

/** A step of the trail: what it's called, and where it is (the page shown needs no address). */
export interface Crumb {
  label: string;
  href?: string;
}

/**
 * Where a page is, at its top left: *Home*, then the pages above it, each a link, then its own
 * name. Every page but the home page starts with one.
 */
export async function Breadcrumbs({ trail }: { trail: Crumb[] }) {
  const t = await getTranslations("breadcrumbs");
  const all: Crumb[] = [{ label: t("home"), href: "/" }, ...trail];
  return (
    <nav className="breadcrumbs" aria-label={t("label")}>
      <ol>
        {all.map((c, i) => (
          // The label too: two steps may go to one address.
          <li key={`${c.href ?? ""} ${c.label}`}>
            {c.href && i < all.length - 1 ? (
              <a href={c.href}>{c.label}</a>
            ) : (
              <span aria-current="page">{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
