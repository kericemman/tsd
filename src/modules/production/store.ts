import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import type { CandidateRecord, SourceRecord } from "@/modules/collector/store";
import type { StoryCluster } from "@/modules/collector/clusters";
import type { StaffActor } from "@/modules/newsroom/policy";
import type { CitationAudit } from "@/modules/newsroom/citation-audit";
import { checkStoryQuality } from "@/modules/newsroom/quality";
import { mediaReadiness, type MediaPack } from "./media";
import { visualPackSchema, type VisualPack } from "./visual";
import { draftPackHash, draftPackSchema, type DraftPack } from "./draft-contract";
import type { StoryRecord } from "@/modules/newsroom/story";
import { getAutomationSettings } from "@/modules/automation/store";
import type { AutomationSettingsRecord } from "@/modules/automation/settings";
import {
  createStageExecution,
  presentStageExecution,
  productionStageExecutionSchema,
  stageExecutionId,
  type ProductionStageExecution,
} from "./execution";
import { maxStageAttempts, retryDelayMs } from "./execution";
import { evidenceHash, evidencePackSchema, type EvidencePack } from "./evidence";
import { researchEvidenceIssues } from "./research-contract";
import type { ResearchRecoveryAuthorization, ResearchRecoveryEvent } from "./recovery-contract";
import { assertResearchHistoryEligible } from "./recovery-eligibility";
import {
  advanceProductionJob,
  stageInputHash,
  newProductionJob,
  productionEventSchema,
  productionJobSchema,
  type ProductionCommand,
  type ProductionEvent,
  type ProductionJob,
  type ProductionStage,
  type SourceSnapshot,
} from "./workflow";

async function collections() {
  await connectMongoDB();
  const database = mongoose.connection.db;
  if (!database) throw new Error("MongoDB unavailable");
  return {
    jobs: database.collection<ProductionJob>("storyProductionJobs"),
    events: database.collection<ProductionEvent>("storyProductionEvents"),
    executions: database.collection<ProductionStageExecution>("storyProductionExecutions"),
    controls: database.collection<ProductionControlRecord>("storyProductionControls"),
    candidates: database.collection<CandidateRecord>("storyCandidates"),
    clusters: database.collection<StoryCluster>("storyClusters"),
    sources: database.collection<SourceRecord>("sources"),
    stories: database.collection<StoryRecord>("articles"),
    citationAudits: database.collection<CitationAudit>("storyCitationAudits"),
    mediaPacks: database.collection<MediaPack>("storyMediaPacks"),
    visualPacks: database.collection<VisualPack>("storyVisualPacks"),
    draftPacks: database.collection<DraftPack>("storyDraftPacks"),
    automationSettings: database.collection<AutomationSettingsRecord>("newsroomAutomationSettings"),
    pauseOverrides: database.collection<ProductionPauseOverrideRecord>(
      "storyProductionPauseOverrides",
    ),
    pauseOverrideEvents: database.collection<ProductionPauseOverrideEvent>(
      "storyProductionPauseOverrideEvents",
    ),
    evidencePacks: database.collection<EvidencePack>("storyEvidencePacks"),
    researchRecoveries: database.collection<ResearchRecoveryAuthorization>(
      "storyProductionResearchRecoveries",
    ),
    researchRecoveryEvents: database.collection<ResearchRecoveryEvent>(
      "storyProductionResearchRecoveryEvents",
    ),
    researchPacks: database.collection<{ jobId: string; evidenceHash: string }>(
      "storyResearchPacks",
    ),
    selectionDaily: database.collection<{ day: string; selected: number }>(
      "automationSelectionDaily",
    ),
    capacityLocks: database.collection<{ id: string; sequence: number }>("productionCapacityLocks"),
  };
}

let indexes: Promise<void> | undefined;
export function ensureProductionIndexes(): Promise<void> {
  if (!indexes)
    indexes = (async () => {
      const c = await collections();
      let existingRecoveryIndexes: {
        name?: string;
        key?: Record<string, unknown>;
        unique?: boolean;
        partialFilterExpression?: unknown;
      }[] = [];
      try {
        existingRecoveryIndexes = await c.researchRecoveries.listIndexes().toArray();
      } catch (error) {
        if ((error as { code?: number }).code !== 26) throw error;
      }
      const legacyRecoveryIndex = existingRecoveryIndexes.find(
        (index) =>
          index.name === "productionId_1" &&
          index.unique === true &&
          !index.partialFilterExpression,
      );
      if (legacyRecoveryIndex?.name) {
        if ((await c.researchRecoveries.countDocuments({})) > 0)
          throw new Error("RECOVERY_INDEX_MIGRATION_REQUIRES_REVIEW");
        try {
          await c.researchRecoveries.dropIndex(legacyRecoveryIndex.name);
        } catch (error) {
          if ((error as { code?: number }).code !== 27) throw error;
        }
      }
      await Promise.all([
        c.jobs.createIndex({ id: 1 }, { unique: true }),
        c.jobs.createIndex({ subjectKey: 1 }, { unique: true }),
        c.jobs.createIndex({ state: 1, updatedAt: -1 }),
        c.jobs.createIndex({ "storyBinding.storyId": 1 }, { unique: true, sparse: true }),
        c.events.createIndex({ jobId: 1, version: 1 }, { unique: true }),
        c.executions.createIndex({ executionId: 1 }, { unique: true }),
        c.executions.createIndex({ productionId: 1, createdAt: -1 }),
        c.executions.createIndex({ status: 1, updatedAt: 1 }),
        c.controls.createIndex({ productionId: 1 }, { unique: true }),
        c.pauseOverrides.createIndex({ id: 1 }, { unique: true }),
        c.pauseOverrideEvents.createIndex({ id: 1 }, { unique: true }),
        c.pauseOverrideEvents.createIndex({ at: -1 }),
        c.researchRecoveries.createIndex(
          { productionId: 1 },
          {
            unique: true,
            partialFilterExpression: { status: { $in: ["authorized", "queued", "consumed"] } },
          },
        ),
        c.researchRecoveryEvents.createIndex({ id: 1 }, { unique: true }),
        c.researchRecoveryEvents.createIndex({ productionId: 1, at: -1 }),
        c.selectionDaily.createIndex({ day: 1 }, { unique: true }),
        c.capacityLocks.createIndex({ id: 1 }, { unique: true }),
      ]);
      await c.capacityLocks.updateOne(
        { id: "global" },
        { $setOnInsert: { id: "global", sequence: 0 } },
        { upsert: true },
      );
    })().catch((error: unknown) => {
      indexes = undefined;
      throw error;
    });
  return indexes;
}

export type ProductionControlRecord = {
  productionId: string;
  paused: boolean;
  pausedStages?: ProductionStage[];
  reason?: string;
  updatedAt: string;
  updatedBy: string;
  version: number;
};

export type ProductionPauseOverride = {
  id: string;
  productionId: string;
  grantedBy: string;
  reason: string;
  grantedAt: string;
  expiresAt: string;
  stages: ProductionStage[];
};

type ProductionPauseOverrideRecord = {
  id: "global";
  version: number;
  active?: ProductionPauseOverride;
};

type ProductionPauseOverrideEvent = {
  id: string;
  overrideId: string;
  productionId: string;
  action: "granted" | "revoked" | "expired";
  actorId: string;
  reason: string;
  at: string;
};

const pauseOverrideStages: ProductionStage[] = ["evidence", "research"];
const pauseOverrideDurationMs = 30 * 60 * 1000;

export async function getProductionPauseOverride(): Promise<ProductionPauseOverride | null> {
  const c = await collections();
  const record = await c.pauseOverrides.findOne({ id: "global" });
  const active = record?.active;
  if (!active) return null;
  if (Date.parse(active.expiresAt) <= Date.now()) {
    const at = new Date().toISOString();
    const expired = await c.pauseOverrides.updateOne(
      { id: "global", "active.id": active.id, "active.expiresAt": { $lte: at } },
      { $unset: { active: "" }, $inc: { version: 1 } },
    );
    if (expired.modifiedCount) {
      await c.pauseOverrideEvents.insertOne({
        id: randomUUID(),
        overrideId: active.id,
        productionId: active.productionId,
        action: "expired",
        actorId: "system:expiry",
        reason: "Automatic expiry at the 30-minute safety limit.",
        at,
      });
    }
    return null;
  }
  return active;
}

export async function ensureProductionAutomationAllowed(
  productionId: string,
  stage: ProductionStage,
): Promise<void> {
  const settings = await getAutomationSettings();
  if (!settings.globalPaused) return;
  const override = await getProductionPauseOverride();
  if (!override || override.productionId !== productionId || !override.stages.includes(stage))
    throw new Error("AUTOMATION_PAUSED");
}

export async function isProductionAutomationAllowed(
  productionId: string,
  stage: ProductionStage,
): Promise<boolean> {
  try {
    await ensureProductionAutomationAllowed(productionId, stage);
    return true;
  } catch {
    return false;
  }
}

