import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import type { CandidateRecord, SourceRecord } from "@/modules/collector/store";
import type { StoryCluster } from "@/modules/collector/clusters";
import {
  getProductionJobForLead,
  selectProductionJobAutomatically,
} from "@/modules/production/store";
import type { ProductionJob } from "@/modules/production/workflow";
import { getAutomationSettings } from "./store";
import { evaluateCandidateEligibility, type CandidateEligibilityDecision } from "./eligibility";
import type { AutomationSettingsRecord } from "./settings";

export type CandidateAutomationDecisionRecord = {
  id: string;
  decisionKey: string;
  candidateId: string;
  contentHash: string;
  settingsVersion: number;
  state: "ineligible" | "capacity_wait" | "duplicate" | "eligible" | "selected" | "failed";
  decision: CandidateEligibilityDecision;
  productionJobId?: string;
  errorCode?: string;
  evaluatedAt: string;
};

async function collections() {
  await connectMongoDB();
  const database = mongoose.connection.db;
  if (!database) throw new Error("MongoDB unavailable");
  return {
    candidates: database.collection<CandidateRecord>("storyCandidates"),
    sources: database.collection<SourceRecord>("sources"),
    clusters: database.collection<StoryCluster>("storyClusters"),
    articles: database.collection("articles"),
    jobs: database.collection<ProductionJob>("storyProductionJobs"),
    daily: database.collection<{ day: string; selected: number }>("automationSelectionDaily"),
    decisions: database.collection<CandidateAutomationDecisionRecord>(
      "candidateAutomationDecisions",
    ),
  };
}

