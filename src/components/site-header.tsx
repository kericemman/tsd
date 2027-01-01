import Link from "next/link";
import Image from "next/image";
import { brand } from "@/modules/domain/brand";
import { publicFeatures } from "@/modules/publication/features";
import { currentPremiumUser } from "@/modules/premium/auth";

const sections = [
  ["Latest", "/latest"],
  ["Kenya", "/kenya"],
  ["Africa", "/africa"],
  ["AI", "/ai"],
  ["Business", "/business"],
  ["Developers", "/developers"],
  ["Opportunities", "/opportunities"],
  ["Explainers", "/explainers"],
] as const;

export async function SiteHeader({ preview = false }: { preview?: boolean }) {
  const user = preview ? null : await currentPremiumUser().catch(() => null);
  const features = publicFeatures();
  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="site-header">
        <div className="masthead-top">
          <div className="site-shell masthead-top-inner">
            <span>Independent technology journalism for Africa</span>
            <span>Kenya · Africa · The world</span>
          </div>
        </div>
        <div className="site-shell masthead-main">
          <Link
            className="brand-logo brand-logo-header"
            href={preview ? "/design-preview/article" : "/"}
            aria-label={`${brand.name} home`}
          >
            <Image
              src={brand.assets.primary}
              alt={brand.name}
              width={2400}
              height={430}
              priority
              unoptimized
            />
          </Link>
          <div className="masthead-actions">
            <span className="masthead-promise">
              News that matters.
              <br />
              Context that stays.
            </span>
            <Link className="header-search" href="/search" aria-label={`Search ${brand.name}`}>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <circle cx="10.8" cy="10.8" r="6.8" />
                <path d="m16 16 5 5" />
              </svg>
              <span>Search</span>
            </Link>
            {features.brief && (
              <Link className="header-brief" href="/brief">
                TSD Brief <span aria-hidden="true">↗</span>
              </Link>
            )}
            {!preview &&
              (user || features.accounts) &&
              (user ? (
                <details className="header-account-menu">
                  <summary>
                    My TSD account <span aria-hidden="true">⌄</span>
                  </summary>
                  <nav aria-label="Account">
                    <Link href="/premium/account#membership">Subscription</Link>
                    <Link href="/premium/account#preferences">News preferences</Link>
                    <form action="/api/premium/auth/sign-out" method="post">
                      <button type="submit">Sign out</button>
                    </form>
                  </nav>
                </details>
              ) : (
                <>
                  <Link className="header-account-link" href="/sign-in">
                    Sign in
                  </Link>
                  <Link className="header-create-link" href="/register">
                    Create account
                  </Link>
                </>
              ))}
          </div>
        </div>
        <div className="site-nav-wrap">
          <div className="site-shell site-nav-inner">
            <nav className="header-nav" aria-label="Primary">
              {sections.map(([name, href]) =>
                preview ? (
                  <span key={href}>{name}</span>
                ) : (
                  <Link key={href} href={href}>
                    {name}
                  </Link>
                ),
              )}
            </nav>
            <details className="header-menu">
              <summary>
                <span>Explore</span>
                <span className="menu-icon" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              </summary>
              <nav aria-label="Mobile primary">
                {sections.map(([name, href]) =>
                  preview ? (
                    <span key={href}>{name}</span>
                  ) : (
                    <Link key={href} href={href}>
                      {name}
                    </Link>
                  ),
                )}
                <Link href="/search">Search</Link>
                {features.brief && <Link href="/brief">TSD Brief</Link>}
                {!preview &&
                  (user || features.accounts) &&
                  (user ? (
                    <>
                      <Link href="/premium/account#membership">Subscription</Link>
                      <Link href="/premium/account#preferences">News preferences</Link>
                      <form action="/api/premium/auth/sign-out" method="post">
                        <button type="submit" className="header-menu-signout">
                          Sign out
                        </button>
                      </form>
                    </>
                  ) : (
                    <>
                      <Link href="/sign-in">Sign in</Link>
                      <Link href="/register">Create account</Link>
                    </>
                  ))}
              </nav>
            </details>
            <span className="nav-edition">Independent technology journalism</span>
          </div>
        </div>
      </header>
    </>
  );
}