export async function grantProductionPauseOverride(input: {
  productionId: string;
  reason: string;
  actor: StaffActor;
}): Promise<ProductionPauseOverride> {
  if (!input.actor.active || input.actor.role !== "super_admin") throw new Error("FORBIDDEN");
  const reason = input.reason.trim();
  if (reason.length < 8 || reason.length > 300) throw new Error("REASON_REQUIRED");
  await ensureProductionIndexes();
  const settings = await getAutomationSettings();
  if (!settings.globalPaused) throw new Error("GLOBAL_PAUSE_NOT_ACTIVE");
  const job = await getProductionJob(input.productionId);
  if (!job) throw new Error("NOT_FOUND");
  if (job.selectionMode !== "manual" || job.stage !== "evidence" || job.state !== "queued")
    throw new Error("OVERRIDE_JOB_UNAVAILABLE");

  const c = await collections();
  const session = await mongoose.startSession();
  let granted: ProductionPauseOverride | undefined;
  try {
    await session.withTransaction(async () => {
      await c.pauseOverrides.updateOne(
        { id: "global" },
        { $setOnInsert: { id: "global", version: 0 } },
        { upsert: true, session },
      );
      const current = await c.pauseOverrides.findOne({ id: "global" }, { session });
      if (!current) throw new Error("PAUSE_OVERRIDE_UNAVAILABLE");
      const now = new Date();
      if (current.active && Date.parse(current.active.expiresAt) > now.getTime())
        throw new Error("PAUSE_OVERRIDE_ALREADY_ACTIVE");
      if (current.active) {
        await c.pauseOverrideEvents.insertOne(
          {
            id: randomUUID(),
            overrideId: current.active.id,
            productionId: current.active.productionId,
            action: "expired",
            actorId: "system:expiry",
            reason: "Automatic expiry at the 30-minute safety limit.",
            at: now.toISOString(),
          },
          { session },
        );
      }
      const override: ProductionPauseOverride = {
        id: randomUUID(),
        productionId: input.productionId,
        grantedBy: input.actor.id,
        reason,
        grantedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + pauseOverrideDurationMs).toISOString(),
        stages: pauseOverrideStages,
      };
      const result = await c.pauseOverrides.replaceOne(
        { id: "global", version: current.version },
        { id: "global", version: current.version + 1, active: override },
        { session, ignoreUndefined: true },
      );
      if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
      await c.pauseOverrideEvents.insertOne(
        {
          id: randomUUID(),
          overrideId: override.id,
          productionId: override.productionId,
          action: "granted",
          actorId: input.actor.id,
          reason,
          at: override.grantedAt,
        },
        { session },
      );
      granted = override;
    });
  } finally {
    await session.endSession();
  }
  if (!granted) throw new Error("PAUSE_OVERRIDE_UNAVAILABLE");
  return granted;
}

