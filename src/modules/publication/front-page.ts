import { categories } from "./categories";
import type { StorySummary } from "./repository";

export type FrontSection = { slug: string; label: string; stories: StorySummary[] };
export type FrontPage = {
  lead?: StorySummary;
  beside: StorySummary[];
  latest: StorySummary[];
  feature?: FrontSection;
  sections: FrontSection[];
  more: StorySummary[];
};

/** Sections in the order the front page prefers them. */
const sectionOrder = [
  "kenya",
  "ai",
  "startups",
  "africa",
  "business",
  "cybersecurity",
  "products",
  "developers",
  "fintech",
  "telecoms",
  "policy",
  "explainers",
  "opportunities",
];

/**
 * Places each story once. A section gets its own block only when it has enough stories to fill one,
 * so the page looks complete with two stories and with forty.
 */
export function arrangeFrontPage(stories: StorySummary[]): FrontPage {
  const [lead, ...others] = stories;
  const beside = others.filter((story) => story.hero).slice(0, 2);
  const placed = new Set(beside.map((story) => story.id));
  const afterBeside = others.filter((story) => !placed.has(story.id));
  const latest = afterBeside.slice(0, 6);
  const rest = afterBeside.slice(6);

  const groups = sectionOrder.flatMap((slug) => {
    const inSection = rest.filter((story) => story.category === slug);
    const label = categories.find((category) => category.slug === slug)?.label ?? slug;
    return inSection.length >= 2 ? [{ slug, label, stories: inSection }] : [];
  });
  const featured = groups.find(
    (group) => group.stories.length >= 3 && group.stories.filter((story) => story.hero).length >= 2,
  );
  let feature: FrontSection | undefined;
  if (featured) {
    // The two large places need pictures; the rows beside them do not.
    const cards = featured.stories.filter((story) => story.hero).slice(0, 2);
    const rows = featured.stories.filter((story) => !cards.includes(story)).slice(0, 3);
    feature = { ...featured, stories: [...cards, ...rows] };
  }
  const sections = groups
    .filter((group) => group.slug !== featured?.slug)
    .slice(0, 3)
    .map((group) => ({ ...group, stories: group.stories.slice(0, 3) }));
  const shown = new Set([...(feature?.stories ?? []), ...sections.flatMap((item) => item.stories)]);
  return {
    lead,
    beside,
    latest,
    feature,
    sections,
    more: rest.filter((story) => !shown.has(story)).slice(0, 8),
  };
}
