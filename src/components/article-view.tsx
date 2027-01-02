import Image from "next/image";
import Link from "next/link";
import type {
  ArticleBlock,
  PublicSource,
  PublishedArticle,
  RichTextPart,
  StorySummary,
} from "@/modules/publication/repository";
import { EmailSignup } from "./email-signup";
import { PageFrame, SectionHeading, StoryCard } from "./publication-ui";
import { ShareStory } from "./share-story";
import {
  categoryLabel,
  formatLongDate,
  formatStoryMoment,
  storyTypeLabel,
  wasUpdatedLater,
} from "@/modules/publication/presentation";
import { categories } from "@/modules/publication/categories";
import { authenticityHeading, whyItMattersHeading } from "@/modules/publication/story-headings";
import { layoutStory } from "@/modules/publication/story-layout";
import { JsonLd } from "./json-ld";
import { brand, publicByline } from "@/modules/domain/brand";
import { publicSiteUrl } from "@/lib/public-urls";

function InlineParts({ parts, sources }: { parts: RichTextPart[]; sources: PublicSource[] }) {
  const byId = new Map(sources.map((source) => [source.id, source]));
  return (
    <>
      {parts.map((part, index) => {
        let content: React.ReactNode = part.text;
        if (part.marks?.includes("bold")) content = <strong>{content}</strong>;
        if (part.marks?.includes("italic")) content = <em>{content}</em>;
        if (part.marks?.includes("underline")) content = <u>{content}</u>;
        if (part.marks?.includes("strike")) content = <s>{content}</s>;
        if (part.href && /^https?:\/\//i.test(part.href))
          content = (
            <a href={part.href} target="_blank" rel="noopener noreferrer">
              {content}
            </a>
          );
        return (
          <span key={`${index}-${part.text.slice(0, 12)}`}>
            {content}
            {part.sourceIds?.map((id) => {
              const source = byId.get(id);
              return source ? (
                <sup key={id} className="citation">
                  <a
                    href={`#source-${source.number}`}
                    aria-label={`Source ${source.number}: ${source.title}`}
                  >
                    [{source.number}]
                  </a>
                </sup>
              ) : null;
            })}
          </span>
        );
      })}
    </>
  );
}

function ArticleContentBlock({ block, sources }: { block: ArticleBlock; sources: PublicSource[] }) {
  switch (block.kind) {
    case "youtube":
      return (
        <figure id={block.id} className="article-media">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(block.videoId)}`}
            title={block.title}
            loading="lazy"
            allow="encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            style={{ width: "100%", aspectRatio: "16 / 9", border: 0 }}
          />
          <figcaption>
            {block.title} · {block.attribution} ·{" "}
            <a
              href={`https://www.youtube.com/watch?v=${encodeURIComponent(block.videoId)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Watch on YouTube
            </a>
          </figcaption>
        </figure>
      );
    case "paragraph":
      return (
        <p id={block.id}>
          <InlineParts parts={block.parts} sources={sources} />
        </p>
      );
    case "heading":
      return block.level === 2 ? (
        <h2 id={block.id}>{block.text}</h2>
      ) : (
        <h3 id={block.id}>{block.text}</h3>
      );
    case "quote":
      return (
        <blockquote id={block.id}>
          <InlineParts
            parts={[{ text: block.text, sourceIds: block.sourceIds }]}
            sources={sources}
          />
          {block.attribution && <cite>{block.attribution}</cite>}
        </blockquote>
      );
    case "callout":
      return (
        <aside id={block.id} className="context-panel">
          <h2>{block.label}</h2>
          <p>
            <InlineParts parts={block.parts} sources={sources} />
          </p>
        </aside>
      );
    case "list":
      return block.ordered ? (
        <ol id={block.id}>
          {block.items.map((parts, index) => (
            <li key={index}>
              <InlineParts parts={parts} sources={sources} />
            </li>
          ))}
        </ol>
      ) : (
        <ul id={block.id}>
          {block.items.map((parts, index) => (
            <li key={index}>
              <InlineParts parts={parts} sources={sources} />
            </li>
          ))}
        </ul>
      );
    case "media":
      return (
        <figure id={block.id} className="article-media">
          <Image
            src={block.src}
            alt={block.alt}
            width={block.width}
            height={block.height}
            unoptimized
            sizes="(max-width: 800px) 100vw, 760px"
          />
          <figcaption>
            {block.caption} · {block.credit}
          </figcaption>
        </figure>
      );
  }
}

