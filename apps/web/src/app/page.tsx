import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { currentAccount } from "../account/api.ts";
import { instance } from "../instance.ts";
import { translations } from "../reader/api.ts";
import { HomeSearch } from "../reader/HomeSearch.tsx";
import { defaultTranslation } from "../translations/menu.ts";

interface Props {
  searchParams: Promise<{ t?: string; error?: string }>;
}

export default async function Home({ searchParams }: Props) {
  const { t: translation, error } = await searchParams;
  const t = await getTranslations("site");
  const errors = await getTranslations("errors");
  const s = await getTranslations("search");
  const ta = await getTranslations("account");
  const account = await currentAccount();
  const { accountsOpen } = await instance();
  const catalog = await translations().catch(() => []);
  return (
    <section className="landing">
      <div className="landing-art">
        <div className="landing-card">
          {account ? (
            // Signed in, the book is how to reach the account page (the header has nothing here).
            // It looks like the plain logo: nothing marks it as a link.
            <a href="/account" className="landing-logo" aria-label={ta("yourAccount")}>
              <Image src="/brand/logo-128.png" width={128} height={128} alt="" />
            </a>
          ) : (
            <Image src="/brand/logo-128.png" width={128} height={128} alt="" />
          )}
          <h1>{t("name")}</h1>
          <p>{t("tagline")}</p>
        </div>
      </div>
      <HomeSearch
        translation={translation ?? defaultTranslation(catalog, account, "leb")}
        catalog={catalog.map((c) => c.id)}
        labels={{
          field: s("homeField"),
          placeholder: s("homePlaceholder"),
          initial: s("homeInitial"),
          button: s("homeGo"),
        }}
      />
      {error ? (
        <p className="error" role="alert">
          {errors.has(error) ? errors(error) : errors("unavailable")}
        </p>
      ) : null}
      {account || !accountsOpen ? null : (
        <p className="landing-signin">
          <a href="/sign-in">{ta("signIn")}</a>
        </p>
      )}
      <aside className="home-banner" aria-labelledby="home-banner-title">
        {/* A plain image, not next/image: the file is served as it was made, with the notice
            in it that says it is AI-generated (Hailuo's terms forbid removing it). */}
        {/* biome-ignore lint/performance/noImgElement: see above */}
        <img src="/brand/home-banner.jpg" alt="" width={1568} height={672} loading="lazy" />
        <div className="home-banner-text">
          <h2 id="home-banner-title">{t("bannerTitle")}</h2>
          <p>{t("bannerText")}</p>
          <a className="action-button" href="/guide">
            {t("bannerButton")}
          </a>
        </div>
      </aside>
    </section>
  );
}
