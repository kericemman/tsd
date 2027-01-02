import Link from "next/link";
import Image from "next/image";
import { HeaderDisclosure, SectionNav } from "@/components/section-nav";
import { brand } from "@/modules/domain/brand";
import { categories } from "@/modules/publication/categories";
import { publicFeatures } from "@/modules/publication/features";
import { formatEditionDate } from "@/modules/publication/presentation";
import { currentPremiumUser } from "@/modules/premium/auth";

const sections = [
  { label: "Home", href: "/" },
  { label: "Latest", href: "/latest" },
  { label: "Kenya", href: "/kenya" },
  { label: "Africa", href: "/africa" },
  { label: "AI", href: "/ai" },
  { label: "Business", href: "/business" },
  { label: "Startups", href: "/startups" },
  { label: "Developers", href: "/developers" },
  { label: "Cybersecurity", href: "/cybersecurity" },
  { label: "Opportunities", href: "/opportunities" },
  { label: "Explainers", href: "/explainers" },
] as const;

const allSections = categories.map(({ slug, label }) => ({ label, href: `/${slug}` }));

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="10.8" cy="10.8" r="6.8" />
      <path d="m16 16 5 5" />
    </svg>
  );
}

export async function SiteHeader({ preview = false }: { preview?: boolean }) {
  const user = preview ? null : await currentPremiumUser().catch(() => null);
  const features = publicFeatures();
  const showAccount = !preview && (user || features.accounts);
  const signupOpen = process.env.EMAIL_SIGNUP_OPEN === "true";
  const today = formatEditionDate(new Date());
  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="site-header">
        <div className="site-shell masthead">
          <Link
            className="brand-logo"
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
          <p className="masthead-date">{today}</p>
          <div className="masthead-actions">
            <form className="header-search" action="/search" method="get" role="search">
              <label className="visually-hidden" htmlFor="header-search">
                Search {brand.name}
              </label>
              <input
                id="header-search"
                name="q"
                type="search"
                required
                minLength={2}
                maxLength={150}
                placeholder="Search stories"
              />
              <button type="submit" aria-label="Search">
                <SearchIcon />
              </button>
            </form>
            <Link className="header-search-link" href="/search" aria-label="Search">
              <SearchIcon />
            </Link>
            <HeaderDisclosure className="header-menu">
              <summary>
                <span className="menu-icon" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>Menu</span>
              </summary>
              <div className="header-menu-panel">
                <p>{today}</p>
                <SectionNav items={allSections} label="All sections" className="header-menu-nav" />
                <nav className="header-menu-nav header-menu-secondary" aria-label="More">
                  {signupOpen && <Link href="/#daily-email">Get the daily email</Link>}
                  <Link href="/about">About us</Link>
                  <Link href="/editorial-policy">Editorial policy</Link>
                  {features.brief && <Link href="/brief">TSD Brief</Link>}
                  {showAccount &&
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
              </div>
            </HeaderDisclosure>
          </div>
        </div>
      </header>
      <div className="site-nav">
        <div className="site-shell">
          <SectionNav items={sections} label="Sections" className="header-nav" />
          <div className="header-links">
            {signupOpen && (
              <Link className="header-email" href="/#daily-email">
                Get the daily email
              </Link>
            )}
            {features.brief && (
              <Link className="header-brief" href="/brief">
                TSD Brief
              </Link>
            )}
            {showAccount &&
              (user ? (
                <HeaderDisclosure className="header-account-menu">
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
                </HeaderDisclosure>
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
      </div>
    </>
  );
}