export async function revokeProductionPauseOverride(input: {
  productionId: string;
  reason: string;
  actor: StaffActor;
}): Promise<void> {
  if (!input.actor.active || input.actor.role !== "super_admin") throw new Error("FORBIDDEN");
  const reason = input.reason.trim();
  if (reason.length < 8 || reason.length > 300) throw new Error("REASON_REQUIRED");
  await ensureProductionIndexes();
  const c = await collections();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await c.pauseOverrides.findOne({ id: "global" }, { session });
      const active = current?.active;
      if (!current || !active || active.productionId !== input.productionId)
        throw new Error("PAUSE_OVERRIDE_UNAVAILABLE");
      const result = await c.pauseOverrides.updateOne(
        { id: "global", version: current.version, "active.id": active.id },
        { $unset: { active: "" }, $inc: { version: 1 } },
        { session },
      );
      if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
      await c.pauseOverrideEvents.insertOne(
        {
          id: randomUUID(),
          overrideId: active.id,
          productionId: active.productionId,
          action: "revoked",
          actorId: input.actor.id,
          reason,
          at: new Date().toISOString(),
        },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
}

export async function getProductionControl(productionId: string): Promise<ProductionControlRecord> {
  const record = await (await collections()).controls.findOne({ productionId });
  return (
    record ?? {
      productionId,
      paused: false,
      pausedStages: [],
      updatedAt: new Date(0).toISOString(),
      updatedBy: "system",
      version: 1,
    }
  );
}

export async function setProductionStagePaused(input: {
  productionId: string;
  stage: ProductionStage;
  paused: boolean;
  reason: string;
  actor: StaffActor;
}): Promise<ProductionControlRecord> {
  if (!mayResolve(input.actor)) throw new Error("FORBIDDEN");
  if (input.reason.trim().length < 8 || input.reason.length > 300)
    throw new Error("REASON_REQUIRED");
  await ensureProductionIndexes();
  const c = await collections();
  const now = new Date().toISOString();
  const record = await c.controls.findOneAndUpdate(
    { productionId: input.productionId },
    {
      ...(input.paused
        ? { $addToSet: { pausedStages: input.stage } }
        : { $pull: { pausedStages: input.stage } }),
      $set: { updatedAt: now, updatedBy: input.actor.id, reason: input.reason.trim() },
      $inc: { version: 1 },
      $setOnInsert: { productionId: input.productionId, paused: false },
    },
    { upsert: true, returnDocument: "after" },
  );
  if (!record) throw new Error("CONTROL_UPDATE_FAILED");
  return record;
}

export async function ensureProductionStageNotPaused(
  productionId: string,
  stage: ProductionStage,
): Promise<void> {
  const control = await getProductionControl(productionId);
  if (control.paused) throw new Error("PRODUCTION_PAUSED");
  if (control.pausedStages?.includes(stage)) throw new Error("STAGE_PAUSED");
}

export async function setProductionPaused(input: {
  productionId: string;
  paused: boolean;
  reason: string;
  actor: StaffActor;
}): Promise<ProductionControlRecord> {
  if (!mayResolve(input.actor)) throw new Error("FORBIDDEN");
  if (input.reason.trim().length < 8 || input.reason.length > 300)
    throw new Error("REASON_REQUIRED");
  await ensureProductionIndexes();
  const c = await collections();
  const now = new Date().toISOString();
  const record = await c.controls.findOneAndUpdate(
    { productionId: input.productionId },
    {
      $set: {
        paused: input.paused,
        reason: input.reason.trim(),
        updatedAt: now,
        updatedBy: input.actor.id,
      },
      $inc: { version: 1 },
      $setOnInsert: { productionId: input.productionId },
    },
    { upsert: true, returnDocument: "after" },
  );
  if (!record) throw new Error("CONTROL_UPDATE_FAILED");
  return record;
}

export async function listStageExecutions(
  productionId: string,
): Promise<ProductionStageExecution[]> {
  const records = await (
    await collections()
  ).executions
    .find({ productionId })
    .sort({ createdAt: 1, stage: 1, attempt: 1 })
    .toArray();
  return records.map((record) =>
    presentStageExecution(productionStageExecutionSchema.parse(record)),
  );
}

export async function listActiveProductionExecutions(): Promise<ProductionStageExecution[]> {
  return (await collections()).executions
    .find({ status: { $in: ["queued", "running"] } })
    .sort({ updatedAt: 1 })
    .limit(500)
    .toArray();
}

export async function getCurrentStageExecution(
  productionId: string,
  stage: ProductionStage,
): Promise<ProductionStageExecution | null> {
  return (await collections()).executions.findOne(
    { productionId, stage, status: { $in: ["queued", "running"] } },
    { sort: { attempt: -1 } },
  );
}

export async function markStageExecutionCompletedFromArtifact(input: {
  executionId: string;
  productionId: string;
  outputRef: string;
}): Promise<boolean> {
  const now = new Date().toISOString();
  const result = await (
    await collections()
  ).executions.updateOne(
    {
      executionId: input.executionId,
      productionId: input.productionId,
      status: { $in: ["queued", "running"] },
    },
    {
      $set: {
        status: "completed",
        outputRef: input.outputRef,
        completedAt: now,
        updatedAt: now,
      },
      $unset: { leaseOwnerToken: "", leaseExpiresAt: "" },
    },
  );
  return result.modifiedCount === 1;
}

export async function annotateStageExecution(input: {
  job: ProductionJob;
  attempt: number;
  actorId?: string;
  queueName?: string;
  queueJobId?: string;
  draftAuthorization?: ProductionStageExecution["draftAuthorization"];
  providerStarted?: boolean;
  providerRequestId?: string;
  status?: "queued" | "running" | "completed" | "failed" | "blocked";
  detail?: string;
  errorCode?: string;
  failure?: {
    code: string;
    detail: string;
    providerStarted?: boolean;
    providerResponded?: boolean;
  };
  ownerToken?: string;
}): Promise<void> {
  const c = await collections();
  const executionId = stageExecutionId(input.job, input.attempt);
  const now = new Date().toISOString();
  const update: Record<string, unknown> = { updatedAt: now };
  if (input.status) update.status = input.status;
  if (input.detail) update.detail = input.detail;
  if (input.errorCode) update.errorCode = input.errorCode;
  if (input.actorId) update.actorId = input.actorId;
  if (input.queueName) update.queueName = input.queueName;
  if (input.queueJobId) update.queueJobId = input.queueJobId;
  if (input.draftAuthorization) update.draftAuthorization = input.draftAuthorization;
  if (input.providerStarted) update.providerStartedAt = now;
  if (input.providerRequestId) update.providerRequestId = input.providerRequestId;
  if (input.failure) {
    const classified = createStageExecution({
      job: input.job,
      attempt: input.attempt,
      status: "failed",
      at: now,
      failure: input.failure,
    });
    Object.assign(update, {
      status: classified.status,
      failureCategory: classified.failureCategory,
      errorCode: input.failure.code,
      detail: input.failure.detail,
      failedAt: now,
      retryEligible: classified.retryEligible,
    });
  }
  const seed = createStageExecution({
    job: input.job,
    attempt: input.attempt,
    status: "queued",
    at: now,
    actorId: input.actorId,
  });
  const updatedFields = new Set(Object.keys(update));
  const result = await c.executions.updateOne(
    { executionId, ...(input.ownerToken ? { leaseOwnerToken: input.ownerToken } : {}) },
    {
      $setOnInsert: Object.fromEntries(
        Object.entries(seed).filter(
          ([key]) => !updatedFields.has(key) && !["status", "updatedAt", "actorId"].includes(key),
        ),
      ),
      $set: update,
    },
    { upsert: !input.ownerToken },
  );
  if (input.ownerToken && !result.matchedCount) throw new Error("EXECUTION_LEASE_LOST");
}

const executionLeaseMs = 90_000;

export async function claimStageExecutionLease(input: {
  productionId: string;
  stage: ProductionStage;
  attempt: number;
  recoveryAuthorizationId?: string;
}): Promise<string | null> {
  const c = await collections();
  if (input.recoveryAuthorizationId) {
    if (input.stage !== "research") throw new Error("RECOVERY_STAGE_MISMATCH");
    await ensureProductionIndexes();
    const session = await mongoose.startSession();
    let claimed: string | null = null;
    try {
      await session.withTransaction(async () => {
        const now = new Date();
        const nowIso = now.toISOString();
        const jobRecord = await c.jobs.findOne({ id: input.productionId }, { session });
        if (!jobRecord) throw new Error("NOT_FOUND");
        const job = productionJobSchema.parse(jobRecord);
        if (job.stage !== "research" || job.state !== "queued" || job.selectionMode !== "manual")
          throw new Error("RECOVERY_JOB_UNAVAILABLE");
        const settings = await c.automationSettings.findOne({ id: "global" }, { session });
        if (!settings?.globalPaused) throw new Error("RECOVERY_GLOBAL_PAUSE_REQUIRED");
        const control = await c.controls.findOne({ productionId: job.id }, { session });
        if (control?.paused || control?.pausedStages?.includes("research"))
          throw new Error("PRODUCTION_PAUSED");
        const authorization = await c.researchRecoveries.findOne(
          { id: input.recoveryAuthorizationId, productionId: job.id },
          { session },
        );
        if (!authorization || authorization.status !== "queued")
          throw new Error("RECOVERY_AUTHORIZATION_UNAVAILABLE");
        if (Date.parse(authorization.expiresAt) <= now.getTime())
          throw new Error("RECOVERY_AUTHORIZATION_EXPIRED");
        const evidenceRecord = await c.evidencePacks.findOne(
          { jobId: job.id, sourceFingerprint: job.sourceFingerprint },
          { session },
        );
        const evidence = evidenceRecord && evidencePackSchema.parse(evidenceRecord);
        if (
          !evidence ||
          evidence.status !== "ready" ||
          evidence.version !== authorization.evidenceRevision ||
          evidenceHash(evidence) !== authorization.evidenceHash
        )
          throw new Error("RECOVERY_EVIDENCE_CHANGED");
        const executionId = stageExecutionId(job, input.attempt);
        if (authorization.executionId !== executionId || authorization.attempt !== input.attempt)
          throw new Error("RECOVERY_EXECUTION_MISMATCH");
        const execution = await c.executions.findOne(
          {
            executionId,
            productionId: job.id,
            stage: "research",
            attempt: input.attempt,
            executionClass: "authorized_recovery",
            recoveryAuthorizationId: authorization.id,
            status: "queued",
            providerStartedAt: { $exists: false },
          },
          { session },
        );
        if (!execution) throw new Error("RECOVERY_EXECUTION_UNAVAILABLE");
        const ownerToken = randomUUID();
        const leaseExpiresAt = new Date(now.getTime() + executionLeaseMs).toISOString();
        const result = await c.executions.updateOne(
          {
            executionId,
            status: "queued",
            providerStartedAt: { $exists: false },
            $or: [{ leaseExpiresAt: { $exists: false } }, { leaseExpiresAt: { $lte: nowIso } }],
          },
          {
            $set: {
              status: "running",
              leaseOwnerToken: ownerToken,
              leaseExpiresAt,
              heartbeatAt: nowIso,
              startedAt: nowIso,
              updatedAt: nowIso,
            },
          },
          { session },
        );
        if (!result.modifiedCount) return;
        const authorizationResult = await c.researchRecoveries.updateOne(
          { id: authorization.id, status: "queued", version: authorization.version },
          {
            $set: { status: "consumed", consumedAt: nowIso, version: authorization.version + 1 },
          },
          { session },
        );
        if (!authorizationResult.modifiedCount) throw new Error("RECOVERY_AUTHORIZATION_CONFLICT");
        await c.researchRecoveryEvents.insertOne(
          {
            id: randomUUID(),
            authorizationId: authorization.id,
            productionId: job.id,
            action: "consumed",
            actorId: "system:research-worker",
            reason: "The authorized recovery execution acquired its exclusive stage lease.",
            executionId,
            at: nowIso,
          },
          { session },
        );
        claimed = ownerToken;
      });
    } finally {
      await session.endSession();
    }
    return claimed;
  }
  const job = await c.jobs.findOne({ id: input.productionId });
  if (!job || job.stage !== input.stage) return null;
  const executionId = stageExecutionId(productionJobSchema.parse(job), input.attempt);
  const now = new Date();
  const ownerToken = randomUUID();
  const result = await c.executions.updateOne(
    {
      executionId,
      status: { $in: ["queued", "running"] },
      $or: [
        { leaseExpiresAt: { $exists: false } },
        { leaseExpiresAt: { $lte: now.toISOString() } },
      ],
    },
    {
      $set: {
        status: "running",
        leaseOwnerToken: ownerToken,
        leaseExpiresAt: new Date(now.getTime() + executionLeaseMs).toISOString(),
        heartbeatAt: now.toISOString(),
        startedAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    },
  );
  return result.modifiedCount ? ownerToken : null;
}

export async function heartbeatStageExecutionLease(input: {
  productionId: string;
  stage: ProductionStage;
  attempt: number;
  ownerToken: string;
}): Promise<boolean> {
  const c = await collections();
  const job = await c.jobs.findOne({ id: input.productionId });
  if (!job || job.stage !== input.stage) return false;
  const executionId = stageExecutionId(productionJobSchema.parse(job), input.attempt);
  const now = new Date();
  const result = await c.executions.updateOne(
    {
      executionId,
      status: "running",
      leaseOwnerToken: input.ownerToken,
      leaseExpiresAt: { $gt: now.toISOString() },
    },
    {
      $set: {
        heartbeatAt: now.toISOString(),
        leaseExpiresAt: new Date(now.getTime() + executionLeaseMs).toISOString(),
        updatedAt: now.toISOString(),
      },
    },
  );
  return result.modifiedCount === 1;
}

export async function releaseStageExecutionLease(input: {
  productionId: string;
  stage: ProductionStage;
  attempt: number;
  ownerToken: string;
}): Promise<boolean> {
  const c = await collections();
  const now = new Date().toISOString();
  const job = await c.jobs.findOne({ id: input.productionId });
  const result = await c.executions.updateOne(
    {
      productionId: input.productionId,
      stage: input.stage,
      attempt: input.attempt,
      leaseOwnerToken: input.ownerToken,
    },
    {
      $set: {
        leaseExpiresAt: now,
        updatedAt: now,
        ...(job?.stage === input.stage && job.state === "queued" ? { status: "queued" } : {}),
      },
    },
  );
  return result.modifiedCount === 1;
}

export async function resolveProductionExecutionException(input: {
  productionId: string;
  executionId: string;
  action: "confirm_not_executed" | "hold";
  note: string;
  actor: StaffActor;
}): Promise<void> {
  if (!mayResolve(input.actor)) throw new Error("FORBIDDEN");
  if (input.note.trim().length < 12 || input.note.length > 500)
    throw new Error("RESOLUTION_NOTE_REQUIRED");
  await ensureProductionIndexes();
  const c = await collections();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const execution = await c.executions.findOne(
        { executionId: input.executionId, productionId: input.productionId },
        { session },
      );
      if (!execution || execution.status !== "uncertain" || execution.resolvedAt)
        throw new Error("UNCERTAIN_EXCEPTION_UNAVAILABLE");
      const jobRecord = await c.jobs.findOne({ id: execution.productionId }, { session });
      if (!jobRecord) throw new Error("NOT_FOUND");
      const job = productionJobSchema.parse(jobRecord);
      const now = new Date().toISOString();
      const retry = input.action === "confirm_not_executed";
      if (
        retry &&
        (!execution.providerStartedAt || !["failed", "needs_attention"].includes(job.state))
      )
        throw new Error("RETRY_CONFIRMATION_UNAVAILABLE");
      if (!retry) {
        await c.executions.updateOne(
          { executionId: execution.executionId, resolvedAt: { $exists: false } },
          {
            $set: { resolvedBy: input.actor.id, resolutionNote: input.note.trim(), updatedAt: now },
          },
          { session },
        );
        return;
      }
      await c.executions.updateOne(
        { executionId: execution.executionId, resolvedAt: { $exists: false } },
        {
          $set: {
            status: "failed",
            retryEligible: true,
            resolvedAt: now,
            resolvedBy: input.actor.id,
            resolutionNote: input.note.trim(),
            updatedAt: now,
          },
        },
        { session },
      );
      const next = productionJobSchema.parse({
        ...job,
        version: job.version + 1,
        issue: { ...job.issue!, retryable: true },
        updatedAt: now,
      });
      await c.jobs.replaceOne({ id: job.id, version: job.version }, next, {
        session,
        ignoreUndefined: true,
      });
      const event = productionEventSchema.parse({
        id: randomUUID(),
        jobId: job.id,
        version: next.version,
        action: "recovery_resolved",
        stage: job.stage,
        actorId: input.actor.id,
        code: "PROVIDER_CONFIRMED_NOT_EXECUTED",
        note: input.note.trim(),
        at: now,
      });
      await c.events.insertOne(event, { session });
    });
  } finally {
    await session.endSession();
  }
}

