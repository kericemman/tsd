import Link from "next/link";
import {
  HeadlineList,
  HowWeReport,
  LeadStory,
  PageFrame,
  SectionHeading,
  StoryCard,
  StoryRow,
} from "@/components/publication-ui";
import { brand } from "@/modules/domain/brand";
import { publicFeatures } from "@/modules/publication/features";
import { arrangeFrontPage } from "@/modules/publication/front-page";
import { publicationRepository } from "@/modules/publication/repository";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [stories, briefs] = await Promise.all([
    publicationRepository.listStories({ limit: 40 }),
    publicationRepository.listBriefs(1),
  ]);
  const { lead, beside, latest, feature, sections, more } = arrangeFrontPage(stories);
  const features = publicFeatures();
  return (
    <PageFrame>
      <h1 className="visually-hidden">{brand.name}</h1>
      <div className="site-shell home-front">
        {lead ? (
          <LeadStory story={lead} />
        ) : (
          <div className="home-first-story">
            <h2>Our first story is on its way.</h2>
            <p>
              Tech Stories Daily finds the developments that matter, checks the sources and explains
              what they mean for Kenya, Africa and you.
            </p>
          </div>
        )}
        {beside.length > 0 && (
          <div className="home-beside">
            {beside.map((story) => (
              <StoryCard key={story.id} story={story} />
            ))}
          </div>
        )}
        {latest.length > 0 ? (
          <section className="home-latest" aria-labelledby="latest-title">
            <SectionHeading id="latest-title" title="Latest" />
            <HeadlineList stories={latest} />
            <Link className="see-all" href="/latest">
              See all latest stories
            </Link>
          </section>
        ) : (
          <HowWeReport />
        )}
      </div>
      {feature && (
        <section className="site-shell home-block" aria-labelledby="feature-title">
          <SectionHeading id="feature-title" title={feature.label} href={`/${feature.slug}`} />
          <div className="home-feature">
            {feature.stories.slice(0, 2).map((story) => (
              <StoryCard key={story.id} story={story} inSection />
            ))}
            {feature.stories.length > 2 && (
              <div className="story-rows">
                {feature.stories.slice(2).map((story) => (
                  <StoryRow key={story.id} story={story} inSection />
                ))}
              </div>
            )}
          </div>
        </section>
      )}
      {(features.brief || features.forYou) && (
        <aside className="site-shell home-side">
          {features.brief && (
            <section>
              <h2>TSD Brief</h2>
              {briefs[0] ? (
                <Link href={`/brief/${briefs[0].slug}`}>{briefs[0].title}</Link>
              ) : (
                <p>
                  The daily briefing will appear here once the newsroom publishes its first edition.
                </p>
              )}
              <Link href="/brief">See all briefs</Link>
            </section>
          )}
          {features.forYou && (
            <section>
              <h2>What matters to you?</h2>
              <p>
                Follow the topics and roles that shape your work. Personalization will be available
                as accounts open.
              </p>
              <Link href="/for-you">About For You</Link>
            </section>
          )}
        </aside>
      )}
      {process.env.EMAIL_SIGNUP_OPEN === "true" && (
        <section
          className="site-shell email-signup"
          id="daily-email"
          aria-labelledby="email-signup-title"
        >
          <div>
            <h2 id="email-signup-title">The day’s tech news in one email</h2>
            <p>Simple English, every day. Free.</p>
          </div>
          <form method="post" action="/api/email/signup">
            <label htmlFor="email-signup">Email address</label>
            <div>
              <input id="email-signup" name="email" type="email" required autoComplete="email" />
              <button type="submit">Sign up</button>
            </div>
            <label>
              <input name="consent" type="checkbox" value="yes" required />
              <span>
                I agree to receive the free Tech Stories Daily email each day. I can unsubscribe at
                any time.
              </span>
            </label>
            <input
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              style={{ position: "absolute", left: "-9999px" }}
            />
            <p>Check your inbox to confirm your subscription.</p>
          </form>
        </section>
      )}
      {sections.length > 0 && (
        <div className="site-shell home-block home-columns">
          {sections.map((section) => (
            <section key={section.slug} aria-labelledby={`${section.slug}-title`}>
              <SectionHeading
                id={`${section.slug}-title`}
                title={section.label}
                href={`/${section.slug}`}
              />
              <div className="story-rows">
                {section.stories.map((story) => (
                  <StoryRow key={story.id} story={story} inSection />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {more.length > 0 && (
        <section className="site-shell home-block" aria-labelledby="more-title">
          <SectionHeading id="more-title" title="More stories" href="/latest" />
          <div className="story-rows story-rows-two">
            {more.map((story) => (
              <StoryRow key={story.id} story={story} />
            ))}
          </div>
        </section>
      )}
    </PageFrame>
  );
}
