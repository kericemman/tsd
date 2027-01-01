import Link from "next/link";
import {
  HowWeReport,
  LeadStory,
  PageFrame,
  SectionDirectory,
  StoryRow,
} from "@/components/publication-ui";
import { formatEditionDate } from "@/modules/publication/presentation";
import { publicFeatures } from "@/modules/publication/features";
import { publicationRepository } from "@/modules/publication/repository";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [stories, briefs] = await Promise.all([
    publicationRepository.listStories({ limit: 10 }),
    publicationRepository.listBriefs(1),
  ]);
  const lead = stories[0];
  const features = publicFeatures();
  const beside = stories.slice(1, 4);
  const latest = stories.slice(4);
  return (
    <PageFrame>
      <section className="home-intro site-shell">
        <h1>
          Too much is happening in technology. <em>You don&apos;t need all of it.</em>
        </h1>
        <p>{formatEditionDate(new Date())}</p>
      </section>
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
        {beside.length ? (
          <div className="home-beside">
            {beside.map((story) => (
              <StoryRow key={story.id} story={story} compact />
            ))}
          </div>
        ) : (
          <HowWeReport />
        )}
      </div>
      {latest.length > 0 && (
        <section className="site-shell home-latest" aria-labelledby="latest-title">
          <div className="section-heading">
            <h2 id="latest-title">More stories</h2>
            <Link href="/latest">See all stories</Link>
          </div>
          <div className="home-latest-grid">
            {latest.map((story) => (
              <StoryRow key={story.id} story={story} />
            ))}
          </div>
        </section>
      )}
      {(features.brief || features.forYou) && (
        <aside className="site-shell home-side">
          {features.brief && (
            <section>
              <p className="eyebrow">TSD Brief</p>
              <h2>Make sense of the day.</h2>
              {briefs[0] ? (
                <Link href={`/brief/${briefs[0].slug}`}>{briefs[0].title}</Link>
              ) : (
                <p>
                  The daily briefing will appear here once the newsroom publishes its first edition.
                </p>
              )}
              <Link href="/brief">
                Explore the brief <span aria-hidden="true">→</span>
              </Link>
            </section>
          )}
          {features.forYou && (
            <section>
              <p className="eyebrow">Focus</p>
              <h2>What matters to you?</h2>
              <p>
                Follow the topics and roles that shape your work. Personalization will be available
                as accounts open.
              </p>
              <Link href="/for-you">
                About For You <span aria-hidden="true">→</span>
              </Link>
            </section>
          )}
        </aside>
      )}
      <section className="site-shell home-sections" aria-labelledby="sections-title">
        <div className="section-heading">
          <h2 id="sections-title">Browse by section</h2>
        </div>
        <SectionDirectory />
      </section>
      {beside.length > 0 && (
        <div className="site-shell home-report">
          <HowWeReport />
        </div>
      )}
      {process.env.EMAIL_SIGNUP_OPEN === "true" && (
        <section className="newsletter-tease">
          <div className="site-shell">
            <p className="eyebrow">Free email briefing</p>
            <h2>The important developments, with context.</h2>
            <form method="post" action="/api/email/signup">
              <label htmlFor="email-signup">Email address</label>
              <input id="email-signup" name="email" type="email" required autoComplete="email" />
              <label>
                <input name="consent" type="checkbox" value="yes" required /> I agree to receive the
                free Tech Stories Daily email briefing. I can unsubscribe at any time.
              </label>
              <input
                name="website"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                style={{ position: "absolute", left: "-9999px" }}
              />
              <button type="submit">Subscribe</button>
              <p>Check your inbox to confirm your subscription.</p>
            </form>
          </div>
        </section>
      )}
    </PageFrame>
  );
}