export async function listProductionOperationalExceptions(): Promise<
  {
    job: ProductionJob;
    execution?: ProductionStageExecution;
    kind: "failed" | "blocked" | "stalled" | "uncertain";
    detectedAt: string;
  }[]
> {
  const c = await collections();
  const [jobs, executionRecords] = await Promise.all([
    c.jobs.find({ state: { $in: ["failed", "needs_attention", "running"] } }).toArray(),
    c.executions
      .find({
        status: { $in: ["failed", "blocked", "uncertain", "running", "queued"] },
        resolvedAt: { $exists: false },
      })
      .sort({ updatedAt: -1 })
      .toArray(),
  ]);
  const executions = executionRecords.map((record) =>
    presentStageExecution(productionStageExecutionSchema.parse(record)),
  );
  const jobById = new Map(jobs.map((record) => [record.id, productionJobSchema.parse(record)]));
  const output: {
    job: ProductionJob;
    execution?: ProductionStageExecution;
    kind: "failed" | "blocked" | "stalled" | "uncertain";
    detectedAt: string;
  }[] = [];
  for (const execution of executions) {
    const job = jobById.get(execution.productionId);
    if (!job) continue;
    if (
      execution.status === "running" &&
      ((execution.leaseExpiresAt && Date.parse(execution.leaseExpiresAt) > Date.now()) ||
        (!execution.leaseExpiresAt && Date.now() - Date.parse(execution.updatedAt) < 5 * 60_000))
    )
      continue;
    if (
      execution.status === "queued" &&
      (!execution.queueName || Date.now() - Date.parse(execution.updatedAt) < 2 * 60_000)
    )
      continue;
    output.push({
      job,
      execution,
      kind:
        execution.status === "uncertain"
          ? "uncertain"
          : execution.status === "blocked"
            ? "blocked"
            : execution.status === "running" || execution.status === "queued"
              ? "stalled"
              : "failed",
      detectedAt: execution.updatedAt,
    });
  }
  const represented = new Set(output.map((item) => `${item.job.id}:${item.job.stage}`));
  for (const job of jobById.values()) {
    if (
      job.state === "running" &&
      Date.now() - Date.parse(job.updatedAt) >= 5 * 60_000 &&
      !represented.has(`${job.id}:${job.stage}`)
    )
      output.push({ job, kind: "stalled", detectedAt: job.updatedAt });
    if (
      ["failed", "needs_attention"].includes(job.state) &&
      !represented.has(`${job.id}:${job.stage}`)
    )
      output.push({
        job,
        kind: job.state === "failed" ? "failed" : "blocked",
        detectedAt: job.updatedAt,
      });
  }
  return output.sort((a, b) => b.detectedAt.localeCompare(a.detectedAt)).slice(0, 100);
}

function maySelect(actor: StaffActor): boolean {
  return actor.active && ["super_admin", "editor"].includes(actor.role);
}

function mayResolve(actor: StaffActor | undefined): actor is StaffActor {
  return Boolean(actor?.active && ["super_admin", "editor"].includes(actor.role));
}

function snapshot(candidate: CandidateRecord): SourceSnapshot {
  return {
    candidateId: candidate.id,
    sourceId: candidate.sourceId,
    url: candidate.canonicalUrl,
    title: candidate.title,
    publisher: candidate.sourceName,
    authority: candidate.sourceAuthority,
    contentHash: candidate.contentHash,
    detectedAt: candidate.detectedAt,
  };
}

function eventFor(
  job: ProductionJob,
  action: ProductionEvent["action"],
  input: {
    actorId?: string;
    code?: string;
    note?: string;
    fromStage?: ProductionEvent["stage"];
  } = {},
): ProductionEvent {
  return productionEventSchema.parse({
    id: randomUUID(),
    jobId: job.id,
    version: job.version,
    action,
    stage: input.fromStage ?? job.stage,
    nextStage: job.stage,
    actorId: input.actorId,
    code: input.code,
    note: input.note,
    at: job.updatedAt,
  });
}

export async function selectProductionJob(
  input: { candidateId: string; clusterId?: string },
  actor: StaffActor,
): Promise<ProductionJob> {
  if (!maySelect(actor)) throw new Error("FORBIDDEN");
  return (await createProductionJob(input, actor.id, "manual")).job;
}

