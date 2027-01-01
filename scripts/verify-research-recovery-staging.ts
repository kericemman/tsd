import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { Queue, Worker } from "bullmq";
import { connectMongoDB } from "../src/lib/mongodb";
import { getRedis } from "../src/lib/redis";
import { defaultAutomationSettings } from "../src/modules/automation/settings";
import type { CandidateRecord, SourceRecord } from "../src/modules/collector/store";
import type { StaffActor } from "../src/modules/newsroom/policy";
import {
  beginEvidencePack,
  completeEvidencePack,
  updateEvidencePack,
} from "../src/modules/production/evidence-store";
import { createStageExecution } from "../src/modules/production/execution";
import { evidenceHash } from "../src/modules/production/evidence";
import {
  authorizeResearchRecovery,
  getResearchRecoveryAuthorization,
  queueResearchRecovery,
  revokeResearchRecovery,
} from "../src/modules/production/research-recovery";
import {
  getProductionJob,
  listStageExecutions,
  selectProductionJob,
  transitionProductionJob,
} from "../src/modules/production/store";
import { runProductionResearch } from "../src/modules/production/research-agent";
import type { EvidencePack } from "../src/modules/production/evidence";

loadEnvConfig(process.cwd());

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
  const databaseName = `tsd_recovery_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const uri = new URL(process.env.MONGODB_URI);
  if (!["mongodb:", "mongodb+srv:"].includes(uri.protocol)) throw new Error("Invalid MongoDB URI");
  uri.pathname = `/${databaseName}`;
  process.env.MONGODB_URI = uri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== databaseName)
    throw new Error("Recovery probe database isolation failed");
  const queueName = `tsd-recovery-${databaseName.slice(-12)}`;
  const redis = getRedis();
  const queue = new Queue(queueName, { connection: redis });
  let worker: Worker | undefined;
  try {
    const actor: StaffActor = {
      id: randomUUID(),
      name: "Recovery staging owner",
      role: "super_admin",
      active: true,
    };
    const now = new Date().toISOString();
    await db.collection("newsroomAutomationSettings").insertOne({
      id: "global",
      ...defaultAutomationSettings,
      globalPaused: false,
      updatedBy: actor.id,
      updatedAt: now,
      version: 1,
    });
    const source: SourceRecord = {
      id: randomUUID(),
      name: "Recovery fixture source",
      url: "https://example.org/feed",
      homepage: "https://example.org",
      type: "rss",
      region: "Kenya",
      topics: ["technology"],
      authority: "primary",
      intervalMinutes: 120,
      accessNotes: "Disposable recovery verifier fixture",
      status: "active",
      approvedBy: actor.id,
      createdAt: now,
      updatedAt: now,
      failureCount: 0,
    };
    const candidate: CandidateRecord = {
      id: randomUUID(),
      sourceId: source.id,
      externalId: randomUUID(),
      canonicalUrl: "https://example.org/launch",
      title: "Official technology service launches",
      summary: "The service launched in Kenya on 22 December.",
      contentHash: "recovery-fixture-v1",
      detectedAt: now,
      status: "new",
      sourceName: source.name,
      sourceAuthority: "primary",
      region: "Kenya",
      topics: ["technology"],
      verificationState: "unverified",
      mediaState: "unknown",
    };
    await db.collection<SourceRecord>("sources").insertOne(source);
    await db.collection<CandidateRecord>("storyCandidates").insertOne(candidate);
    const job = await selectProductionJob({ candidateId: candidate.id }, actor);
    let evidence = await beginEvidencePack(job.id, actor);
    const feedId = evidence.documents[0].id;
    evidence = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: evidence.version,
      actor,
      action: {
        type: "add_document",
        url: candidate.canonicalUrl,
        title: candidate.title,
        publisher: source.name,
        authority: "primary",
        excerpt: candidate.summary,
        locator: "Official announcement paragraph 1",
      },
    });
    evidence = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: evidence.version,
      actor,
      action: { type: "remove_document", documentId: feedId },
    });
    evidence = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: evidence.version,
      actor,
      action: { type: "add_claim", text: "The service launched in Kenya.", important: true },
    });
    evidence = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: evidence.version,
      actor,
      action: {
        type: "link_claim",
        claimId: evidence.claims[0].id,
        documentId: evidence.documents[0].id,
        relation: "supports",
        passage: "launched in Kenya",
        locator: "Official announcement paragraph 1",
      },
    });
    evidence = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: evidence.version,
      actor,
      action: {
        type: "add_timeline",
        at: now,
        precision: "day",
        description: "The service launched",
        documentIds: [evidence.documents[0].id],
      },
    });
    evidence = await completeEvidencePack({
      jobId: job.id,
      expectedVersion: evidence.version,
      actor,
    });
    await db
      .collection("newsroomAutomationSettings")
      .updateOne({ id: "global" }, { $set: { globalPaused: true } });
    const current = (await getProductionJob(job.id))!;
    const failedJob = {
      ...current,
      stage: "research" as const,
      state: "failed" as const,
      version: current.version + 1,
      attempts: { ...current.attempts, research: 3 },
      issue: {
        code: "NETWORK_INTERRUPTED",
        detail: "Worker stopped before provider request.",
        retryable: true,
        at: now,
      },
    };
    await db.collection("storyProductionJobs").updateOne({ id: job.id }, { $set: failedJob });
    for (const attempt of [1, 2, 3]) {
      const execution = createStageExecution({
        job: failedJob,
        attempt,
        status: "failed",
        at: now,
        actorId: actor.id,
        failure: {
          code: "NETWORK_INTERRUPTED",
          detail: "Worker stopped before provider request.",
        },
      });
      await db
        .collection("storyProductionExecutions")
        .updateOne({ executionId: execution.executionId }, { $set: execution }, { upsert: true });
    }
    const attemptThree = (await listStageExecutions(job.id)).find(
      (item) => item.stage === "research" && item.attempt === 3,
    )!;
    await db
      .collection("storyProductionExecutions")
      .updateOne(
        { executionId: attemptThree.executionId },
        { $set: { status: "uncertain", providerStartedAt: now } },
      );
    await assert.rejects(
      authorizeResearchRecovery({
        productionId: job.id,
        reason: "Unresolved provider outcome must block recovery.",
        actor,
      }),
      /RECOVERY_PROVIDER_OUTCOME_UNCERTAIN/,
    );
    await db
      .collection("storyProductionExecutions")
      .updateOne(
        { executionId: attemptThree.executionId },
        { $set: { status: "failed" }, $unset: { providerStartedAt: "" } },
      );
    const activeExecution = createStageExecution({
      job: failedJob,
      attempt: 4,
      status: "queued",
      at: now,
      actorId: actor.id,
    });
    await db.collection("storyProductionExecutions").insertOne(activeExecution);
    await assert.rejects(
      authorizeResearchRecovery({
        productionId: job.id,
        reason: "An active execution must block recovery.",
        actor,
      }),
      /RECOVERY_EXECUTION_ACTIVE/,
    );
    await db
      .collection("storyProductionExecutions")
      .deleteOne({ executionId: activeExecution.executionId });
    await db
      .collection("storyResearchPacks")
      .insertOne({ id: randomUUID(), jobId: job.id, evidenceHash: evidenceHash(evidence) });
    await assert.rejects(
      authorizeResearchRecovery({
        productionId: job.id,
        reason: "An existing research artifact must block recovery.",
        actor,
      }),
      /RECOVERY_ARTIFACT_EXISTS/,
    );
    await db.collection("storyResearchPacks").deleteMany({ jobId: job.id });
    await assert.rejects(
      transitionProductionJob({
        id: job.id,
        expectedVersion: failedJob.version,
        command: { type: "retry", actorId: actor.id, note: "Normal retry must remain capped." },
        actor,
      }),
      /MAX_STAGE_ATTEMPTS/,
    );
    const editor = { ...actor, role: "editor" as const };
    await assert.rejects(
      authorizeResearchRecovery({
        productionId: job.id,
        reason: "Unauthorized role must fail.",
        actor: editor,
      }),
      /FORBIDDEN/,
    );
    const expiredAttempt = await authorizeResearchRecovery({
      productionId: job.id,
      reason: "Check expiration before any recovery execution is queued.",
      actor,
    });
    assert.equal(
      (await getProductionJob(job.id))?.state,
      "failed",
      "authorization alone does not queue or execute work",
    );
    assert.equal(
      (await listStageExecutions(job.id)).filter((item) => item.stage === "research").length,
      3,
      "authorization preserves historical research attempts",
    );
    await assert.rejects(
      queueResearchRecovery({
        productionId: randomUUID(),
        authorizationId: expiredAttempt.id,
        actor,
        queueName,
      }),
      /RECOVERY_AUTHORIZATION_UNAVAILABLE/,
    );
    await db
      .collection("storyProductionJobs")
      .updateOne({ id: job.id }, { $set: { stage: "draft" } });
    await assert.rejects(
      queueResearchRecovery({
        productionId: job.id,
        authorizationId: expiredAttempt.id,
        actor,
        queueName,
      }),
      /RECOVERY_JOB_INELIGIBLE/,
    );
    await db
      .collection("storyProductionJobs")
      .updateOne({ id: job.id }, { $set: { stage: "research" } });
    await db
      .collection("storyEvidencePacks")
      .updateOne({ jobId: job.id }, { $set: { version: evidence.version + 1 } });
    await assert.rejects(
      queueResearchRecovery({
        productionId: job.id,
        authorizationId: expiredAttempt.id,
        actor,
        queueName,
      }),
      /RECOVERY_EVIDENCE_CHANGED/,
    );
    await db.collection("storyEvidencePacks").replaceOne({ jobId: job.id }, evidence);
    await db
      .collection("storyProductionResearchRecoveries")
      .updateOne(
        { id: expiredAttempt.id },
        { $set: { expiresAt: new Date(Date.now() - 1_000).toISOString() } },
      );
    assert.equal((await getResearchRecoveryAuthorization(job.id))?.status, "expired");
    await assert.rejects(
      queueResearchRecovery({
        productionId: job.id,
        authorizationId: expiredAttempt.id,
        actor,
        queueName,
      }),
      /RECOVERY_AUTHORIZATION_UNAVAILABLE/,
    );
    const revokedAttempt = await authorizeResearchRecovery({
      productionId: job.id,
      reason: "Check explicit revocation before a separate attempt is queued.",
      actor,
    });
    await revokeResearchRecovery({
      productionId: job.id,
      authorizationId: revokedAttempt.id,
      reason: "Operator revoked this unused recovery authorization.",
      actor,
    });
    await assert.rejects(
      queueResearchRecovery({
        productionId: job.id,
        authorizationId: revokedAttempt.id,
        actor,
        queueName,
      }),
      /RECOVERY_AUTHORIZATION_UNAVAILABLE/,
    );
    const authorization = await authorizeResearchRecovery({
      productionId: job.id,
      reason: "Verified worker infrastructure recovery after three pre-provider failures.",
      actor,
    });
    let mockRequests = 0;
    const generate = async ({ evidence: pack }: { evidence: EvidencePack }) => {
      mockRequests += 1;
      const fact = {
        text: "The service launched in Kenya.",
        claimIds: [pack.claims[0].id],
        documentIds: [pack.documents[0].id],
      };
      return {
        value: {
          event: fact,
          timeline: [{ eventId: pack.timeline[0].id, significance: "Launch date" }],
          supportedFacts: [fact],
          contestedFacts: [],
          context: [],
          kenyaAfricaImpact: {
            status: "supported" as const,
            text: "The event happened in Kenya.",
            claimIds: fact.claimIds,
            documentIds: fact.documentIds,
          },
          previousCoverage: [],
          openQuestions: ["Who can use it?"],
          editorialAngle: fact,
          risks: ["Confirm the full announcement before drafting."],
        },
        model: "mocked-recovery-provider",
        promptVersion: "recovery-staging",
        usage: { inputTokens: 0, outputTokens: 0 },
      };
    };
    worker = new Worker(
      queueName,
      async (bullJob) =>
        runProductionResearch(
          String(bullJob.data.jobId),
          String(bullJob.data.actorId),
          generate,
          String(bullJob.data.recoveryAuthorizationId),
        ),
      { connection: redis, concurrency: 2 },
    );
    await worker.waitUntilReady();
    await worker.pause();
    const workerResult = new Promise<boolean>((resolve, reject) => {
      let completedCount = 0;
      let failedCount = 0;
      const timer = setTimeout(() => reject(new Error("Recovery worker timed out")), 30_000);
      worker!.on("completed", () => {
        completedCount += 1;
        if (completedCount + failedCount === 2) {
          clearTimeout(timer);
          resolve(completedCount === 1);
        }
      });
      worker!.on("failed", () => {
        failedCount += 1;
        if (completedCount + failedCount === 2) {
          clearTimeout(timer);
          resolve(completedCount === 1);
        }
      });
    });
    const submissions = await Promise.allSettled([
      queueResearchRecovery({
        productionId: job.id,
        authorizationId: authorization.id,
        actor,
        queueName,
      }),
      queueResearchRecovery({
        productionId: job.id,
        authorizationId: authorization.id,
        actor,
        queueName,
      }),
    ]);
    assert.ok(submissions.some((result) => result.status === "fulfilled"));
    assert.equal(
      (await queue.getJobCounts("waiting")).waiting,
      1,
      "duplicate submissions reserve one queue job",
    );
    await queue.add(
      "research",
      { jobId: job.id, actorId: actor.id, recoveryAuthorizationId: authorization.id },
      {
        jobId: "duplicate-" + authorization.id,
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
    worker.resume();
    const completed = await workerResult;
    assert.equal(completed, true);
    assert.equal(mockRequests, 1, "worker performs exactly one mocked provider operation");
    assert.equal((await getResearchRecoveryAuthorization(job.id))?.status, "consumed");
    assert.equal(
      (await listStageExecutions(job.id)).filter((item) => item.stage === "research").length,
      4,
    );
    assert.equal(
      (await listStageExecutions(job.id)).find((item) => item.attempt === 4)?.executionClass,
      "authorized_recovery",
    );
    assert.equal(
      (await db.collection("newsroomAutomationSettings").findOne({ id: "global" }))?.globalPaused,
      true,
    );
    assert.equal(await db.collection("articles").countDocuments({}), 0);
    await assert.rejects(
      queueResearchRecovery({
        productionId: job.id,
        authorizationId: authorization.id,
        actor,
        queueName,
      }),
      /RECOVERY_ALREADY_USED/,
    );
    await assert.rejects(
      runProductionResearch(job.id, actor.id, generate, authorization.id),
      /RECOVERY_AUTHORIZATION_UNAVAILABLE/,
    );
    assert.equal(mockRequests, 1, "consumed authorization cannot replay");
    await assert.rejects(
      revokeResearchRecovery({
        productionId: job.id,
        authorizationId: authorization.id,
        reason: "Consumed authorization cannot be revoked or reused.",
        actor,
      }),
      /RECOVERY_REVOCATION_UNAVAILABLE/,
    );
    process.stdout.write(
      "authorized research recovery staging verification passed; isolated DB: " +
        databaseName +
        "\n",
    );
  } finally {
    await worker?.close();
    await queue.obliterate({ force: true }).catch(() => undefined);
    await queue.close();
    await db.dropDatabase();
    await mongoose.disconnect();
    await redis.quit();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
