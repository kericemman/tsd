import Image from "next/image";
import Link from "next/link";
import type {
  ArticleBlock,
  PublicSource,
  PublishedArticle,
  RichTextPart,
  StorySummary,
} from "@/modules/publication/repository";
import { PageFrame, StoryLabel, StoryRow } from "./publication-ui";
import { ShareStory } from "./share-story";
import { formatLongDate, wasUpdatedLater } from "@/modules/publication/presentation";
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
  const outline = article.blocks.flatMap((block) =>
    block.kind === "heading" && block.level === 2 ? [{ id: block.id, text: block.text }] : [],
  );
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
      <div className="site-shell article-layout">
        <article>
          <header className="article-head">
            <StoryLabel category={article.category} type={article.type} />
            <h1>{article.headline}</h1>
            <p className="standfirst">{article.standfirst}</p>
            <div className="article-meta">
              <span>By {article.authorName}</span>
              <time dateTime={article.publishedAt}>
                Published {formatLongDate(article.publishedAt)}
              </time>
              {wasUpdatedLater(article.publishedAt, article.updatedAt) && (
                <time dateTime={article.updatedAt}>
                  Updated {formatLongDate(article.updatedAt)}
                </time>
              )}
              <span>{article.readingMinutes} min read</span>
            </div>
            {shareable && <ShareStory url={canonical} headline={article.headline} />}
          </header>
          {article.hero && (
            <figure className="article-media hero-media">
              <Image
                src={article.hero.src}
                alt={article.hero.alt}
                width={article.hero.width}
                height={article.hero.height}
                priority
                unoptimized
                sizes="(max-width: 800px) 100vw, 760px"
              />
              {article.hero.caption && (
                <figcaption>
                  {article.hero.caption}
                  {article.hero.credit && ` · ${article.hero.credit}`}
                </figcaption>
              )}
            </figure>
          )}
          {!article.hero && <hr className="article-rule" />}
          <div className="article-body">
            {article.blocks.map((block) => (
              <ArticleContentBlock key={block.id} block={block} sources={article.sources} />
            ))}
          </div>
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
            <h2 id="sources-heading">Sources &amp; further reading</h2>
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
        </article>
        {(outline.length > 1 || article.sources.length > 0) && (
          <aside className="article-aside" aria-label="About this story">
            {outline.length > 1 && (
              <nav aria-labelledby="outline-heading">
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
            {article.sources.length > 0 && (
              <p>
                <a href="#sources-heading">
                  {article.sources.length} {article.sources.length === 1 ? "source" : "sources"}
                </a>{" "}
                listed with this story
              </p>
            )}
          </aside>
        )}
      </div>
      {related.length > 0 && (
        <section className="site-shell article-related" aria-labelledby="related-heading">
          <div className="section-heading">
            <h2 id="related-heading">Read next</h2>
            <Link href="/latest">See all stories</Link>
          </div>
          <div className="home-latest-grid">
            {related.map((story) => (
              <StoryRow key={story.id} story={story} compact />
            ))}
          </div>
        </section>
      )}
    </PageFrame>
  );
}
