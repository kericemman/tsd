import Image from "next/image";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { JsonLd } from "@/components/json-ld";
import type { StorySummary } from "@/modules/publication/repository";
import { categories } from "@/modules/publication/categories";
import { categoryLabel, formatStoryAge, storyTypeLabel } from "@/modules/publication/presentation";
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
            <h2>Sections</h2>
            <div className="footer-sections">
              {categories.map((category) => (
                <Link key={category.slug} href={`/${category.slug}`}>
                  {category.label}
                </Link>
              ))}
            </div>
            {features.brief && <Link href="/brief">TSD Brief</Link>}
          </nav>
          <nav aria-label={`About ${brand.name}`}>
            <h2>About</h2>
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

export function PageHeading({ title, description }: { title: string; description?: string }) {
  return (
    <header className="page-heading site-shell">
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
      <Link href="/about">How Tech Stories Daily works</Link>
    </div>
  );
}

/**
 * Section, story type and age on one line, such as "Kenya · Explainer · 2 hrs ago".
 * `inSection` leaves the section out where the page or block already says it.
 */
export function StoryMeta({ story, inSection }: { story: StorySummary; inSection?: boolean }) {
  const typeLabel = storyTypeLabel(story.type, story.category);
  return (
    <p className="story-meta">
      {!inSection && <Link href={`/${story.category}`}>{categoryLabel(story.category)}</Link>}
      {typeLabel && <span>{typeLabel}</span>}
      <time dateTime={story.publishedAt}>{formatStoryAge(story.publishedAt)}</time>
    </p>
  );
}

/** The headline beside it is the link, so keyboards and screen readers skip the picture. */
function StoryPicture({ story, priority }: { story: StorySummary; priority?: boolean }) {
  if (!story.hero) return null;
  return (
    <Link
      className="story-picture"
      href={`/article/${story.slug}`}
      tabIndex={-1}
      aria-hidden="true"
    >
      <Image
        src={story.hero.src}
        alt=""
        width={story.hero.width}
        height={story.hero.height}
        priority={priority}
        unoptimized
      />
    </Link>
  );
}

/** One line in a list: headline on the left, small picture on the right. */
export function StoryRow({
  story,
  summary = false,
  inSection,
}: {
  story: StorySummary;
  summary?: boolean;
  inSection?: boolean;
}) {
  return (
    <article className={summary ? "story-row story-row-summary" : "story-row"}>
      <div>
        <h3>
          <Link href={`/article/${story.slug}`}>{story.headline}</Link>
        </h3>
        {summary && <p className="story-summary">{story.standfirst}</p>}
        <StoryMeta story={story} inSection={inSection} />
      </div>
      <StoryPicture story={story} />
    </article>
  );
}

/** Picture on top, headline below. */
export function StoryCard({ story, inSection }: { story: StorySummary; inSection?: boolean }) {
  return (
    <article className="story-card">
      <StoryPicture story={story} />
      <h3>
        <Link href={`/article/${story.slug}`}>{story.headline}</Link>
      </h3>
      <StoryMeta story={story} inSection={inSection} />
    </article>
  );
}

/** Headlines with their age and no pictures, for a narrow column. */
export function HeadlineList({ stories }: { stories: StorySummary[] }) {
  return (
    <ul className="headline-list">
      {stories.map((story) => (
        <li key={story.id}>
          <time dateTime={story.publishedAt}>{formatStoryAge(story.publishedAt)}</time>
          <h3>
            <Link href={`/article/${story.slug}`}>{story.headline}</Link>
          </h3>
        </li>
      ))}
    </ul>
  );
}

export function SectionHeading({ id, title, href }: { id: string; title: string; href?: string }) {
  return (
    <div className="section-heading">
      <h2 id={id}>{title}</h2>
      {href && (
        <Link href={href} aria-label={`See all: ${title}`}>
          See all
        </Link>
      )}
    </div>
  );
}

export function StoryList({
  stories,
  inSection,
}: {
  stories: StorySummary[];
  inSection?: boolean;
}) {
  if (!stories.length) return <EmptyCoverage />;
  return (
    <div className="story-list">
      {stories.map((story) => (
        <StoryRow key={story.id} story={story} summary inSection={inSection} />
      ))}
    </div>
  );
}

/** The main story of a page, with its picture when it has one. */
export function LeadStory({
  story,
  wide = false,
  inSection,
}: {
  story: StorySummary;
  wide?: boolean;
  inSection?: boolean;
}) {
  return (
    <article
      className={["lead-story", wide && "lead-story-wide", !story.hero && "lead-story-text"]
        .filter(Boolean)
        .join(" ")}
    >
      <StoryPicture story={story} priority />
      <div>
        <h2>
          <Link href={`/article/${story.slug}`}>{story.headline}</Link>
        </h2>
        <p className="story-summary">{story.standfirst}</p>
        <StoryMeta story={story} inSection={inSection} />
      </div>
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
