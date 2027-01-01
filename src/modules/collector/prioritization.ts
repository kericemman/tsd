import type { CandidateRecord } from "./store";

export type CandidatePriority = {
  score: number;
  label: "high" | "medium" | "low";
  factors: {
    geography: number;
    authority: number;
    freshness: number;
    topicCoverage: number;
  };
  ageHours: number | null;
};

const weights = {
  geography: { kenya: 30, eastAfrica: 24, africa: 20, global: 8, unclear: 0 },
  authority: { primary: 30, trusted_secondary: 20, specialist_secondary: 16 },
  freshness: { day: 30, threeDays: 24, week: 18, month: 10, older: 0 },
  topicCoverage: 10,
} as const;

function geographyWeight(region: string): number {
  const value = region.trim().toLowerCase();
  if (value === "kenya" || value.includes("kenya")) return weights.geography.kenya;
  if (value.includes("east africa")) return weights.geography.eastAfrica;
  if (value === "africa" || value.includes("africa")) return weights.geography.africa;
  if (value === "global" || value.includes("global")) return weights.geography.global;
  return weights.geography.unclear;
}

function freshnessWeight(ageHours: number | null): number {
  if (ageHours === null) return weights.freshness.older;
  if (ageHours <= 24) return weights.freshness.day;
  if (ageHours <= 72) return weights.freshness.threeDays;
  if (ageHours <= 24 * 7) return weights.freshness.week;
  if (ageHours <= 24 * 30) return weights.freshness.month;
  return weights.freshness.older;
}

/**
 * A transparent discovery-queue ordering signal. It does not assess truth,
 * accuracy, or whether a lead is publishable.
 */
export function candidatePriority(
  candidate: Pick<
    CandidateRecord,
    "region" | "sourceAuthority" | "topics" | "publishedAt" | "detectedAt"
  >,
  now = Date.now(),
): CandidatePriority {
  const publishedAt = candidate.publishedAt ? Date.parse(candidate.publishedAt) : Number.NaN;
  const detectedAt = Date.parse(candidate.detectedAt);
  const eventTime = Number.isFinite(publishedAt) ? publishedAt : detectedAt;
  const ageHours =
    Number.isFinite(eventTime) && eventTime <= now ? (now - eventTime) / (60 * 60 * 1000) : null;
  const factors = {
    geography: geographyWeight(candidate.region),
    authority: weights.authority[candidate.sourceAuthority],
    freshness: freshnessWeight(ageHours),
    topicCoverage: candidate.topics.length ? weights.topicCoverage : 0,
  };
  const score = Object.values(factors).reduce((total, value) => total + value, 0);
  return {
    score,
    label: score >= 75 ? "high" : score >= 45 ? "medium" : "low",
    factors,
    ageHours,
  };
}

export type AutomaticSelectionPolicy = {
  enabled: boolean;
  minimumScore: number;
  maxAgeHours: number;
};

/** Automation is deliberately off unless a newsroom policy explicitly enables it. */
export function eligibleForAutomaticResearch(input: {
  candidate: Pick<
    CandidateRecord,
    "region" | "sourceAuthority" | "topics" | "publishedAt" | "detectedAt" | "status"
  >;
  sourceActive: boolean;
  policy: AutomaticSelectionPolicy;
  now?: number;
}): boolean {
  const { candidate, policy, sourceActive } = input;
  const priority = candidatePriority(candidate, input.now);
  return (
    policy.enabled &&
    sourceActive &&
    ["new", "triaged"].includes(candidate.status) &&
    candidate.sourceAuthority !== "specialist_secondary" &&
    priority.ageHours !== null &&
    priority.ageHours <= policy.maxAgeHours &&
    priority.score >= policy.minimumScore
  );
}

export function defaultAutomaticSelectionPolicy(): AutomaticSelectionPolicy {
  return { enabled: false, minimumScore: 75, maxAgeHours: 24 * 7 };
}
