import assert from "node:assert/strict";
import test from "node:test";
import { evaluateCandidateEligibility } from "./eligibility";
import { automationSettingsSchema, defaultAutomationSettings } from "./settings";
import type { CandidateRecord, SourceRecord } from "@/modules/collector/store";

const now = Date.parse("2026-12-20T12:00:00.000Z");
const candidate: CandidateRecord = {
  id: "11111111-1111-4111-8111-111111111111",
  sourceId: "22222222-2222-4222-8222-222222222222",
  externalId: "https://example.com/story",
  canonicalUrl: "https://example.com/story",
  title: "Kenyan fintech company announces new payment platform",
  summary: "A new platform announcement.",
  contentHash: "a".repeat(64),
  detectedAt: new Date(now - 60 * 60_000).toISOString(),
  publishedAt: new Date(now - 60 * 60_000).toISOString(),
  status: "new",
  sourceName: "Official company newsroom",
  sourceAuthority: "primary",
  region: "Kenya",
  topics: ["fintech"],
  verificationState: "unverified",
  mediaState: "unknown",
};
const source: SourceRecord = {
  id: candidate.sourceId,
  name: candidate.sourceName,
  url: "https://example.com/feed.xml",
  homepage: "https://example.com",
  type: "rss",
  region: "Kenya",
  topics: ["fintech"],
  authority: "primary",
  intervalMinutes: 60,
  accessNotes: "",
  status: "active",
  createdAt: new Date(now).toISOString(),
  updatedAt: new Date(now).toISOString(),
  failureCount: 0,
};

test("automation settings default to paused with selection and paid execution off", () => {
  assert.equal(defaultAutomationSettings.globalPaused, true);
  assert.equal(defaultAutomationSettings.automaticCandidateSelectionEnabled, false);
  assert.equal(defaultAutomationSettings.automaticProductionJobCreationEnabled, false);
  assert.equal(defaultAutomationSettings.paidAiExecutionEnabled, false);
  assert.equal(defaultAutomationSettings.automaticEvidencePreparationEnabled, false);
});

test("settings schema permits paid AI opt-in and rejects review bypass", () => {
  assert.equal(
    automationSettingsSchema.safeParse({
      ...defaultAutomationSettings,
      paidAiExecutionEnabled: true,
    }).success,
    true,
  );
  assert.equal(
    automationSettingsSchema.safeParse({
      ...defaultAutomationSettings,
      manualReviewRequired: false,
    }).success,
    false,
  );
});

test("candidate evaluation explains disabled policy and does not admit it", () => {
  const decision = evaluateCandidateEligibility(
    {
      candidate,
      source,
      existingProductionJob: false,
      publishedRelatedStory: false,
      distinctSourceCount: 1,
      dailySelections: 0,
      activeProductionJobs: 0,
      workingProductionJobs: 0,
      now,
    },
    defaultAutomationSettings,
  );
  assert.equal(decision.eligible, false);
  assert.ok(decision.blockers.includes("Automation is disabled."));
  assert.ok(decision.blockers.includes("Automatic candidate selection is off."));
  assert.equal(decision.priority.score, 100);
});

test("candidate evaluation applies age, region, credibility, duplicate and capacity gates", () => {
  const settings = {
    ...defaultAutomationSettings,
    automationEnabled: true,
    globalPaused: false,
    automaticCandidateSelectionEnabled: true,
    automaticProductionJobCreationEnabled: true,
  };
  const eligible = evaluateCandidateEligibility(
    {
      candidate,
      source,
      existingProductionJob: false,
      publishedRelatedStory: false,
      distinctSourceCount: 1,
      dailySelections: 0,
      activeProductionJobs: 0,
      workingProductionJobs: 0,
      now,
    },
    settings,
  );
  assert.equal(eligible.eligible, true);
  const blocked = evaluateCandidateEligibility(
    {
      candidate: { ...candidate, region: "Global" },
      source: { ...source, authority: "specialist_secondary" },
      existingProductionJob: true,
      publishedRelatedStory: true,
      distinctSourceCount: 0,
      dailySelections: settings.maxAutomaticallySelectedPerDay,
      activeProductionJobs: settings.maxActiveProductionJobs,
      workingProductionJobs: settings.maxActiveProductionJobs,
      now: now + 24 * 60 * 60_000,
    },
    { ...settings, eligibleRegions: ["Kenya"], maximumCandidateAgeHours: 1 },
  );
  assert.equal(blocked.eligible, false);
  assert.ok(blocked.blockers.length >= 7);
});

test("stories waiting for a person do not block the next automatic selection", () => {
  const settings = {
    ...defaultAutomationSettings,
    automationEnabled: true,
    globalPaused: false,
    automaticCandidateSelectionEnabled: true,
    automaticProductionJobCreationEnabled: true,
  };
  const facts = {
    candidate,
    source,
    existingProductionJob: false,
    publishedRelatedStory: false,
    distinctSourceCount: 1,
    dailySelections: 0,
    activeProductionJobs: 1,
    workingProductionJobs: 0,
    now,
  };
  assert.equal(evaluateCandidateEligibility(facts, settings).eligible, true);
  assert.equal(
    evaluateCandidateEligibility({ ...facts, workingProductionJobs: 1 }, settings).eligible,
    false,
  );
  assert.equal(
    evaluateCandidateEligibility({ ...facts, activeProductionJobs: 10 }, settings).eligible,
    false,
  );
});

test("the AI budget stays a one-off total until the owner picks a daily reset", () => {
  const { aiBudgetPeriod: _period, ...older } = defaultAutomationSettings;
  assert.equal(automationSettingsSchema.parse(older).aiBudgetPeriod, "total");
});
