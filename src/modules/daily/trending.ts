import type { CandidateRecord } from "@/modules/collector/store";
import { normalizedTitle } from "@/modules/collector/clustering";

export type TrendInput = Pick<
  CandidateRecord,
  | "id"
  | "title"
  | "summary"
  | "canonicalUrl"
  | "sourceId"
  | "sourceName"
  | "sourceAuthority"
  | "detectedAt"
  | "publishedAt"
>;
export type TrendingStory<T extends TrendInput = TrendInput> = {
  lead: T;
  candidates: T[];
  score: number;
  reason: string;
};

const filler = new Set(
  "after all are as be been but can could do does first get gets has have how into is it its just launch launches may more new news now of off one out over says set than that their they this up us use was what when which who why will you your".split(
    " ",
  ),
);

function stem(word: string): string {
  if (/^\d/.test(word) || word.length < 5) return word;
  return word.replace(/(ing|ed|es|s)$/, "");
}

export function titleWords(title: string): Set<string> {
  return new Set(
    normalizedTitle(title)
      .split(" ")
      .filter((word) => word.length > 1 && !filler.has(word))
      .map(stem),
  );
}

/** Two headlines describe the same event when they share several telling words. */
export function sameStory(left: string, right: string): boolean {
  const a = titleWords(left);
  const b = titleWords(right);
  if (!a.size || !b.size) return false;
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared >= 3 && shared / Math.min(a.size, b.size) >= 0.5;
}

const when = (item: TrendInput) => Date.parse(item.publishedAt ?? item.detectedAt);

// Case matters, so that everyday words are not mistaken for names.
const places = [
  {
    name: "Kenya",
    points: 25,
    words:
      /\b(Kenyans?|Kenya|KENYA|Nairobi|Mombasa|Kisumu|Nakuru|Eldoret|Turkana|Konza|Safaricom|M-?P[Ee][Ss][Aa]|KRA|KPLC|KCB|KSh|Ksh|KES)(?=\b|\d)/,
  },
  {
    name: "East Africa",
    points: 20,
    words:
      /\b(East Africa|Uganda|Kampala|Tanzania|Dar es Salaam|Rwanda|Kigali|Ethiopia|Addis Ababa|Burundi|Somalia|South Sudan|Djibouti|Eritrea)n?s?\b/,
  },
  {
    name: "Africa",
    points: 15,
    words:
      /\b(Africans?(?![ -]American)|Africa|Nigerians?|Nigeria|Lagos|Abuja|Ghana|Ghanaian|Accra|Egypt|Egyptian|Cairo|Morocco|Moroccan|Tunisian?|Algerian?|Libyan?|Senegal|Senegalese|Dakar|Ivory Coast|Côte d.Ivoire|Cameroon|Cameroonian|Congo|Congolese|DRC|Zambian?|Zimbabwe|Zimbabwean|Malawi|Malawian|Mozambique|Angolan?|Namibian?|Botswana|Madagascar|Mauritius|Sierra Leone|Liberian?|Gambian?|Benin|Togo|Burkina Faso|Gabon|Sudan|Sudanese|Johannesburg|Cape Town|MTN|Jumia|Flutterwave)\b/,
  },
];

/** Feeds often end a summary with the site's own name, which says nothing about the story. */
export const ownSummary = (summary: string) =>
  summary.replace(/(The post .{0,300})?appeared first on.*$/is, "");

/**
 * Where a story happens, judged by its own words and never by where the publisher is based.
 * A place in the headline counts fully, one that is only in the summary counts half.
 */
export function storyPlace(
  item: Pick<TrendInput, "title" | "summary">,
): { name: string; points: number; inHeadline: boolean } | undefined {
  const headline = places.find((place) => place.words.test(item.title));
  if (headline) return { name: headline.name, points: headline.points, inHeadline: true };
  const summary = ownSummary(item.summary);
  const mentioned = places.find((place) => place.words.test(summary));
  return mentioned && { name: mentioned.name, points: mentioned.points / 2, inHeadline: false };
}

/**
 * Trending means several publications covering the same event recently. Kenyan and African
 * stories get a head start because that is who the site is for.
 */
export function rankTrending<T extends TrendInput>(
  candidates: T[],
  options: { now: Date; limit: number; covered?: string[]; maxAgeHours?: number },
): TrendingStory<T>[] {
  const maxAge = (options.maxAgeHours ?? 48) * 60 * 60_000;
  const fresh = candidates
    .filter((item) => {
      const age = options.now.getTime() - when(item);
      return age <= maxAge && age >= -60 * 60_000;
    })
    .filter((item) => !(options.covered ?? []).some((title) => sameStory(title, item.title)))
    .sort((a, b) => when(b) - when(a));
  const groups: T[][] = [];
  for (const item of fresh) {
    const group = groups.find((members) =>
      members.some(
        (member) =>
          member.canonicalUrl === item.canonicalUrl || sameStory(member.title, item.title),
      ),
    );
    if (group) group.push(item);
    else groups.push([item]);
  }
  const ranked = groups
    .map((members) => {
      const publishers = [...new Set(members.map((item) => item.sourceName))];
      const place = members
        .map(storyPlace)
        .reduce(
          (best, found) => ((found?.points ?? 0) > (best?.points ?? 0) ? found : best),
          undefined,
        );
      const hours = Math.max(0, (options.now.getTime() - when(members[0])) / 3_600_000);
      const authority = members.some((item) => item.sourceAuthority === "primary") ? 8 : 0;
      // One report for each publisher, newest first.
      const reports = publishers.map(
        (name) => members.find((item) => item.sourceName === name) as T,
      );
      const score =
        Math.min(publishers.length - 1, 4) * 30 +
        (place?.points ?? 0) +
        authority +
        Math.max(0, 20 - (hours * 20) / (options.maxAgeHours ?? 48));
      const reason =
        publishers.length > 1
          ? `Covered by ${publishers.length} sources: ${publishers.join(", ")}`
          : place?.inHeadline
            ? `New ${place.name} story from ${publishers[0]}`
            : place
              ? `New story from ${publishers[0]} that mentions ${place.name}`
              : `New story from ${publishers[0]}`;
      return { lead: reports[0], candidates: reports, score, reason };
    })
    .sort((a, b) => b.score - a.score);
  // One busy publisher must not fill the whole email.
  const picked: TrendingStory<T>[] = [];
  const perPublisher = new Map<string, number>();
  const most = Math.max(1, Math.ceil(options.limit / 2));
  for (const story of ranked) {
    if (picked.length >= options.limit) break;
    const name = story.lead.sourceName;
    if (story.candidates.length === 1 && (perPublisher.get(name) ?? 0) >= most) continue;
    perPublisher.set(name, (perPublisher.get(name) ?? 0) + 1);
    picked.push(story);
  }
  return picked;
}
