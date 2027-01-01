import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import { getRedis } from "@/lib/redis";
import type { StaffActor } from "@/modules/newsroom/policy";
import { getProductionJob, ensureProductionIndexes, transitionProductionJob } from "./store";
import { maxStageAttempts, stageExecutionId } from "./execution";
import { evidenceHash, evidencePackSchema, type EvidencePack } from "./evidence";
import { researchEvidenceIssues } from "./research-contract";
import { assertResearchHistoryEligible } from "./recovery-eligibility";
import type { ProductionJob } from "./workflow";
import {
  researchRecoveryAuthorizationSchema,
  researchRecoveryEventSchema,
  type ResearchRecoveryAuthorization,
  type ResearchRecoveryEvent,
} from "./recovery-contract";

const recoveryDurationMs = 15 * 60_000;
const recoveryQueueName = "production-research";

async function recoveryCollections() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  await ensureProductionIndexes();
  const authorizations = db.collection<ResearchRecoveryAuthorization>(
    "storyProductionResearchRecoveries",
  );
  const events = db.collection<ResearchRecoveryEvent>("storyProductionResearchRecoveryEvents");
  await Promise.all([
    authorizations.createIndex(
      { productionId: 1 },
      {
        unique: true,
        partialFilterExpression: { status: { $in: ["authorized", "queued", "consumed"] } },
      },
    ),
    events.createIndex({ id: 1 }, { unique: true }),
    events.createIndex({ productionId: 1, at: -1 }),
  ]);
  return {
    db,
    authorizations,
    events,
    jobs: db.collection<ProductionJob>("storyProductionJobs"),
    executions: db.collection("storyProductionExecutions"),
    controls: db.collection<{ paused?: boolean; pausedStages?: string[] }>(
      "storyProductionControls",
    ),
    evidence: db.collection<EvidencePack>("storyEvidencePacks"),
    research: db.collection("storyResearchPacks"),
    settings: db.collection("newsroomAutomationSettings"),
  };
}

function assertAdministrator(actor: StaffActor): void {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
}

function recoveryEvent(input: {
  authorizationId: string;
  productionId: string;
  action: ResearchRecoveryEvent["action"];
  actorId: string;
  reason: string;
  at: string;
  executionId?: string;
}): ResearchRecoveryEvent {
  return researchRecoveryEventSchema.parse({ id: randomUUID(), ...input });
}

function assertEvidenceMatches(
  authorization: ResearchRecoveryAuthorization,
  evidence: EvidencePack | null,
): asserts evidence is EvidencePack {
  if (
    !evidence ||
    evidence.status !== "ready" ||
    evidence.version !== authorization.evidenceRevision ||
    evidenceHash(evidence) !== authorization.evidenceHash ||
    researchEvidenceIssues(evidence).length > 0
  )
    throw new Error("RECOVERY_EVIDENCE_CHANGED");
}

