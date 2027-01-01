import type { CandidateRecord, SourceRecord } from "@/modules/collector/store";
import { candidatePriority } from "@/modules/collector/prioritization";
import type { AutomationSettingsValues } from "./settings";

const authorityRank = { primary: 3, trusted_secondary: 2, specialist_secondary: 1 } as const;

export type EligibilityFacts = {
  candidate: CandidateRecord;
  source: SourceRecord | null;
  existingProductionJob: boolean;
  publishedRelatedStory: boolean;
  distinctSourceCount: number;
  dailySelections: number;
  activeProductionJobs: number;
  /** Jobs queued or running now. Stories waiting for a person are not included. */
  workingProductionJobs: number;
  now?: number;
};

export type CandidateEligibilityDecision = {
  eligible: boolean;
  reasons: string[];
  blockers: string[];
  priority: ReturnType<typeof candidatePriority>;
  evaluatedAt: string;
  settingsVersion?: number;
};

function regionAllowed(candidateRegion: string, eligible: string[]): boolean {
  const candidate = candidateRegion.trim().toLowerCase();
  return eligible.some((item) => {
    const value = item.toLowerCase();
    if (value === "global") return candidate === "global";
    if (value === "africa") return candidate.includes("africa") || candidate === "kenya";
    if (value === "east africa") return candidate.includes("east africa") || candidate === "kenya";
    return candidate === value;
  });
}

export function evaluateCandidateEligibility(
  facts: EligibilityFacts,
  settings: AutomationSettingsValues & { version?: number },
): CandidateEligibilityDecision {
  const { candidate, source } = facts;
  const now = facts.now ?? Date.now();
  const priority = candidatePriority(candidate, now);
  const reasons: string[] = [];
  const blockers: string[] = [];
  const block = (reason: string) => blockers.push(reason);

  if (!settings.automationEnabled) block("Automation is disabled.");
  if (settings.globalPaused) block("Automation is globally paused.");
  if (!settings.automaticCandidateSelectionEnabled) block("Automatic candidate selection is off.");
  if (!settings.automaticProductionJobCreationEnabled)
    block("Automatic production-job creation is off.");
  if (!settings.manualReviewRequired) block("Required human review policy is not enabled.");
  if (settings.automaticEvidencePreparationEnabled)
    block("Automatic evidence preparation is unavailable.");
  if (!source || source.status !== "active") block("The registered source is not active.");
  if (!["new", "triaged"].includes(candidate.status))
    block(`Candidate status ${candidate.status} is not eligible.`);
  if (!regionAllowed(candidate.region, settings.eligibleRegions))
    block(`Region ${candidate.region} is not enabled.`);
  if (
    settings.eligibleTopics.length &&
    !candidate.topics.some((topic) =>
      settings.eligibleTopics.some((allowed) => allowed.toLowerCase() === topic.toLowerCase()),
    )
  )
    block("No candidate topic matches the enabled topic list.");
  if (authorityRank[candidate.sourceAuthority] < authorityRank[settings.minimumSourceAuthority])
    block("Source authority is below the configured minimum.");
  if (priority.ageHours === null) block("Candidate date is missing or in the future.");
  else if (priority.ageHours > settings.maximumCandidateAgeHours)
    block("Candidate is older than the configured age limit.");
  if (priority.score < settings.minimumCandidatePriority)
    block(`Priority score ${priority.score} is below the configured threshold.`);
  if (facts.distinctSourceCount < settings.minimumDistinctSources)
    block("Not enough distinct registered source records are available.");
  if (settings.excludeExistingProduction && facts.existingProductionJob)
    block("A production job already exists for this candidate or cluster.");
  if (settings.excludePublishedRelatedStories && facts.publishedRelatedStory)
    block("Related published coverage already exists; editor update review is required.");
  if (facts.dailySelections >= settings.maxAutomaticallySelectedPerDay)
    block("The daily automatic selection limit has been reached.");
  if (facts.activeProductionJobs >= settings.maxActiveProductionJobs)
    block("Active production capacity is full.");
  if (facts.workingProductionJobs >= settings.maxProductionConcurrency)
    block("Automatic production concurrency is full.");

  if (!blockers.length) {
    reasons.push("Source is active and meets the configured authority minimum.");
    reasons.push(`Priority ${priority.score}/100 meets the configured threshold.`);
    reasons.push(`${candidate.region} and candidate topics match coverage settings.`);
    reasons.push("A new evidence-stage production record can be created; no AI stage will run.");
  }
  return {
    eligible: blockers.length === 0,
    reasons: blockers.length ? blockers : reasons,
    blockers,
    priority,
    evaluatedAt: new Date(now).toISOString(),
    ...(settings.version ? { settingsVersion: settings.version } : {}),
  };
}
