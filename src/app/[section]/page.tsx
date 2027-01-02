import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { getCategory } from "@/modules/publication/categories";
import { publicationRepository } from "@/modules/publication/repository";
import {
  EmptyCoverage,
  HeadlineList,
  LeadStory,
  PageFrame,
  PageHeading,
  SectionDirectory,
  SectionHeading,
  StoryList,
} from "@/components/publication-ui";
import { SubmissionForm } from "@/components/submission-form";

type Props = { params: Promise<{ section: string }> };

const info: Record<
  string,
  {
    title: string;
    description: string;
    kind:
      | "about"
      | "policy"
      | "corrections"
      | "authors"
      | "contact"
      | "premium"
      | "submit"
      | "auth"
      | "foryou";
  }
> = {
  about: {
    title: "About",
    description: "Technology, business and Africa — explained.",
    kind: "about",
  },
  "editorial-policy": {
    title: "Editorial policy",
    description: "How Tech Stories Daily will source, verify and correct its reporting.",
    kind: "policy",
  },
  corrections: {
    title: "Corrections",
    description: "A transparent record of material corrections to published coverage.",
    kind: "corrections",
  },
  authors: {
    title: "Authors",
    description: "The people accountable for Tech Stories Daily coverage.",
    kind: "authors",
  },
  contact: {
    title: "Contact",
    description: "Contact information for Tech Stories Daily.",
    kind: "contact",
  },
  privacy: {
    title: "Privacy",
    description: "Our privacy notice is being prepared.",
    kind: "policy",
  },
  terms: { title: "Terms", description: "Our terms of use are being prepared.", kind: "policy" },
  "sponsored-content-policy": {
    title: "Sponsored content policy",
    description: "Tech Stories Daily has no advertising at launch.",
    kind: "policy",
  },
  premium: {
    title: "TSD Premium",
    description: "Personalized technology intelligence delivered through WhatsApp.",
    kind: "premium",
  },
  submit: {
    title: "Submit a story",
    description: "Tell Tech Stories Daily about a development worth investigating.",
    kind: "submit",
  },
  "for-you": {
    title: "For You",
    description: "Relevant technology coverage shaped by your explicit interests.",
    kind: "foryou",
  },
  login: { title: "Sign in", description: "Account access is being prepared.", kind: "auth" },
  register: {
    title: "Create an account",
    description: "Account registration is being prepared.",
    kind: "auth",
  },
  account: {
    title: "Your account",
    description: "Account controls are being prepared.",
    kind: "auth",
  },
};

/** Finished pages only. Draft policies and unbuilt features stay out of search. */
const indexedPages = new Set(["about", "authors", "corrections"]);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  const category = getCategory(section);
  const page = info[section];
  if (!category && !page) return { title: "Not found", robots: { index: false } };
  const indexable =
    process.env.PUBLICATION_LIVE === "true" && Boolean(category || indexedPages.has(section));
  return {
    title: `${category?.label ?? page.title}`,
    description: category?.description ?? page.description,
    alternates: { canonical: `/${section}` },
    robots: { index: indexable, follow: true },
  };
}