async function validateEligibleProductionInSession(
  collections: Awaited<ReturnType<typeof recoveryCollections>>,
  session: Awaited<ReturnType<typeof mongoose.startSession>>,
  productionId: string,
): Promise<{ job: ProductionJob; evidence: EvidencePack }> {
  const jobRecord = await collections.jobs.findOne({ id: productionId }, { session });
  if (!jobRecord) throw new Error("NOT_FOUND");
  const job = jobRecord as ProductionJob;
  if (
    job.selectionMode !== "manual" ||
    job.stage !== "research" ||
    job.state !== "failed" ||
    (!job.issue?.retryable && job.issue?.code !== "INVALID_MODEL_OUTPUT")
  )
    throw new Error("RECOVERY_JOB_INELIGIBLE");
  if ((job.attempts?.research ?? 0) < maxStageAttempts("research"))
    throw new Error("RECOVERY_ATTEMPTS_NOT_EXHAUSTED");

  const settings = await collections.settings.findOne({ id: "global" }, { session });
  if (!settings?.globalPaused) throw new Error("RECOVERY_GLOBAL_PAUSE_REQUIRED");
  const control = await collections.controls.findOne({ productionId: job.id }, { session });
  if (control?.paused || control?.pausedStages?.includes("research"))
    throw new Error("PRODUCTION_PAUSED");

  const evidenceRecord = await collections.evidence.findOne(
    { jobId: job.id, sourceFingerprint: job.sourceFingerprint },
    { session },
  );
  const evidence = evidenceRecord ? evidencePackSchema.parse(evidenceRecord) : null;
  if (!evidence || evidence.status !== "ready" || researchEvidenceIssues(evidence).length)
    throw new Error("RECOVERY_EVIDENCE_NOT_READY");

  if (job.outputs.some((output) => output.stage === "research"))
    throw new Error("RECOVERY_ARTIFACT_EXISTS");
  if (
    await collections.research.findOne(
      { jobId: job.id, evidenceHash: evidenceHash(evidence) },
      { session },
    )
  )
    throw new Error("RECOVERY_ARTIFACT_EXISTS");

  if (
    await collections.executions.findOne(
      { productionId: job.id, status: { $in: ["queued", "running"] } },
      { session },
    )
  )
    throw new Error("RECOVERY_EXECUTION_ACTIVE");
  const researchExecutions = await collections.executions
    .find({ productionId: job.id, stage: "research" }, { session })
    .toArray();
  assertResearchHistoryEligible(
    researchExecutions as unknown as Parameters<typeof assertResearchHistoryEligible>[0],
  );

  return { job, evidence };
}

export async function getResearchRecoveryEligibility(productionId: string): Promise<{
  eligible: boolean;
  reason: string;
}> {
  const c = await recoveryCollections();
  const session = await mongoose.startSession();
  try {
    let reason = "Eligible for one-use research recovery.";
    let eligible = false;
    await session.withTransaction(async () => {
      try {
        await validateEligibleProductionInSession(c, session, productionId);
        eligible = true;
      } catch (error) {
        reason = error instanceof Error ? error.message : "RECOVERY_NOT_ELIGIBLE";
      }
    });
    return { eligible, reason };
  } finally {
    await session.endSession();
  }
}

export async function getResearchRecoveryAuthorization(
  productionId: string,
): Promise<ResearchRecoveryAuthorization | null> {
  const c = await recoveryCollections();
  const session = await mongoose.startSession();
  let result: ResearchRecoveryAuthorization | null = null;
  try {
    await session.withTransaction(async () => {
      const current = await c.authorizations.findOne(
        { productionId },
        { session, sort: { createdAt: -1 } },
      );
      if (!current) return;
      const authorization = researchRecoveryAuthorizationSchema.parse(current);
      if (
        ["authorized", "queued"].includes(authorization.status) &&
        Date.parse(authorization.expiresAt) <= Date.now()
      ) {
        const now = new Date().toISOString();
        const update = await c.authorizations.updateOne(
          { id: authorization.id, version: authorization.version, status: authorization.status },
          { $set: { status: "expired", version: authorization.version + 1 } },
          { session },
        );
        if (update.modifiedCount) {
          await c.events.insertOne(
            recoveryEvent({
              authorizationId: authorization.id,
              productionId,
              action: "expired",
              actorId: "system:expiry",
              reason: "The 15-minute recovery authorization expired.",
              executionId: authorization.executionId,
              at: now,
            }),
            { session },
          );
          result = researchRecoveryAuthorizationSchema.parse({
            ...authorization,
            status: "expired",
            version: authorization.version + 1,
          });
          return;
        }
      }
      result = authorization;
    });
  } finally {
    await session.endSession();
  }
  return result;
}

export async function listResearchRecoveryEvents(productionId: string) {
  const c = await recoveryCollections();
  const items = await c.events.find({ productionId }).sort({ at: -1 }).limit(20).toArray();
  return items.map((item) => researchRecoveryEventSchema.parse(item));
}