function nairobiDayKey(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export async function selectProductionJobAutomatically(
  input: { candidateId: string; clusterId?: string },
  settingsVersion: number,
): Promise<{ job: ProductionJob; created: boolean }> {
  return createProductionJob(input, "system:automation", "automatic", settingsVersion);
}

async function createProductionJob(
  input: { candidateId: string; clusterId?: string },
  actorId: string | "system:automation",
  selectionMode: "manual" | "automatic",
  settingsVersion?: number,
): Promise<{ job: ProductionJob; created: boolean }> {
  await ensureProductionIndexes();
  const c = await collections();
  const automationSettings = await getAutomationSettings();
  const subjectKey = `${input.clusterId ? "cluster" : "candidate"}:${input.clusterId ?? input.candidateId}`;
  const selected = await c.candidates.findOne({ id: input.candidateId });
  if (!selected || ["ignored", "rejected", "merged"].includes(selected.status))
    throw new Error("CANDIDATE_UNAVAILABLE");
  if (input.clusterId && selected.clusterId !== input.clusterId)
    throw new Error("CLUSTER_MISMATCH");
  const cluster = input.clusterId ? await c.clusters.findOne({ id: input.clusterId }) : null;
  if (input.clusterId && (!cluster || !cluster.candidateIds.includes(selected.id)))
    throw new Error("CLUSTER_MISMATCH");
  const existing = await c.jobs.findOne({
    $or: [{ subjectKey }, { selectedCandidateId: { $in: cluster?.candidateIds ?? [selected.id] } }],
  });
  if (existing) return { job: productionJobSchema.parse(existing), created: false };
  const candidates = cluster
    ? await c.candidates
        .find({
          id: {
            $in: [
              selected.id,
              ...cluster.candidateIds.filter((id) => id !== selected.id).slice(0, 29),
            ],
          },
        })
        .toArray()
    : [selected];
  const usable = candidates.filter(
    (candidate) => !["ignored", "rejected"].includes(candidate.status),
  );
  const sourceIds = [...new Set(usable.map((candidate) => candidate.sourceId))];
  const activeSources = await c.sources
    .find({ id: { $in: sourceIds }, status: "active" })
    .project<{ id: string }>({ id: 1, _id: 0 })
    .toArray();
  const approved = new Set(activeSources.map((source) => source.id));
  if (!approved.has(selected.sourceId)) throw new Error("SOURCE_NOT_ACTIVE");
  const sourceSnapshots = usable
    .filter((candidate) => approved.has(candidate.sourceId))
    .map(snapshot);
  const job = newProductionJob({
    candidateId: selected.id,
    clusterId: input.clusterId,
    actorId,
    selectionMode,
    sources: sourceSnapshots,
    at: new Date().toISOString(),
  });
  const day = nairobiDayKey();
  if (selectionMode === "automatic")
    await c.selectionDaily.updateOne(
      { day },
      { $setOnInsert: { day, selected: 0 } },
      { upsert: true },
    );

  const session = await mongoose.startSession();
  let created = false;
  try {
    await session.withTransaction(async () => {
      created = false;
      await c.capacityLocks.updateOne({ id: "global" }, { $inc: { sequence: 1 } }, { session });
      const liveSettings = await c.automationSettings.findOne({ id: "global" }, { session });
      if (selectionMode === "automatic") {
        if (
          !liveSettings ||
          liveSettings.version !== settingsVersion ||
          !liveSettings.automationEnabled ||
          liveSettings.globalPaused ||
          !liveSettings.automaticCandidateSelectionEnabled ||
          !liveSettings.automaticProductionJobCreationEnabled ||
          liveSettings.automaticEvidencePreparationEnabled
        )
          throw new Error("AUTOMATION_SETTINGS_CHANGED");
      }
      const latestCandidate = await c.candidates.findOne({ id: selected.id }, { session });
      if (
        !latestCandidate ||
        ["ignored", "rejected", "merged"].includes(latestCandidate.status) ||
        (selectionMode === "automatic" && !["new", "triaged"].includes(latestCandidate.status)) ||
        latestCandidate.sourceId !== selected.sourceId ||
        latestCandidate.canonicalUrl !== selected.canonicalUrl ||
        latestCandidate.contentHash !== selected.contentHash ||
        latestCandidate.title !== selected.title ||
        latestCandidate.sourceName !== selected.sourceName ||
        latestCandidate.sourceAuthority !== selected.sourceAuthority ||
        latestCandidate.region !== selected.region ||
        latestCandidate.detectedAt !== selected.detectedAt ||
        latestCandidate.publishedAt !== selected.publishedAt ||
        JSON.stringify(latestCandidate.topics) !== JSON.stringify(selected.topics) ||
        latestCandidate.clusterId !== selected.clusterId
      )
        throw new Error("CANDIDATE_CHANGED");
      const latestSource = await c.sources.findOne(
        { id: selected.sourceId, status: "active" },
        { session },
      );
      if (!latestSource) throw new Error("SOURCE_NOT_ACTIVE");
      const existingInsideTransaction = await c.jobs.findOne(
        {
          $or: [
            { subjectKey },
            { selectedCandidateId: { $in: cluster?.candidateIds ?? [selected.id] } },
          ],
        },
        { session },
      );
      if (existingInsideTransaction) return;
      const activeJobs = await c.jobs.countDocuments(
        { state: { $in: ["queued", "running", "needs_attention"] } },
        { session },
      );
      const activeLimit =
        liveSettings?.maxActiveProductionJobs ?? automationSettings.maxActiveProductionJobs;
      if (activeJobs >= activeLimit) throw new Error("PRODUCTION_CAPACITY_FULL");
      if (selectionMode === "automatic") {
        // A story waiting for a person must not hold back the next automatic one.
        const workingJobs = await c.jobs.countDocuments(
          { state: { $in: ["queued", "running"] } },
          { session },
        );
        if (workingJobs >= (liveSettings?.maxProductionConcurrency ?? activeLimit))
          throw new Error("PRODUCTION_CONCURRENCY_FULL");
        const capacity = await c.selectionDaily.updateOne(
          { day, selected: { $lt: automationSettings.maxAutomaticallySelectedPerDay } },
          { $inc: { selected: 1 } },
          { session },
        );
        if (!capacity.matchedCount) throw new Error("DAILY_SELECTION_LIMIT");
      }
      const result = await c.jobs.updateOne(
        { subjectKey },
        { $setOnInsert: job },
        { upsert: true, session, ignoreUndefined: true },
      );
      if (result.upsertedCount) created = true;
      if (result.upsertedCount)
        await c.events.insertOne(
          eventFor(job, "selected", {
            actorId: selectionMode === "manual" ? actorId : undefined,
            note:
              selectionMode === "automatic"
                ? `Automatic handoff under settings version ${settingsVersion}`
                : undefined,
          }),
          { session, ignoreUndefined: true },
        );
      if (result.upsertedCount) {
        const initialExecution = createStageExecution({
          job,
          attempt: 1,
          status: "queued",
          at: job.createdAt,
          actorId: selectionMode === "manual" ? actorId : undefined,
        });
        await c.executions.insertOne(initialExecution, { session, ignoreUndefined: true });
      }
    });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === 11000)) throw error;
  } finally {
    await session.endSession();
  }
  const saved = await c.jobs.findOne({
    $or: [{ subjectKey }, { selectedCandidateId: { $in: cluster?.candidateIds ?? [selected.id] } }],
  });
  if (!saved) throw new Error("JOB_CREATE_FAILED");
  return { job: productionJobSchema.parse(saved), created };
}

export async function getProductionJob(id: string): Promise<ProductionJob | null> {
  const record = await (await collections()).jobs.findOne({ id });
  return record ? productionJobSchema.parse(record) : null;
}

export async function getProductionJobForStory(storyId: string): Promise<ProductionJob | null> {
  const record = await (await collections()).jobs.findOne({ "storyBinding.storyId": storyId });
  return record ? productionJobSchema.parse(record) : null;
}

export async function getProductionJobForLead(input: {
  candidateId: string;
  clusterId?: string;
}): Promise<ProductionJob | null> {
  const subjectKey = `${input.clusterId ? "cluster" : "candidate"}:${input.clusterId ?? input.candidateId}`;
  const c = await collections();
  const cluster = input.clusterId ? await c.clusters.findOne({ id: input.clusterId }) : null;
  const record = await c.jobs.findOne({
    $or: [
      { subjectKey },
      { selectedCandidateId: { $in: cluster?.candidateIds ?? [input.candidateId] } },
    ],
  });
  return record ? productionJobSchema.parse(record) : null;
}

export async function listProductionJobsForLeads(
  leads: { id: string; clusterId?: string }[],
): Promise<ProductionJob[]> {
  if (!leads.length) return [];
  const candidateIds = leads.map((lead) => lead.id);
  const clusterKeys = leads.flatMap((lead) =>
    lead.clusterId ? [`cluster:${lead.clusterId}`] : [],
  );
  const records = await (
    await collections()
  ).jobs
    .find({
      $or: [{ selectedCandidateId: { $in: candidateIds } }, { subjectKey: { $in: clusterKeys } }],
    })
    .toArray();
  return records.map((record) => productionJobSchema.parse(record));
}

export async function listProductionEvents(jobId: string): Promise<ProductionEvent[]> {
  const records = await (await collections()).events.find({ jobId }).sort({ version: 1 }).toArray();
  return records.map((record) => productionEventSchema.parse(record));
}

export async function listRecentProductionJobs(limit = 30): Promise<ProductionJob[]> {
  const records = await (
    await collections()
  ).jobs
    .find({ state: { $ne: "cancelled" } })
    .sort({ updatedAt: -1 })
    .limit(Math.max(1, Math.min(limit, 100)))
    .toArray();
  return records.map((record) => productionJobSchema.parse(record));
}

export async function requestProductionCancellation(input: {
  productionId: string;
  note: string;
  actor: StaffActor;
}): Promise<ProductionJob> {
  const job = await getProductionJob(input.productionId);
  if (!job) throw new Error("NOT_FOUND");
  return transitionProductionJob({
    id: job.id,
    expectedVersion: job.version,
    command: { type: "request_cancel", actorId: input.actor.id, note: input.note },
    actor: input.actor,
  });
}

export async function acknowledgeProductionCancellation(
  productionId: string,
  stage: ProductionStage,
): Promise<boolean> {
  const job = await getProductionJob(productionId);
  if (
    !job ||
    job.stage !== stage ||
    job.cancellationRequest?.status !== "requested" ||
    job.cancellationRequest.stage !== stage
  )
    return false;
  await transitionProductionJob({
    id: job.id,
    expectedVersion: job.version,
    command: { type: "acknowledge_cancel", note: job.cancellationRequest.note },
  });
  return true;
}

