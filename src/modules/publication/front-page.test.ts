import assert from "node:assert/strict";
import test from "node:test";
import { arrangeFrontPage } from "./front-page";
import { formatStoryAge } from "./presentation";
import type { StorySummary } from "./repository";

const story = (id: number, category: string, picture = true): StorySummary => ({
  id: String(id),
  slug: `story-${id}`,
  headline: `Story ${id}`,
  standfirst: "",
  category,
  type: "news",
  authorName: "TSD",
  publishedAt: "2027-01-02T07:00:00.000Z",
  hero: picture ? { src: "/x.webp", alt: "", width: 1200, height: 675 } : undefined,
});
const placed = (page: ReturnType<typeof arrangeFrontPage>) => [
  ...(page.lead ? [page.lead] : []),
  ...page.beside,
  ...page.latest,
  ...(page.feature?.stories ?? []),
  ...page.sections.flatMap((section) => section.stories),
  ...page.more,
];

test("the front page holds up with no stories and with two", () => {
  assert.equal(arrangeFrontPage([]).lead, undefined);
  const two = arrangeFrontPage([story(1, "ai"), story(2, "kenya", false)]);
  assert.equal(two.lead?.id, "1");
  assert.deepEqual(two.beside, []);
  assert.equal(two.latest[0]?.id, "2");
  assert.equal(two.feature, undefined);
});

test("every story is placed once and thin sections get no block of their own", () => {
  const stories = Array.from({ length: 24 }, (_, index) =>
    story(index, index === 20 ? "products" : ["kenya", "ai", "africa"][index % 3]!, index % 4 > 0),
  );
  const page = arrangeFrontPage(stories);
  const ids = placed(page).map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(page.feature && page.feature.stories.slice(0, 2).every((item) => item.hero));
  assert.ok(page.sections.every((section) => section.slug !== "products"));
  assert.ok(page.more.some((item) => item.category === "products"));
});

test("story age is counted in Nairobi days", () => {
  const now = new Date("2027-01-02T22:30:00.000Z"); // 01:30 on 3 January in Nairobi
  assert.equal(formatStoryAge("2027-01-02T22:29:40.000Z", now), "Just now");
  assert.equal(formatStoryAge("2027-01-02T21:50:00.000Z", now), "40 min ago");
  assert.equal(formatStoryAge("2027-01-02T12:00:00.000Z", now), "Yesterday");
  assert.equal(formatStoryAge("2026-12-31T12:00:00.000Z", now), "3 days ago");
  assert.match(formatStoryAge("2026-12-01T12:00:00.000Z", now), /2026/);
});