export async function authorizeResearchRecovery(input: {
  productionId: string;
  reason: string;
  actor: StaffActor;
}): Promise<ResearchRecoveryAuthorization> {
  assertAdministrator(input.actor);
  const reason = input.reason.trim();
  if (reason.length < 12 || reason.length > 500) throw new Error("RECOVERY_REASON_REQUIRED");
  const c = await recoveryCollections();
  const session = await mongoose.startSession();
  let result: ResearchRecoveryAuthorization | undefined;
  try {
    await session.withTransaction(async () => {
      const { job, evidence } = await validateEligibleProductionInSession(
        c,
        session,
        input.productionId,
      );
      const prior = await c.authorizations.findOne(
        { productionId: job.id },
        { session, sort: { createdAt: -1 } },
      );
      if (prior && ["authorized", "queued", "consumed"].includes(prior.status)) {
        if (prior.status === "authorized" && Date.parse(prior.expiresAt) <= Date.now()) {
          const now = new Date().toISOString();
          await c.authorizations.updateOne(
            { id: prior.id, version: prior.version, status: "authorized" },
            { $set: { status: "expired", version: prior.version + 1 } },
            { session },
          );
          await c.events.insertOne(
            recoveryEvent({
              authorizationId: prior.id,
              productionId: job.id,
              action: "expired",
              actorId: "system:expiry",
              reason: "The 15-minute recovery authorization expired before execution was queued.",
              at: now,
            }),
            { session },
          );
        } else {
          throw new Error(
            prior.status === "consumed" ? "RECOVERY_ALREADY_USED" : "RECOVERY_ALREADY_ACTIVE",
          );
        }
      }
      const now = new Date();
      const authorization = researchRecoveryAuthorizationSchema.parse({
        id: randomUUID(),
        productionId: job.id,
        stage: "research",
        evidenceRevision: evidence.version,
        evidenceHash: evidenceHash(evidence),
        authorizedBy: input.actor.id,
        reason,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + recoveryDurationMs).toISOString(),
        status: "authorized",
        version: 1,
      });
      await c.authorizations.insertOne(authorization, { session });
      await c.events.insertOne(
        recoveryEvent({
          authorizationId: authorization.id,
          productionId: job.id,
          action: "authorized",
          actorId: input.actor.id,
          reason,
          at: now.toISOString(),
        }),
        { session },
      );
      result = authorization;
    });
  } finally {
    await session.endSession();
  }
  if (!result) throw new Error("RECOVERY_AUTHORIZATION_FAILED");
  return result;
}