export async function transitionProductionJob(
  input: {
    id: string;
    expectedVersion: number;
    command: ProductionCommand;
    actor?: StaffActor;
    executionOwnerToken?: string;
    reusedMediaApproval?: true;
  },
  options?: {
    onPrepare?: (context: {
      session: Awaited<ReturnType<typeof mongoose.startSession>>;
      current: ProductionJob;
    }) => Promise<void>;
    onTransition?: (context: {
      session: Awaited<ReturnType<typeof mongoose.startSession>>;
      current: ProductionJob;
      next: ProductionJob;
    }) => Promise<void>;
  },
): Promise<ProductionJob> {
  const { command, actor } = input;
  const humanAction = [
    "finish_media_revision",
    "retry",
    "recover_research",
    "refresh_sources",
    "bind_story_revision",
    "cancel",
    "request_cancel",
  ].includes(command.type);
  if (humanAction && !mayResolve(actor)) throw new Error("FORBIDDEN");
  if (command.type === "complete" && command.output.stage === "editorial_review") {
    if (!mayResolve(actor) || command.editorId !== actor.id) throw new Error("FORBIDDEN");
  }
  if ("actorId" in command && command.actorId !== actor?.id) throw new Error("FORBIDDEN");
  await ensureProductionIndexes();
  const c = await collections();
  const session = await mongoose.startSession();
  let saved: ProductionJob | undefined;
  try {
    await session.withTransaction(async () => {
      const currentRecord = await c.jobs.findOne({ id: input.id }, { session });
      if (!currentRecord) throw new Error("NOT_FOUND");
      const current = productionJobSchema.parse(currentRecord);
      if (current.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
      if (["complete", "fail"].includes(command.type)) {
        const ownedExecution = await c.executions.findOne(
          { productionId: current.id, stage: current.stage, status: "running" },
          { session, sort: { attempt: -1 } },
        );
        if (ownedExecution?.leaseOwnerToken) {
          if (
            input.executionOwnerToken !== ownedExecution.leaseOwnerToken ||
            !ownedExecution.leaseExpiresAt ||
            Date.parse(ownedExecution.leaseExpiresAt) <= Date.now()
          )
            throw new Error("EXECUTION_LEASE_LOST");
        } else if (input.executionOwnerToken && ownedExecution) {
          throw new Error("EXECUTION_LEASE_LOST");
        }
      }
      if (command.type === "complete" && current.cancellationRequest?.status === "requested")
        throw new Error("CANCELLATION_REQUESTED");
      if (command.type === "acknowledge_cancel") {
        const execution = await c.executions.findOne(
          { productionId: current.id, stage: current.stage, status: "running" },
          { session, sort: { attempt: -1 } },
        );
        if (execution?.providerStartedAt) throw new Error("PROVIDER_ALREADY_STARTED");
      }
      if (command.type === "start") {
        if (current.state !== "queued") throw new Error("STAGE_NOT_QUEUED");
        const control = await c.controls.findOne({ productionId: current.id }, { session });
        if (control?.paused) throw new Error("PRODUCTION_PAUSED");
        if (control?.pausedStages?.includes(current.stage)) throw new Error("STAGE_PAUSED");
      }
      if (command.type === "complete" && current.state !== "running")
        throw new Error("STAGE_NOT_RUNNING");
      let effectiveCommand = command;
      if (command.type === "refresh_sources") {
        const candidates = await c.candidates
          .find(
            { id: { $in: current.sourceSnapshots.map((item) => item.candidateId) } },
            { session },
          )
          .toArray();
        const selected = candidates.find((item) => item.id === current.selectedCandidateId);
        if (!selected || ["ignored", "rejected", "merged"].includes(selected.status))
          throw new Error("CANDIDATE_UNAVAILABLE");
        const sourceIds = [...new Set(candidates.map((item) => item.sourceId))];
        const activeSources = await c.sources
          .find({ id: { $in: sourceIds }, status: "active" }, { session })
          .project<{ id: string }>({ id: 1, _id: 0 })
          .toArray();
        const approved = new Set(activeSources.map((item) => item.id));
        if (!approved.has(selected.sourceId)) throw new Error("SOURCE_NOT_ACTIVE");
        effectiveCommand = {
          ...command,
          sources: candidates
            .filter(
              (item) =>
                approved.has(item.sourceId) && !["ignored", "rejected"].includes(item.status),
            )
            .map(snapshot),
        };
      }
      if (["start", "complete"].includes(command.type)) {
        const sourceRecords = await c.candidates
          .find(
            { id: { $in: current.sourceSnapshots.map((item) => item.candidateId) } },
            { session },
          )
          .toArray();
        const registeredSources = await c.sources
          .find({ id: { $in: current.sourceSnapshots.map((item) => item.sourceId) } }, { session })
          .project<{ id: string; status: SourceRecord["status"] }>({ id: 1, status: 1, _id: 0 })
          .toArray();
        const byId = new Map(sourceRecords.map((item) => [item.id, item]));
        const activeSourceIds = new Set(
          registeredSources.filter((item) => item.status === "active").map((item) => item.id),
        );
        if (
          current.sourceSnapshots.some((item) => {
            const latest = byId.get(item.candidateId);
            return (
              !activeSourceIds.has(item.sourceId) ||
              !latest ||
              latest.contentHash !== item.contentHash ||
              latest.sourceId !== item.sourceId ||
              latest.canonicalUrl !== item.url ||
              latest.title !== item.title ||
              latest.sourceName !== item.publisher ||
              latest.sourceAuthority !== item.authority ||
              ["ignored", "rejected", "merged"].includes(latest.status)
            );
          })
        ) {
          effectiveCommand = {
            type: "attention",
            code: "SOURCE_CHANGED",
            detail: "A source changed or was withdrawn. Refresh evidence before retrying.",
          };
        }
      }
      if (command.type === "complete" && effectiveCommand.type === "complete") {
        await options?.onPrepare?.({ session, current });
        if (current.stage === "media_discovery") {
          const reused = input.reusedMediaApproval
            ? await c.mediaPacks.findOne({ jobId: current.id }, { session })
            : null;
          const selected = reused?.candidates.find(
            (candidate) => candidate.id === reused.selectedCandidateId,
          );
          if (
            input.reusedMediaApproval &&
            (!current.revisionRequests?.length ||
              !selected ||
              selected.rightsStatus !== "approved" ||
              !selected.reviewedBy ||
              selected.reviewedBy !== command.output.reviewedBy ||
              !selected.credit ||
              (selected.permissionBasis?.length ?? 0) < 10)
          )
            throw new Error("MEDIA_REVIEW_REQUIRED");
          if (
            !input.reusedMediaApproval &&
            (!mayResolve(actor) || command.output.reviewedBy !== actor.id)
          )
            throw new Error("MEDIA_REVIEW_REQUIRED");
          const pack = await c.mediaPacks.findOne({ jobId: current.id }, { session });
          if (
            !pack ||
            pack.sourceFingerprint !== current.sourceFingerprint ||
            command.output.artifactRef !== `mediaPack:${pack.id}` ||
            mediaReadiness(pack).length
          )
            throw new Error("MEDIA_NOT_READY");
        }
        const binding = command.storyBinding ?? current.storyBinding;
        if (current.stage === "draft") {
          const record = await c.draftPacks.findOne(
            { jobId: current.id, stageInputHash: command.output.inputHash },
            { session },
          );
          const pack = record && draftPackSchema.parse(record);
          if (
            !pack ||
            !binding ||
            pack.storyId !== binding.storyId ||
            pack.sourceFingerprint !== current.sourceFingerprint ||
            pack.stageInputHash !== command.output.inputHash ||
            command.output.artifactRef !== `draftPack:${pack.id}` ||
            command.output.outputHash !== draftPackHash(pack)
          )
            throw new Error("DRAFT_PACK_NOT_READY");
        }
        if (["draft", "citation", "editorial_review"].includes(current.stage)) {
          if (!binding) throw new Error("STORY_BINDING_REQUIRED");
          const story = await c.stories.findOne({ id: binding.storyId }, { session });
          if (!story || story.revision !== binding.revision)
            throw new Error("STORY_REVISION_CHANGED");
          if (current.stage === "draft" && !["draft", "editorial_review"].includes(story.status))
            throw new Error("STORY_STATUS_MISMATCH");
          if (
            current.stage === "citation" &&
            !["draft", "editorial_review", "ready_for_review"].includes(story.status)
          )
            throw new Error("STORY_STATUS_MISMATCH");
          if (current.stage === "editorial_review" && story.status !== "ready_for_review")
            throw new Error("STORY_NOT_READY_FOR_OWNER");
          if (current.stage === "editorial_review") {
            if (
              !mayResolve(actor) ||
              command.editorId !== actor.id ||
              command.output.reviewedBy !== actor.id ||
              !command.output.reviewNote?.trim() ||
              !command.output.reviewChecks?.originalityChecked ||
              !command.output.reviewChecks?.legalRiskChecked
            )
              throw new Error("EDITOR_SIGNOFF_REQUIRED");
            if (checkStoryQuality(story).some((issue) => issue.blocking))
              throw new Error("EDITORIAL_ISSUES_BLOCKING");
            const audit = await c.citationAudits.findOne(
              { storyId: story.id, revision: story.revision },
              { session, sort: { createdAt: -1 } },
            );
            if (!audit || audit.findings.some((finding) => finding.severity === "blocking"))
              throw new Error("EDITORIAL_ISSUES_BLOCKING");
          }
        }
        if (current.stage === "citation") {
          if (
            !mayResolve(actor) ||
            command.output.reviewedBy !== actor.id ||
            !command.output.reviewNote?.trim()
          )
            throw new Error("EDITOR_REVIEW_REQUIRED");
          const reportId = command.output.artifactRef.match(/^citationAudit:([0-9a-f-]{36})$/)?.[1];
          const report = reportId
            ? await c.citationAudits.findOne(
                { id: reportId, storyId: binding!.storyId, revision: binding!.revision },
                { session },
              )
            : null;
          if (!report) throw new Error("CURRENT_AUDIT_REQUIRED");
          if (report.findings.some((finding) => finding.severity === "blocking"))
            throw new Error("CITATION_FINDINGS_BLOCKING");
        }
      }
      if (command.type === "bind_story_revision") {
        const story = await c.stories.findOne({ id: command.storyBinding.storyId }, { session });
        if (!story || story.revision !== command.storyBinding.revision)
          throw new Error("STORY_REVISION_CHANGED");
        if (command.resumeEditorial) {
          if (current.stage !== "editorial_review" || story.status !== "ready_for_review")
            throw new Error("STORY_NOT_READY_FOR_OWNER");
          const audit = await c.citationAudits.findOne(
            { storyId: story.id, revision: story.revision },
            { session, sort: { createdAt: -1 } },
          );
          if (!audit || audit.findings.some((finding) => finding.severity === "blocking"))
            throw new Error("CITATION_FINDINGS_BLOCKING");
        }
      }
      if (command.type === "finish_media_revision") {
        const story = await c.stories.findOne({ id: command.storyBinding.storyId }, { session });
        if (
          !story ||
          story.revision + 1 !== command.storyBinding.revision ||
          story.status !== "editorial_review"
        )
          throw new Error("STORY_REVISION_CHANGED");
      }
      if (command.type === "recover_research") {
        if (!actor?.active || actor.role !== "super_admin" || command.actorId !== actor.id)
          throw new Error("FORBIDDEN");
        if (
          current.selectionMode !== "manual" ||
          current.stage !== "research" ||
          current.state !== "failed" ||
          (!current.issue?.retryable && current.issue?.code !== "INVALID_MODEL_OUTPUT") ||
          (current.attempts.research ?? 0) < maxStageAttempts("research")
        )
          throw new Error("RECOVERY_JOB_INELIGIBLE");
        const settings = await c.automationSettings.findOne({ id: "global" }, { session });
        if (!settings?.globalPaused) throw new Error("RECOVERY_GLOBAL_PAUSE_REQUIRED");
        const authorization = await c.researchRecoveries.findOne(
          { id: command.authorizationId, productionId: current.id },
          { session },
        );
        if (!authorization || authorization.status !== "authorized")
          throw new Error("RECOVERY_AUTHORIZATION_UNAVAILABLE");
        if (Date.parse(authorization.expiresAt) <= Date.now())
          throw new Error("RECOVERY_AUTHORIZATION_EXPIRED");
        const evidenceRecord = await c.evidencePacks.findOne(
          { jobId: current.id, sourceFingerprint: current.sourceFingerprint },
          { session },
        );
        const evidence = evidenceRecord && evidencePackSchema.parse(evidenceRecord);
        if (
          !evidence ||
          evidence.version !== authorization.evidenceRevision ||
          evidenceHash(evidence) !== authorization.evidenceHash ||
          researchEvidenceIssues(evidence).length
        )
          throw new Error("RECOVERY_EVIDENCE_CHANGED");
        if (current.outputs.some((output) => output.stage === "research"))
          throw new Error("RECOVERY_ARTIFACT_EXISTS");
        if (
          await c.researchPacks.findOne(
            { jobId: current.id, evidenceHash: authorization.evidenceHash },
            { session },
          )
        )
          throw new Error("RECOVERY_ARTIFACT_EXISTS");
        if (
          await c.executions.findOne(
            { productionId: current.id, status: { $in: ["queued", "running"] } },
            { session },
          )
        )
          throw new Error("RECOVERY_EXECUTION_ACTIVE");
        const researchExecutions = await c.executions
          .find({ productionId: current.id, stage: "research" }, { session })
          .toArray();
        assertResearchHistoryEligible(researchExecutions);
      }
      const now = new Date().toISOString();
      const next = advanceProductionJob(current, effectiveCommand, now);
      if (command.type === "start") {
        if (current.state !== "queued") throw new Error("STAGE_NOT_QUEUED");
        const settings = await c.automationSettings.findOne({ id: "global" }, { session });
        if (!settings) throw new Error("AUTOMATION_SETTINGS_UNAVAILABLE");
        if (command.recoveryAuthorizationId) {
          if (!settings.globalPaused || current.stage !== "research")
            throw new Error("RECOVERY_GLOBAL_PAUSE_REQUIRED");
          if (!input.executionOwnerToken) throw new Error("EXECUTION_LEASE_LOST");
          const authorization = await c.researchRecoveries.findOne(
            {
              id: command.recoveryAuthorizationId,
              productionId: current.id,
              status: "consumed",
            },
            { session },
          );
          if (!authorization || Date.parse(authorization.expiresAt) <= Date.now())
            throw new Error("RECOVERY_AUTHORIZATION_UNAVAILABLE");
          const evidenceRecord = await c.evidencePacks.findOne(
            { jobId: current.id, sourceFingerprint: current.sourceFingerprint },
            { session },
          );
          const evidence = evidenceRecord && evidencePackSchema.parse(evidenceRecord);
          if (
            !evidence ||
            evidence.status !== "ready" ||
            evidence.version !== authorization.evidenceRevision ||
            evidenceHash(evidence) !== authorization.evidenceHash
          )
            throw new Error("RECOVERY_EVIDENCE_CHANGED");
          const execution = await c.executions.findOne(
            {
              executionId: authorization.executionId,
              recoveryAuthorizationId: authorization.id,
              executionClass: "authorized_recovery",
              status: "running",
              leaseOwnerToken: input.executionOwnerToken,
              leaseExpiresAt: { $gt: now },
              providerStartedAt: { $exists: false },
            },
            { session },
          );
          if (!execution) throw new Error("EXECUTION_LEASE_LOST");
        } else if (settings.globalPaused && current.stage === "citation" && mayResolve(actor)) {
          const binding = current.storyBinding;
          if (!binding) throw new Error("STORY_BINDING_REQUIRED");
          const audit = await c.citationAudits.findOne(
            { storyId: binding.storyId, revision: binding.revision },
            { session, sort: { createdAt: -1 } },
          );
          if (!audit) throw new Error("CURRENT_AUDIT_REQUIRED");
          if (audit.findings.some((finding) => finding.severity === "blocking"))
            throw new Error("CITATION_FINDINGS_BLOCKING");
        } else if (
          settings.globalPaused &&
          current.stage === "editorial_review" &&
          mayResolve(actor)
        ) {
          const binding = current.storyBinding;
          if (!binding) throw new Error("STORY_BINDING_REQUIRED");
          const story = await c.stories.findOne({ id: binding.storyId }, { session });
          if (!story || story.revision !== binding.revision || story.status !== "ready_for_review")
            throw new Error("STORY_NOT_READY_FOR_OWNER");
          const audit = await c.citationAudits.findOne(
            { storyId: binding.storyId, revision: binding.revision },
            { session, sort: { createdAt: -1 } },
          );
          if (!audit || audit.findings.some((finding) => finding.severity === "blocking"))
            throw new Error("CITATION_FINDINGS_BLOCKING");
        } else if (settings.globalPaused && current.stage === "draft") {
          const execution = await c.executions.findOne(
            { productionId: current.id, stage: "draft", status: "queued" },
            { session, sort: { attempt: -1 } },
          );
          if (
            !execution?.draftAuthorization ||
            execution.inputHash !== stageInputHash(current) ||
            execution.draftAuthorization.consumedAt ||
            Date.parse(execution.draftAuthorization.expiresAt) <= Date.now()
          )
            throw new Error("AUTOMATION_PAUSED");
        } else if (
          settings.globalPaused &&
          current.stage === "visual_creation" &&
          mayResolve(actor)
        ) {
          const record = await c.visualPacks.findOne({ jobId: current.id }, { session });
          const pack = record && visualPackSchema.parse(record);
          if (
            !pack ||
            pack.sourceFingerprint !== current.sourceFingerprint ||
            !(
              (pack.status === "ready" && pack.reviewedBy === actor?.id) ||
              (pack.status === "generating" &&
                pack.authorization?.actorId === actor?.id &&
                !pack.authorization?.consumedAt &&
                Date.parse(pack.authorization?.expiresAt ?? "") > Date.now())
            )
          )
            throw new Error("AUTOMATION_PAUSED");
        } else if (
          settings.globalPaused &&
          !(current.stage === "media_discovery" && (mayResolve(actor) || input.reusedMediaApproval))
        ) {
          const overrideRecord = await c.pauseOverrides.findOne({ id: "global" }, { session });
          const override = overrideRecord?.active;
          if (
            !override ||
            override.productionId !== current.id ||
            !override.stages.includes(current.stage) ||
            Date.parse(override.expiresAt) <= Date.now()
          )
            throw new Error("AUTOMATION_PAUSED");
        }
        const control = await c.controls.findOne({ productionId: current.id }, { session });
        if (control?.paused) throw new Error("PRODUCTION_PAUSED");
        if (control?.pausedStages?.includes(current.stage)) throw new Error("STAGE_PAUSED");
      }
      const result = await c.jobs.replaceOne({ id: current.id, version: current.version }, next, {
        session,
        ignoreUndefined: true,
      });
      if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
      const action: ProductionEvent["action"] =
        effectiveCommand.type === "start"
          ? "started"
          : effectiveCommand.type === "complete"
            ? "completed_stage"
            : effectiveCommand.type === "attention"
              ? "needs_attention"
              : effectiveCommand.type === "fail"
                ? "failed"
                : effectiveCommand.type === "recover_research"
                  ? "recovery_queued"
                  : effectiveCommand.type === "retry"
                    ? "retried"
                    : effectiveCommand.type === "refresh_sources"
                      ? "sources_refreshed"
                      : effectiveCommand.type === "bind_story_revision"
                        ? "story_rebound"
                        : effectiveCommand.type === "request_cancel"
                          ? "cancellation_requested"
                          : "cancelled";
      await c.events.insertOne(
        eventFor(next, action, {
          actorId: actor?.id,
          code: "code" in effectiveCommand ? effectiveCommand.code : undefined,
          note: "note" in effectiveCommand ? effectiveCommand.note : undefined,
          fromStage: current.stage,
        }),
        { session, ignoreUndefined: true },
      );
      const previousExecution = await c.executions.findOne(
        {
          productionId: current.id,
          stage: current.stage,
          status:
            effectiveCommand.type === "complete"
              ? { $in: ["running", "blocked"] }
              : { $in: ["queued", "running", "failed", "blocked"] },
        },
        { session, sort: { attempt: -1 } },
      );
      const attempt = previousExecution?.attempt ?? Math.max(next.attempts[current.stage] ?? 0, 1);
      if (effectiveCommand.type === "retry" && attempt >= maxStageAttempts(current.stage))
        throw new Error("MAX_STAGE_ATTEMPTS");
      const execution = createStageExecution({
        job: current,
        attempt,
        status:
          effectiveCommand.type === "start"
            ? "running"
            : effectiveCommand.type === "complete"
              ? "completed"
              : effectiveCommand.type === "fail"
                ? "failed"
                : effectiveCommand.type === "attention"
                  ? "blocked"
                  : "queued",
        at: now,
        actorId: actor?.id,
        outputRef:
          effectiveCommand.type === "complete" ? effectiveCommand.output.artifactRef : undefined,
        failure:
          effectiveCommand.type === "fail" || effectiveCommand.type === "attention"
            ? { code: effectiveCommand.code, detail: effectiveCommand.detail }
            : undefined,
      });
      if (effectiveCommand.type === "complete") {
        await c.executions.updateOne(
          { productionId: current.id, stage: current.stage, attempt },
          {
            $set: {
              status: "completed",
              outputRef: effectiveCommand.output.artifactRef,
              completedAt: now,
              updatedAt: now,
            },
          },
          { session },
        );
        if (next.state === "queued") {
          const queuedExecution = createStageExecution({
            job: next,
            attempt: (next.attempts[next.stage] ?? 0) + 1,
            status: "queued",
            at: now,
          });
          await c.executions.updateOne(
            { executionId: queuedExecution.executionId },
            { $setOnInsert: queuedExecution },
            { upsert: true, session, ignoreUndefined: true },
          );
        }
      } else if (effectiveCommand.type === "start") {
        const executionSeed = Object.fromEntries(
          Object.entries(execution).filter(
            ([key]) => !["status", "startedAt", "updatedAt"].includes(key),
          ),
        );
        await c.executions.updateOne(
          { executionId: execution.executionId },
          {
            $setOnInsert: executionSeed,
            $set: { status: "running", startedAt: now, updatedAt: now },
          },
          { upsert: true, session, ignoreUndefined: true },
        );
      } else if (effectiveCommand.type === "fail" || effectiveCommand.type === "attention") {
        const failureExecution = createStageExecution({
          job: current,
          attempt,
          status: effectiveCommand.type === "attention" ? "blocked" : "failed",
          at: now,
          actorId: actor?.id,
          failure: {
            code: effectiveCommand.code,
            detail: effectiveCommand.detail,
            providerStarted: Boolean(previousExecution?.providerStartedAt),
            providerResponded: Boolean(previousExecution?.providerRequestId),
          },
        });
        const failureSeed = Object.fromEntries(
          Object.entries(failureExecution).filter(
            ([key]) =>
              ![
                "status",
                "failureCategory",
                "errorCode",
                "detail",
                "retryEligible",
                "failedAt",
                "updatedAt",
              ].includes(key),
          ),
        );
        await c.executions.updateOne(
          { productionId: current.id, stage: current.stage, attempt },
          {
            $setOnInsert: failureSeed,
            $set: {
              status:
                effectiveCommand.type === "attention" && failureExecution.status !== "uncertain"
                  ? "blocked"
                  : failureExecution.status,
              failureCategory: failureExecution.failureCategory,
              errorCode: effectiveCommand.code,
              detail: effectiveCommand.detail,
              retryEligible:
                effectiveCommand.type === "fail" &&
                effectiveCommand.retryable &&
                failureExecution.retryEligible,
              failedAt: now,
              updatedAt: now,
            },
          },
          { session, upsert: true },
        );
      } else if (command.type === "retry") {
        if (previousExecution)
          await c.executions.updateOne(
            { executionId: previousExecution.executionId },
            {
              $set: {
                resolvedAt: now,
                resolvedBy: command.actorId,
                resolutionNote: command.note,
                updatedAt: now,
              },
            },
            { session },
          );
        const queuedExecution = createStageExecution({
          job: next,
          attempt: attempt + 1,
          status: "queued",
          at: now,
          actorId: command.actorId,
        });
        queuedExecution.retryAfter = new Date(
          Date.now() + retryDelayMs(current.stage, attempt),
        ).toISOString();
        await c.executions.updateOne(
          { executionId: queuedExecution.executionId },
          { $setOnInsert: queuedExecution },
          { upsert: true, session, ignoreUndefined: true },
        );
      } else if (command.type === "recover_research") {
        const attemptNumber = (current.attempts.research ?? 0) + 1;
        const authorization = await c.researchRecoveries.findOne(
          { id: command.authorizationId, productionId: current.id, status: "authorized" },
          { session },
        );
        if (!authorization) throw new Error("RECOVERY_AUTHORIZATION_CONFLICT");
        const execution = createStageExecution({
          job: next,
          attempt: attemptNumber,
          status: "queued",
          at: now,
          actorId: command.actorId,
          executionClass: "authorized_recovery",
          recoveryAuthorizationId: authorization.id,
        });
        const queueJobId = `research-recovery-${authorization.id}`;
        execution.queueName = command.queueName;
        execution.queueJobId = queueJobId;
        const inserted = await c.executions.updateOne(
          { executionId: execution.executionId },
          { $setOnInsert: execution },
          { upsert: true, session, ignoreUndefined: true },
        );
        if (!inserted.upsertedCount) throw new Error("RECOVERY_ALREADY_QUEUED");
        const updated = await c.researchRecoveries.updateOne(
          { id: authorization.id, status: "authorized", version: authorization.version },
          {
            $set: {
              status: "queued",
              executionId: execution.executionId,
              attempt: attemptNumber,
              queueName: command.queueName,
              queueJobId,
              queuedAt: now,
              queuedBy: command.actorId,
              version: authorization.version + 1,
            },
          },
          { session },
        );
        if (!updated.modifiedCount) throw new Error("RECOVERY_AUTHORIZATION_CONFLICT");
        await c.researchRecoveryEvents.insertOne(
          {
            id: randomUUID(),
            authorizationId: authorization.id,
            productionId: current.id,
            action: "queued",
            actorId: command.actorId,
            reason: command.note,
            executionId: execution.executionId,
            at: now,
          },
          { session },
        );
      } else if (command.type === "cancel" || command.type === "acknowledge_cancel") {
        if (previousExecution)
          await c.executions.updateOne(
            { executionId: previousExecution.executionId },
            {
              $set: {
                status: "blocked",
                errorCode: "CANCELLED_BEFORE_PROVIDER",
                detail: "Cancellation was acknowledged before provider execution.",
                retryEligible: false,
                updatedAt: now,
              },
              $unset: { leaseOwnerToken: "", leaseExpiresAt: "" },
            },
            { session },
          );
      } else if (command.type === "refresh_sources" || command.type === "bind_story_revision") {
        await c.executions.updateMany(
          { productionId: current.id, status: "queued" },
          {
            $set: {
              status: "blocked",
              errorCode: "INPUTS_CHANGED",
              detail: "Stage inputs changed; this execution is outdated.",
              retryEligible: false,
              updatedAt: now,
            },
          },
          { session },
        );
        const queuedExecution = createStageExecution({
          job: next,
          attempt: 1,
          status: "queued",
          at: now,
          actorId: command.actorId,
        });
        await c.executions.updateOne(
          { executionId: queuedExecution.executionId },
          { $setOnInsert: queuedExecution },
          { upsert: true, session, ignoreUndefined: true },
        );
      }
      await options?.onTransition?.({ session, current, next });
      saved = next;
    });
  } finally {
    await session.endSession();
  }
  if (!saved) throw new Error("JOB_TRANSITION_FAILED");
  return saved;
}