function dayKey(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

async function ensureIndexes() {
  const c = await collections();
  await c.decisions.createIndex({ decisionKey: 1 }, { unique: true });
  await c.decisions.createIndex({ candidateId: 1, evaluatedAt: -1 });
  await c.jobs.createIndex({ selectedCandidateId: 1 });
}

function key(candidate: CandidateRecord, settings: AutomationSettingsRecord): string {
  return createHash("sha256")
    .update(`${candidate.id}|${candidate.contentHash}|${settings.version}`)
    .digest("hex");
}

async function saveDecision(record: CandidateAutomationDecisionRecord): Promise<void> {
  const c = await collections();
  await c.decisions.updateOne(
    { decisionKey: record.decisionKey },
    { $set: record },
    { upsert: true },
  );
}

export async function evaluateAndHandoffCandidates(input: { limit?: number } = {}): Promise<{
  evaluated: number;
  eligible: number;
  selected: number;
  blocked: number;
  failed: number;
}> {
  await ensureIndexes();
  const settings = await getAutomationSettings();
  const counts = { evaluated: 0, eligible: 0, selected: 0, blocked: 0, failed: 0 };
  if (
    !settings.automationEnabled ||
    settings.globalPaused ||
    !settings.automaticCandidateSelectionEnabled ||
    !settings.automaticProductionJobCreationEnabled
  )
    return counts;

  const c = await collections();
  const today = dayKey();
  const [dailyRecord, activeJobs, workingJobs] = await Promise.all([
    c.daily.findOne({ day: today }),
    c.jobs.countDocuments({ state: { $in: ["queued", "running", "needs_attention"] } }),
    c.jobs.countDocuments({ state: { $in: ["queued", "running"] } }),
  ]);
  const daily = dailyRecord?.selected ?? 0;
  const candidates = await c.candidates
    .find({ status: { $in: ["new", "triaged"] } })
    .sort({ detectedAt: -1 })
    .limit(Math.max(1, Math.min(input.limit ?? 100, 200)))
    .toArray();
  const sourceIds = [...new Set(candidates.map((candidate) => candidate.sourceId))];
  const sources = await c.sources.find({ id: { $in: sourceIds } }).toArray();
  const sourceMap = new Map(sources.map((source) => [source.id, source]));
  const priorities = candidates.map((candidate) => ({ candidate }));
  priorities.sort((left, right) => {
    const a = evaluateCandidateEligibility(
      {
        candidate: left.candidate,
        source: sourceMap.get(left.candidate.sourceId) ?? null,
        existingProductionJob: false,
        publishedRelatedStory: false,
        distinctSourceCount: 1,
        dailySelections: 0,
        activeProductionJobs: 0,
        workingProductionJobs: 0,
      },
      settings,
    ).priority.score;
    const b = evaluateCandidateEligibility(
      {
        candidate: right.candidate,
        source: sourceMap.get(right.candidate.sourceId) ?? null,
        existingProductionJob: false,
        publishedRelatedStory: false,
        distinctSourceCount: 1,
        dailySelections: 0,
        activeProductionJobs: 0,
        workingProductionJobs: 0,
      },
      settings,
    ).priority.score;
    return b - a;
  });

  let selectionCount = daily;
  let activeCount = activeJobs;
  let workingCount = workingJobs;
  for (const { candidate } of priorities) {
    const source = sourceMap.get(candidate.sourceId) ?? null;
    const cluster = candidate.clusterId
      ? await c.clusters.findOne({ id: candidate.clusterId })
      : null;
    const relatedCandidates = cluster
      ? await c.candidates.find({ id: { $in: cluster.candidateIds } }).toArray()
      : [candidate];
    const relatedSourceIds = [...new Set(relatedCandidates.map((item) => item.sourceId))];
    const activeSources = await c.sources
      .find({ id: { $in: relatedSourceIds }, status: "active" })
      .project<{ id: string }>({ id: 1, _id: 0 })
      .toArray();
    const activeSourceIds = new Set(activeSources.map((item) => item.id));
    const activeDistinctSources = activeSourceIds.size;
    const lead = { candidateId: candidate.id, clusterId: candidate.clusterId };
    const existing = await getProductionJobForLead(lead);
    const publishedRelatedStory = Boolean(
      await c.articles.findOne({
        status: { $in: ["published", "updated"] },
        "sources.url": candidate.canonicalUrl,
      }),
    );
    const decision = evaluateCandidateEligibility(
      {
        candidate,
        source,
        existingProductionJob: Boolean(existing),
        publishedRelatedStory,
        distinctSourceCount: activeDistinctSources,
        dailySelections: selectionCount,
        activeProductionJobs: activeCount,
        workingProductionJobs: workingCount,
      },
      settings,
    );
    const decisionKey = key(candidate, settings);
    const base: CandidateAutomationDecisionRecord = {
      id: decisionKey.slice(0, 32),
      decisionKey,
      candidateId: candidate.id,
      contentHash: candidate.contentHash,
      settingsVersion: settings.version,
      state: decision.eligible ? "eligible" : "ineligible",
      decision,
      evaluatedAt: decision.evaluatedAt,
    };
    counts.evaluated++;
    if (existing) {
      base.state = "duplicate";
      base.productionJobId = existing.id;
      base.decision = {
        ...decision,
        eligible: false,
        reasons: ["A production job already exists for this candidate or cluster."],
        blockers: ["A production job already exists for this candidate or cluster."],
      };
      await saveDecision(base);
      counts.blocked++;
      continue;
    }
    if (!decision.eligible) {
      const capacityBlockers = new Set([
        "The daily automatic selection limit has been reached.",
        "Active production capacity is full.",
        "Automatic production concurrency is full.",
      ]);
      if (decision.blockers.length && decision.blockers.every((item) => capacityBlockers.has(item)))
        base.state = "capacity_wait";
      await saveDecision(base);
      counts.blocked++;
      continue;
    }
    counts.eligible++;
    try {
      const currentSettings = await getAutomationSettings();
      if (currentSettings.version !== settings.version)
        throw new Error("AUTOMATION_SETTINGS_CHANGED");
      const selected = await selectProductionJobAutomatically(lead, settings.version);
      base.state = selected.created ? "selected" : "duplicate";
      base.productionJobId = selected.job.id;
      await saveDecision(base);
      if (selected.created) {
        counts.selected++;
        selectionCount++;
        activeCount++;
        workingCount++;
      } else {
        counts.blocked++;
      }
    } catch (error) {
      const code = error instanceof Error ? error.message : "HANDOFF_FAILED";
      base.state = "failed";
      base.errorCode = /^[A-Z0-9_]+$/.test(code) ? code : "HANDOFF_FAILED";
      base.decision = { ...decision, eligible: false, blockers: [base.errorCode] };
      await saveDecision(base);
      counts.failed++;
      if (base.errorCode === "AUTOMATION_SETTINGS_CHANGED") break;
    }
  }
  return counts;
}

export async function listCandidateAutomationDecisions(
  candidateIds: string[],
): Promise<Map<string, CandidateAutomationDecisionRecord>> {
  if (!candidateIds.length) return new Map();
  const c = await collections();
  const records = await c.decisions
    .find({ candidateId: { $in: candidateIds } })
    .sort({ evaluatedAt: -1 })
    .toArray();
  const latest = new Map<string, CandidateAutomationDecisionRecord>();
  for (const record of records)
    if (!latest.has(record.candidateId)) latest.set(record.candidateId, record);
  return latest;
}

export async function getAutomationSummary(): Promise<{
  evaluatedToday: number;
  selectedToday: number;
  activeProductionJobs: number;
  blockedCandidates: number;
  failedHandoffs: number;
  dailyRemaining: number;
}> {
  const [settings, c] = await Promise.all([getAutomationSettings(), collections()]);
  const start = new Date(`${dayKey()}T00:00:00+03:00`).toISOString();
  const [daily, activeProductionJobs, evaluatedToday, blockedCandidates, failedHandoffs] =
    await Promise.all([
      c.daily.findOne({ day: dayKey() }),
      c.jobs.countDocuments({ state: { $in: ["queued", "running", "needs_attention"] } }),
      c.decisions.countDocuments({ evaluatedAt: { $gte: start } }),
      c.decisions.countDocuments({
        evaluatedAt: { $gte: start },
        state: { $in: ["ineligible", "capacity_wait", "duplicate"] },
      }),
      c.decisions.countDocuments({ evaluatedAt: { $gte: start }, state: "failed" }),
    ]);
  const selectedToday = daily?.selected ?? 0;
  return {
    evaluatedToday,
    selectedToday,
    activeProductionJobs,
    blockedCandidates,
    failedHandoffs,
    dailyRemaining: Math.max(0, settings.maxAutomaticallySelectedPerDay - selectedToday),
  };
}
