import type { CandidateRecord } from "@/modules/collector/store";
import { categories } from "@/modules/publication/categories";
import { ownSummary, rankTrending, storyPlace, type TrendingStory } from "./trending";

/** Site sections that stories can be found for, one at a time. */
export const storyTopics = categories
  .map((category) => category.slug)
  .filter((slug) => slug !== "latest");
export type StoryTopic = (typeof storyTopics)[number];

/** Telling words for each section. Places are handled by storyPlace. */
const words: Partial<Record<StoryTopic, RegExp>> = {
  ai: /\b(A\.?I\.?|artificial intelligence|machine learning|chatbots?|ChatGPT|OpenAI|Anthropic|Claude|Gemini|Copilot|LLMs?|language models?|deepfakes?)\b/,
  business:
    /\b(revenue|profits?|earnings|acqui(?:res?|red|sition)|merger|layoffs?|lays? off|IPO|shares|investors?|market share|enterprise|CEO|sales|deal)\b/i,
  startups:
    /\b(startups?|start-ups?|founders?|seed|pre-seed|series [a-e]|raises?|raised|funding|venture|accelerator|incubator)\b/i,
  products:
    /\b(phones?|smartphones?|laptops?|tablets?|earbuds|headphones|smartwatch|TVs?|cameras?|consoles?|iPhone|iPad|Galaxy|Pixel|Infinix|Tecno|Xiaomi|app|gadgets?|review)\b/i,
  developers:
    /\b(developers?|programmers?|programming|coding|open[- ]source|GitHub|APIs?|SDK|software engineers?|JavaScript|Python|Rust|Linux|cloud platform)\b/i,
  cybersecurity:
    /\b(cyber\w*|hack(?:s|ed|ers?|ing)?|breach(?:es|ed)?|malware|ransomware|phishing|vulnerabilit(?:y|ies)|scams?|fraud(?:sters?)?|spyware|data leak|passwords?|security flaw|zero-day)\b/i,
  fintech:
    /\b(fintechs?|mobile money|M-?Pesa|payments?|digital bank(?:ing|s)?|digital lend(?:ing|ers?)|loan apps?|wallets?|crypto\w*|bitcoin|stablecoins?|remittances?|cards?)\b/i,
  telecoms:
    /\b(telecom\w*|telcos?|Safaricom|Airtel|MTN|Telkom|Vodacom|Orange|Starlink|5G|4G|broadband|fibre|fiber|spectrum|SIM cards?|data bundles?|mobile networks?|satellite internet|internet shutdown|subsea cable)\b/i,
  policy:
    /\b(regulat\w+|laws?|bills?|court|judge|sues?|sued|lawsuit|bans?|banned|fined?|parliament|senate|ministry|minister|antitrust|privacy|data protection|policy|policies|tax(?:es)?|Communications Authority|licen[cs]es?)\b/i,
  explainers: /\b(how (?:to|does|do|it)|what (?:is|are|to know)|why|explained|explainer|guide)\b/i,
};

/** Opportunity sites also list scholarships and jobs that have nothing to do with technology. */
const technology =
  /\b(tech\w*|digital|A\.?I\.?|artificial intelligence|startups?|software|coding|code|data|innovat\w+|developers?|cyber\w*|fintech|STEM|engineer\w*|robotics|computer|computing|internet|hackathon)\b/i;
/** Lists of many openings have no single deadline or applicant to write about. */
const roundup = /^\d+\s|\bopportunities\b.*\bopen\b/i;

const fromOpportunitySite = (item: CandidateRecord) => item.topics.includes("opportunities");

/** News for the everyday run. Openings from opportunity sites have their own slot. */
export const newsOnly = (items: CandidateRecord[]) =>
  items.filter((item) => !fromOpportunitySite(item));

export function matchesTopic(item: CandidateRecord, topic: StoryTopic): boolean {
  const text = `${item.title} ${ownSummary(item.summary)}`;
  if (topic === "opportunities")
    return fromOpportunitySite(item) && technology.test(text) && !roundup.test(item.title);
  if (fromOpportunitySite(item)) return false;
  const place = storyPlace(item);
  if (topic === "kenya") return place?.name === "Kenya" && place.inHeadline;
  if (topic === "africa") return Boolean(place?.inHeadline && place.name !== "Kenya");
  if (topic === "developers" && item.topics.includes("developers")) return true;
  // The headline says what a story is about. A word in passing in the summary does not.
  return words[topic]?.test(item.title) ?? false;
}

/** In hours. */
const freshness = (topic: StoryTopic) =>
  // Applications stay open for weeks, so an older post is still useful.
  topic === "opportunities" ? 14 * 24 : 72;

/** The best stories for one section, the strongest first. */
export function rankTopic(
  items: CandidateRecord[],
  topic: StoryTopic,
  options: { now: Date; limit: number; covered: string[] },
): TrendingStory<CandidateRecord>[] {
  return rankTrending(
    items.filter((item) => matchesTopic(item, topic)),
    // One site may hold every story of a narrow topic, so ask for more and cut afterwards.
    { ...options, limit: options.limit * 2, maxAgeHours: freshness(topic) },
  ).slice(0, options.limit);
}