export default async function SectionPage({
  params,
  searchParams,
}: Props & { searchParams: Promise<{ sent?: string }> }) {
  const { section } = await params;
  const category = getCategory(section);
  if (category) {
    const isLatest = section === "latest";
    const [stories, everywhere] = await Promise.all([
      publicationRepository.listStories({ category: section, limit: 30 }),
      isLatest ? [] : publicationRepository.listStories({ limit: 12 }),
    ]);
    const elsewhere = everywhere.filter((story) => story.category !== section).slice(0, 6);
    const [lead, ...rest] = stories;
    return (
      <PageFrame>
        <PageHeading title={category.label} description={category.description} />
        <div className="site-shell coverage-layout">
          <div>
            {lead ? (
              <>
                <LeadStory story={lead} wide inSection={!isLatest} />
                {rest.length > 0 && <StoryList stories={rest} inSection={!isLatest} />}
              </>
            ) : (
              <EmptyCoverage
                title={
                  isLatest ? "Our first story is on its way" : `No ${category.label} stories yet`
                }
              />
            )}
          </div>
          <aside>
            {elsewhere.length > 0 ? (
              <section aria-labelledby="elsewhere-title">
                <SectionHeading id="elsewhere-title" title="Latest" />
                <HeadlineList stories={elsewhere} />
                <Link className="see-all" href="/latest">
                  See all latest stories
                </Link>
              </section>
            ) : (
              <section aria-labelledby="directory-title">
                <SectionHeading id="directory-title" title="Sections" />
                <SectionDirectory current={section} />
              </section>
            )}
          </aside>
        </div>
      </PageFrame>
    );
  }
  const page = info[section];
  if (!page) notFound();
  const corrections =
    page.kind === "corrections" ? await publicationRepository.listCorrections() : [];
  const authors = page.kind === "authors" ? await publicationRepository.listAuthors() : [];
  return (
    <PageFrame>
      <PageHeading title={page.title} description={page.description} />
      <div className="site-shell standard-content prose-page">
        {page.kind === "about" && (
          <>
            <p>
              Tech Stories Daily is an independent technology publication serving readers in Kenya
              and across Africa, while following global developments that matter here.
            </p>
            <p>
              Emmanuel Kerich is Editor-in-Chief and the responsible owner. Tech Stories Daily Team
              is the default public byline. AI may assist research and production; a human editor
              remains responsible for publication.
            </p>
            <p>
              Our goal is to reduce information overload through relevance, context, explanation and
              traceable sources.
            </p>
            <Link href="/editorial-policy">Editorial policy</Link>
          </>
        )}
        {page.kind === "policy" && (
          <>
            <p>
              {section === "sponsored-content-policy"
                ? "Tech Stories Daily will launch without display advertising. Any future sponsored material will require clear identification and editorial separation."
                : "The final public text for this page requires editorial and, where appropriate, legal approval before launch."}
            </p>
            <p>This page is currently a publication draft and is excluded from search indexing.</p>
          </>
        )}
        {page.kind === "corrections" &&
          (corrections.length ? (
            <div className="story-list">
              {corrections.map((item) => (
                <article className="story-row" key={item.id}>
                  <div>
                    <h2>
                      <Link href={`/article/${item.slug}`}>{item.headline}</Link>
                    </h2>
                    <p>{item.note}</p>
                    <small>
                      Corrected{" "}
                      <time dateTime={item.correctedAt}>
                        {new Intl.DateTimeFormat("en-KE", {
                          dateStyle: "long",
                          timeZone: "Africa/Nairobi",
                        }).format(new Date(item.correctedAt))}
                      </time>
                    </small>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <EmptyCoverage
              title="No corrections to display"
              detail="Published correction notices will appear here with dates and links to the affected stories."
            />
          ))}
        {page.kind === "authors" && (
          <div className="author-list">
            {authors.map((author) => (
              <article key={author.id}>
                <h2>
                  <Link href={`/author/${author.slug}`}>{author.name}</Link>
                </h2>
                <p>{author.biography}</p>
              </article>
            ))}
          </div>
        )}
        {page.kind === "contact" && (
          <>
            <p>Direct newsroom contact details will be published here once they are confirmed.</p>
          </>
        )}
        {page.kind === "premium" && (
          <>
            <p>
              TSD Premium is planned as personalized technology intelligence through WhatsApp. It
              will use your chosen topics, role, region and delivery frequency to select useful
              updates.
            </p>
            <p>Pricing and registration are not open yet. The public website remains free.</p>
          </>
        )}
        {page.kind === "submit" &&
          (process.env.SUBMISSIONS_OPEN === "true" ? (
            <SubmissionForm sent={(await searchParams).sent === "1"} />
          ) : (
            <>
              <p>
                Story submissions will open with a secure form and independent editorial review.
                Submission will not guarantee publication.
              </p>
              <p>Contact details will be published here when the newsroom submission form opens.</p>
            </>
          ))}
        {page.kind === "auth" && (
          <p>This account feature is being built. No registration or sign-in is available yet.</p>
        )}
        {page.kind === "foryou" && (
          <>
            <p>
              For You will use interests you choose, such as topics, companies, regions and a
              professional role. It will explain why a story appears and let you change those
              choices.
            </p>
            <p>
              Personalized feeds are not available yet. Browse{" "}
              <Link href="/latest">latest coverage</Link> in the meantime.
            </p>
          </>
        )}
      </div>
    </PageFrame>
  );
}