export function ArticleView({
  article,
  related = [],
  shareable = false,
}: {
  article: PublishedArticle;
  related?: StorySummary[];
  shareable?: boolean;
}) {
  const { matters, body, confidence } = layoutStory(article.blocks);
  const outline = body.flatMap((block) =>
    block.kind === "heading" && block.level === 2 ? [{ id: block.id, text: block.text }] : [],
  );
  const typeLabel = storyTypeLabel(article.type, article.category);
  const canonical = `${publicSiteUrl()}/article/${encodeURIComponent(article.slug)}`;
  const byline = publicByline(article.authorName);
  const schema = {
    "@context": "https://schema.org",
    "@type": article.type === "news" ? "NewsArticle" : "Article",
    headline: article.headline,
    description: article.standfirst,
    mainEntityOfPage: canonical,
    datePublished: article.publishedAt,
    dateModified: article.updatedAt ?? article.publishedAt,
    author: {
      "@type": byline === brand.byline ? "Organization" : "Person",
      name: byline,
    },
    publisher: {
      "@type": "NewsMediaOrganization",
      name: brand.name,
      url: publicSiteUrl(),
      logo: new URL(brand.assets.primaryPng, publicSiteUrl()).toString(),
    },
    ...(article.hero ? { image: [new URL(article.hero.src, canonical).toString()] } : {}),
    citation: article.sources.map((source) => source.url),
  };
  return (
    <PageFrame>
      <JsonLd data={schema} />
      <article className="site-shell article article-page">
        <div className={article.hero ? "article-top" : undefined}>
          <header className="article-head">
            <p className="story-meta">
              <Link href={`/${article.category}`}>{categoryLabel(article.category)}</Link>
              {typeLabel && <span>{typeLabel}</span>}
              <span>{article.readingMinutes} min read</span>
            </p>
            <h1>{article.headline}</h1>
            {matters.length === 0 && <p className="standfirst">{article.standfirst}</p>}
            <div className="article-byline">
              <p>
                <span>By {article.authorName}</span>
                <time dateTime={article.publishedAt}>{formatStoryMoment(article.publishedAt)}</time>
                {wasUpdatedLater(article.publishedAt, article.updatedAt) && (
                  <time dateTime={article.updatedAt}>
                    Updated {formatLongDate(article.updatedAt)}
                  </time>
                )}
              </p>
              {shareable && <ShareStory url={canonical} headline={article.headline} />}
            </div>
          </header>
          {article.hero && (
            <figure className="article-media article-hero">
              <Image
                src={article.hero.src}
                alt={article.hero.alt}
                width={article.hero.width}
                height={article.hero.height}
                priority
                unoptimized
                sizes="(max-width: 900px) 100vw, 620px"
              />
              {article.hero.caption && (
                <figcaption>
                  {article.hero.caption}
                  {article.hero.credit && ` · ${article.hero.credit}`}
                </figcaption>
              )}
            </figure>
          )}
        </div>
        <div className="article-columns">
          <div className="article-main">
            {matters.length > 0 && (
              <div className="story-boxes">
                <section aria-labelledby="happened-heading">
                  <h2 id="happened-heading">What happened</h2>
                  <p>{article.standfirst}</p>
                </section>
                <section className="story-box-matters" aria-labelledby="matters-heading">
                  <h2 id="matters-heading">{whyItMattersHeading}</h2>
                  {matters.map((block) => (
                    <ArticleContentBlock key={block.id} block={block} sources={article.sources} />
                  ))}
                </section>
              </div>
            )}
            {outline.length > 4 && (
              <nav className="article-outline" aria-labelledby="outline-heading">
                <h2 id="outline-heading">In this story</h2>
                <ol>
                  {outline.map((item) => (
                    <li key={item.id}>
                      <a href={`#${item.id}`}>{item.text}</a>
                    </li>
                  ))}
                </ol>
              </nav>
            )}
            <div className="article-body">
              {body.map((block) => (
                <ArticleContentBlock key={block.id} block={block} sources={article.sources} />
              ))}
            </div>
            {confidence.length > 0 && (
              <section className="story-confidence" aria-labelledby="confidence-heading">
                <h2 id="confidence-heading">{authenticityHeading}</h2>
                {confidence.map((block) => (
                  <ArticleContentBlock key={block.id} block={block} sources={article.sources} />
                ))}
              </section>
            )}
            {article.correction && (
              <aside className="correction-notice">
                <h2>Correction</h2>
                <time dateTime={article.correction.publishedAt}>
                  {formatLongDate(article.correction.publishedAt)}
                </time>
                <p>{article.correction.note}</p>
              </aside>
            )}
            <section className="sources" aria-labelledby="sources-heading">
              <h2 id="sources-heading">Sources</h2>
              {article.sources.length ? (
                <ol>
                  {article.sources.map((source) => (
                    <li key={source.id} id={`source-${source.number}`}>
                      <a href={source.url} target="_blank" rel="noopener noreferrer">
                        {source.publisher}: {source.title}
                      </a>
                      <span>{source.authority}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>No source records are attached to this article.</p>
              )}
            </section>
            {article.topics.length > 0 && (
              <nav className="article-topics" aria-label="Article topics">
                {article.topics.map((topic) => (
                  <Link href={`/topic/${topic.slug}`} key={topic.slug}>
                    {topic.label}
                  </Link>
                ))}
              </nav>
            )}
          </div>
          <aside className="article-side" aria-label="Topics and daily email">
            <nav aria-labelledby="side-topics">
              <h2 id="side-topics">Topics</h2>
              <ul>
                {categories
                  .filter((category) => category.slug !== "latest")
                  .map((category) => (
                    <li key={category.slug}>
                      <Link
                        href={`/${category.slug}`}
                        aria-current={category.slug === article.category ? "true" : undefined}
                      >
                        {category.label}
                      </Link>
                    </li>
                  ))}
              </ul>
            </nav>
            <EmailSignup compact />
          </aside>
        </div>
      </article>
      {related.length > 0 && (
        <section className="site-shell home-block" aria-labelledby="related-heading">
          <SectionHeading
            id="related-heading"
            title="Related stories"
            href={`/${article.category}`}
          />
          <div className="related-stories">
            {related.map((story) => (
              <StoryCard key={story.id} story={story} />
            ))}
          </div>
        </section>
      )}
    </PageFrame>
  );
}
