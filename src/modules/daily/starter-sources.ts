import {
  addSource,
  listSources,
  setSourceStatus,
  type SourceInput,
} from "@/modules/collector/store";
import type { StaffActor } from "@/modules/newsroom/policy";

const feed = (
  name: string,
  url: string,
  homepage: string,
  region: string,
  topics: string[],
): SourceInput => ({
  name,
  url,
  homepage,
  type: "rss",
  region,
  topics,
  authority: "trusted_secondary",
  intervalMinutes: 60,
  accessNotes: "Public RSS feed. Opened and read on 2027-01-01.",
});

/** Public feeds that were reachable and up to date when this list was made. */
export const starterSources: SourceInput[] = [
  feed("Tech-ish", "https://tech-ish.com/feed/", "https://tech-ish.com", "Kenya", ["kenya"]),
  feed("TechTrendsKE", "https://techtrendske.co.ke/feed/", "https://techtrendske.co.ke", "Kenya", [
    "kenya",
  ]),
  feed("TechMoran", "https://techmoran.com/feed/", "https://techmoran.com", "Kenya", ["kenya"]),
  feed("TechArena", "https://www.techarena.co.ke/feed/", "https://www.techarena.co.ke", "Kenya", [
    "kenya",
  ]),
  feed("Techpoint Africa", "https://techpoint.africa/feed/", "https://techpoint.africa", "Africa", [
    "africa",
    "startups",
  ]),
  feed("Disrupt Africa", "https://disruptafrica.com/feed/", "https://disruptafrica.com", "Africa", [
    "africa",
    "startups",
  ]),
  feed("TechCrunch", "https://techcrunch.com/feed/", "https://techcrunch.com", "Global", [
    "startups",
    "ai",
  ]),
  feed("Engadget", "https://www.engadget.com/rss.xml", "https://www.engadget.com", "Global", [
    "products",
  ]),
  feed("GitHub Blog", "https://blog.github.com/feed/", "https://github.blog", "Global", [
    "developers",
  ]),
  feed(
    "Opportunities For Africans",
    "https://www.opportunitiesforafricans.com/feed/",
    "https://www.opportunitiesforafricans.com",
    "Africa",
    ["opportunities"],
  ),
  feed(
    "Opportunity Desk",
    "https://opportunitydesk.org/feed/",
    "https://opportunitydesk.org",
    "Africa",
    ["opportunities"],
  ),
];

/** Addresses that moved. The old one is paused so that it stops failing every hour. */
const movedFeeds = ["https://github.blog/feed/"];

/** Adds and switches on the feeds that are missing. Feeds the owner paused stay paused. */
export async function addStarterSources(actor: StaffActor): Promise<number> {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
  const known = new Map((await listSources()).map((source) => [source.url, source]));
  for (const url of movedFeeds) {
    const old = known.get(url);
    if (old?.status === "active") await setSourceStatus(old.id, "paused", actor);
  }
  let added = 0;
  for (const input of starterSources) {
    const source = known.get(input.url) ?? (await addSource(input, actor));
    if (source.status !== "proposed") continue;
    await setSourceStatus(source.id, "active", actor);
    added += 1;
  }
  return added;
}
