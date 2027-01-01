import Image from "next/image";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { JsonLd } from "@/components/json-ld";
import type { StorySummary } from "@/modules/publication/repository";
import { categories } from "@/modules/publication/categories";
import { categoryLabel, formatStoryDate, storyTypeLabel } from "@/modules/publication/presentation";
import { publicFeatures } from "@/modules/publication/features";
import { brand } from "@/modules/domain/brand";
import { publicSiteUrl } from "@/lib/public-urls";

export function PageFrame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "NewsMediaOrganization",
          name: brand.name,
          url: publicSiteUrl(),
          logo: new URL(brand.assets.primaryPng, publicSiteUrl()).toString(),
        }}
      />
      <SiteHeader />
      <main id="main-content">{children}</main>
      <SiteFooter />
    </>
  );
}

export function SiteFooter() {
  const features = publicFeatures();
  return (
    <footer className="site-footer">
      <div className="site-shell">
        <div className="footer-top">
          <div className="footer-intro">
            <Image
              className="footer-logo"
              src={brand.assets.reversed}
              alt={brand.name}
              width={2400}
              height={430}
              unoptimized
            />
            <p>Clear, verified technology news and intelligence for Kenya, Africa and the world.</p>
          </div>
          <nav aria-label="Explore coverage">
            <h2>Explore</h2>
            <Link href="/latest">Latest stories</Link>
            <Link href="/kenya">Kenya tech</Link>
            <Link href="/africa">Africa tech</Link>
            <Link href="/ai">Artificial intelligence</Link>
            {features.brief && <Link href="/brief">TSD Brief</Link>}
          </nav>
          <nav aria-label={`About ${brand.name}`}>
            <h2>About us</h2>
            <Link href="/about">Our newsroom</Link>
            <Link href="/editorial-policy">Editorial policy</Link>
            <Link href="/corrections">Corrections</Link>
            <Link href="/authors">Authors</Link>
            <Link href="/contact">Contact</Link>
          </nav>
          <nav aria-label="Policies">
            <h2>Information</h2>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/sponsored-content-policy">Sponsored content policy</Link>
            {features.premium && <Link href="/premium">Premium</Link>}
          </nav>
        </div>
        <div className="footer-bottom">
          <span>
            © {new Date().getFullYear()} {brand.name}. All rights reserved.
          </span>
          <span>Independent reporting. Human editorial approval.</span>
          <Link href="#main-content">Back to top ↑</Link>
        </div>
      </div>
    </footer>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
}) {
  return (
    <header className="page-heading site-shell">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </header>
  );
}

export function EmptyCoverage({
  title = "No stories published here yet",
  detail = "Stories appear here once an editor has approved them.",
}: {
  title?: string;
  detail?: string;
}) {
  return (
    <div className="empty-coverage">
      <h2>{title}</h2>
      <p>{detail}</p>
      <Link href="/about">
        How Tech Stories Daily works <span aria-hidden="true">→</span>
      </Link>
    </div>
  );
}

export function StoryLabel({ category, type }: { category: string; type: string }) {
  const typeLabel = storyTypeLabel(type, category);
  return (
    <p className="story-label">
      <Link href={`/${category}`}>{categoryLabel(category)}</Link>
      {typeLabel && <span>{typeLabel}</span>}
    </p>
  );
}

export function StoryRow({ story, compact = false }: { story: StorySummary; compact?: boolean }) {
  return (
    <article className={compact ? "story-row story-row-compact" : "story-row"}>
      <div>
        <StoryLabel category={story.category} type={story.type} />
        <h3>
          <Link href={`/article/${story.slug}`}>{story.headline}</Link>
        </h3>
        {!compact && <p>{story.standfirst}</p>}
        <small>
          <time dateTime={story.publishedAt}>{formatStoryDate(story.publishedAt)}</time>
        </small>
      </div>
      {story.hero && (
        // The headline is the link; the picture repeats it, so keyboards and screen readers skip it.
        <Link
          className="story-thumb"
          href={`/article/${story.slug}`}
          tabIndex={-1}
          aria-hidden="true"
        >
          <Image
            src={story.hero.src}
            alt=""
            width={story.hero.width}
            height={story.hero.height}
            unoptimized
          />
        </Link>
      )}
    </article>
  );
}

export function StoryList({ stories }: { stories: StorySummary[] }) {
  if (!stories.length) return <EmptyCoverage />;
  return (
    <div className="story-list">
      {stories.map((story) => (
        <StoryRow key={story.id} story={story} />
      ))}
    </div>
  );
}

/** The main story of a page, with its picture when it has one. */
export function LeadStory({ story }: { story: StorySummary }) {
  return (
    <article className={story.hero ? "lead-story" : "lead-story lead-story-text"}>
      {story.hero && (
        <Link
          className="lead-picture"
          href={`/article/${story.slug}`}
          tabIndex={-1}
          aria-hidden="true"
        >
          <Image
            src={story.hero.src}
            alt=""
            width={story.hero.width}
            height={story.hero.height}
            priority
            unoptimized
          />
        </Link>
      )}
      <StoryLabel category={story.category} type={story.type} />
      <h2>
        <Link href={`/article/${story.slug}`}>{story.headline}</Link>
      </h2>
      <p>{story.standfirst}</p>
      <small>
        {story.authorName} ·{" "}
        <time dateTime={story.publishedAt}>{formatStoryDate(story.publishedAt)}</time>
      </small>
    </article>
  );
}

export function HowWeReport() {
  return (
    <section className="how-we-report">
      <h2>How we report</h2>
      <ul>
        <li>Sources are listed with the story, so you can check them yourself.</li>
        <li>A person approves every story before it is published.</li>
        <li>When we get something wrong, we correct it in public.</li>
      </ul>
      <Link href="/editorial-policy">Read our editorial policy</Link>
    </section>
  );
}

export function SectionDirectory({ current }: { current?: string }) {
  return (
    <nav className="section-directory" aria-label="Browse by section">
      <ul>
        {categories
          .filter((category) => category.slug !== "latest" && category.slug !== current)
          .map((category) => (
            <li key={category.slug}>
              <Link href={`/${category.slug}`}>{category.label}</Link>
              <span>{category.description}</span>
            </li>
          ))}
      </ul>
    </nav>
  );
}