export async function revokeResearchRecovery(input: {
  productionId: string;
  authorizationId: string;
  reason: string;
  actor: StaffActor;
}): Promise<void> {
  assertAdministrator(input.actor);
  const reason = input.reason.trim();
  if (reason.length < 12 || reason.length > 500) throw new Error("RECOVERY_REASON_REQUIRED");
  const c = await recoveryCollections();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await c.authorizations.findOne(
        { id: input.authorizationId, productionId: input.productionId },
        { session },
      );
      if (!current || !["authorized", "queued"].includes(current.status))
        throw new Error("RECOVERY_REVOCATION_UNAVAILABLE");
      const now = new Date().toISOString();
      const result = await c.authorizations.updateOne(
        { id: current.id, version: current.version, status: current.status },
        {
          $set: {
            status: "revoked",
            revokedAt: now,
            revokedBy: input.actor.id,
            version: current.version + 1,
          },
        },
        { session },
      );
      if (!result.modifiedCount) throw new Error("RECOVERY_VERSION_CONFLICT");
      await c.events.insertOne(
        recoveryEvent({
          authorizationId: current.id,
          productionId: current.productionId,
          action: "revoked",
          actorId: input.actor.id,
          reason,
          executionId: current.executionId,
          at: now,
        }),
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
}

export async function markResearchRecoveryFailed(input: {
  productionId: string;
  authorizationId: string;
  executionId?: string;
  actorId: string;
  reason: string;
}): Promise<void> {
  const c = await recoveryCollections();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const authorization = await c.authorizations.findOne(
        {
          id: input.authorizationId,
          productionId: input.productionId,
          status: "consumed",
        },
        { session },
      );
      if (!authorization) return;
      if (input.executionId && authorization.executionId !== input.executionId)
        throw new Error("RECOVERY_EXECUTION_MISMATCH");
      const now = new Date().toISOString();
      const result = await c.authorizations.updateOne(
        { id: authorization.id, status: "consumed", version: authorization.version },
        { $set: { status: "failed", version: authorization.version + 1 } },
        { session },
      );
      if (!result.modifiedCount) return;
      await c.events.insertOne(
        recoveryEvent({
          authorizationId: authorization.id,
          productionId: authorization.productionId,
          action: "failed",
          actorId: input.actorId,
          reason: input.reason.slice(0, 500),
          executionId: authorization.executionId,
          at: now,
        }),
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
}

export async function assertResearchRecoveryAuthorization(input: {
  productionId: string;
  authorizationId: string;
  statuses: ResearchRecoveryAuthorization["status"][];
}): Promise<ResearchRecoveryAuthorization> {
  const c = await recoveryCollections();
  const [record, jobRecord, evidenceRecord, settings] = await Promise.all([
    c.authorizations.findOne({ id: input.authorizationId, productionId: input.productionId }),
    c.jobs.findOne({ id: input.productionId }),
    c.evidence.findOne({ jobId: input.productionId }),
    c.settings.findOne({ id: "global" }),
  ]);
  if (!record || !input.statuses.includes(record.status))
    throw new Error("RECOVERY_AUTHORIZATION_UNAVAILABLE");
  const authorization = researchRecoveryAuthorizationSchema.parse(record);
  if (Date.parse(authorization.expiresAt) <= Date.now())
    throw new Error("RECOVERY_AUTHORIZATION_EXPIRED");
  if (!settings?.globalPaused) throw new Error("RECOVERY_GLOBAL_PAUSE_REQUIRED");
  if (!jobRecord || jobRecord.stage !== "research" || jobRecord.selectionMode !== "manual")
    throw new Error("RECOVERY_JOB_UNAVAILABLE");
  const evidence = evidenceRecord ? evidencePackSchema.parse(evidenceRecord) : null;
  assertEvidenceMatches(authorization, evidence);
  return authorization;
}

export async function queueResearchRecovery(input: {
  productionId: string;
  authorizationId: string;
  actor: StaffActor;
  queueName?: string;
}): Promise<{ queued: boolean; authorization: ResearchRecoveryAuthorization }> {
  assertAdministrator(input.actor);
  const currentAuthorization = await getResearchRecoveryAuthorization(input.productionId);
  if (!currentAuthorization || currentAuthorization.id !== input.authorizationId)
    throw new Error("RECOVERY_AUTHORIZATION_UNAVAILABLE");
  if (currentAuthorization.status === "consumed") throw new Error("RECOVERY_ALREADY_USED");
  if (currentAuthorization.status === "revoked" || currentAuthorization.status === "expired")
    throw new Error("RECOVERY_AUTHORIZATION_UNAVAILABLE");

  let authorization = currentAuthorization;
  if (authorization.status === "authorized") {
    const job = await getProductionJob(input.productionId);
    if (!job) throw new Error("NOT_FOUND");
    const queueJobId = `research-recovery-${authorization.id}`;
    await transitionProductionJob({
      id: job.id,
      expectedVersion: job.version,
      command: {
        type: "recover_research",
        actorId: input.actor.id,
        note: `Authorized exceptional research attempt ${(job.attempts.research ?? 0) + 1}.`,
        authorizationId: authorization.id,
        queueName: input.queueName ?? recoveryQueueName,
        queueJobId,
      },
      actor: input.actor,
    });
    authorization = (await getResearchRecoveryAuthorization(input.productionId))!;
  }
  if (
    authorization.status !== "queued" ||
    !authorization.queueJobId ||
    !authorization.executionId ||
    !authorization.attempt
  )
    throw new Error("RECOVERY_AUTHORIZATION_UNAVAILABLE");
  if (Date.parse(authorization.expiresAt) <= Date.now())
    throw new Error("RECOVERY_AUTHORIZATION_EXPIRED");

  const queue = new Queue(authorization.queueName ?? recoveryQueueName, { connection: getRedis() });
  try {
    await queue.add(
      "research",
      {
        jobId: input.productionId,
        actorId: authorization.queuedBy ?? input.actor.id,
        recoveryAuthorizationId: authorization.id,
      },
      {
        jobId: authorization.queueJobId,
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  } finally {
    await queue.close();
  }
  return { queued: true, authorization };
}
