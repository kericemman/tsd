import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { Queue, Worker } from "bullmq";
import sharp from "sharp";
import { connectMongoDB } from "../src/lib/mongodb";
import { getRedis } from "../src/lib/redis";
import type { CandidateRecord, SourceRecord } from "../src/modules/collector/store";
import type { StaffActor } from "../src/modules/newsroom/policy";
import { defaultAutomationSettings } from "../src/modules/automation/settings";
import {
  beginEvidencePack,
  completeEvidencePack,
  updateEvidencePack,
} from "../src/modules/production/evidence-store";
import {
  completeMediaDiscovery,
  declineMediaCover,
  getMediaPack,
} from "../src/modules/production/media-store";
import { mediaPackHash, newMediaPack } from "../src/modules/production/media";
import {
  enqueueProductionDraft,
  getDraftPack,
  runProductionDraft,
} from "../src/modules/production/draft-agent";
import {
  completeVisual,
  createVisual,
  getVisualPack,
  reviewVisual,
  runVisualGeneration,
} from "../src/modules/production/visual-store";
import { visualReadiness } from "../src/modules/production/visual";
import {
  reconcileProductionQueues,
  enqueueProductionResearch,
  getProductionResearch,
  reconcileProductionResearchQueue,
  runProductionResearch,
} from "../src/modules/production/research-agent";
import {
  claimStageExecutionLease,
  heartbeatStageExecutionLease,
  releaseStageExecutionLease,
  acknowledgeProductionCancellation,
  getProductionJob,
  listStageExecutions,
  markStageExecutionCompletedFromArtifact,
  ensureProductionAutomationAllowed,
  getProductionPauseOverride,
  grantProductionPauseOverride,
  revokeProductionPauseOverride,
  selectProductionJob,
  setProductionPaused,
  setProductionStagePaused,
  requestProductionCancellation,
  transitionProductionJob,
  resolveProductionExecutionException,
} from "../src/modules/production/store";
import { retryProductionStage } from "../src/modules/production/retry-operation";
import {
  applyManagedExceptionAction,
  getManagedExceptionHistory,
} from "../src/modules/production/managed-exceptions";

loadEnvConfig(process.cwd());

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
  const databaseName = `tdag_a5_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const uri = new URL(process.env.MONGODB_URI);
  if (!["mongodb:", "mongodb+srv:"].includes(uri.protocol)) throw new Error("Invalid MongoDB URI");
  uri.pathname = `/${databaseName}`;
  process.env.MONGODB_URI = uri.toString();
  await connectMongoDB();
  let stagingRedis: ReturnType<typeof getRedis> | undefined;
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== databaseName)
    throw new Error("A5 probe database isolation failed");
  try {
    if (process.env.A5_LIVE_MODEL === "1")
      throw new Error("A5 workflow recovery verification uses mocked providers only");
    await db.collection("newsroomAutomationSettings").insertOne({
      id: "global",
      ...defaultAutomationSettings,
      automationEnabled: true,
      globalPaused: false,
      updatedBy: "a5-staging-fixture",
      updatedAt: new Date().toISOString(),
      version: 1,
    });
    const actor: StaffActor = {
      id: randomUUID(),
      name: "A5 staging editor",
      role: "super_admin",
      active: true,
    };
    const now = new Date().toISOString();
    const source: SourceRecord = {
      id: randomUUID(),
      name: "A5 official source",
      url: "https://example.org/feed",
      homepage: "https://example.org",
      type: "rss",
      region: "Kenya",
      topics: ["technology"],
      authority: "primary",
      intervalMinutes: 120,
      accessNotes: "Disposable fixture",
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
      canonicalUrl: "https://example.org/notice",
      title: "Official service launch",
      summary: "The service launched in Kenya on 9 October.",
      contentHash: "a5-v1",
      detectedAt: now,
      status: "new",
      sourceName: source.name,
      sourceAuthority: source.authority,
      region: source.region,
      topics: source.topics,
      verificationState: "unverified",
      mediaState: "unknown",
    };
    await db.collection<SourceRecord>("sources").insertOne(source);
    await db.collection<CandidateRecord>("storyCandidates").insertOne(candidate);
    const job = await selectProductionJob({ candidateId: candidate.id }, actor);
    await db
      .collection("newsroomAutomationSettings")
      .updateOne({ id: "global" }, { $set: { globalPaused: true } });
    await assert.rejects(
      grantProductionPauseOverride({
        productionId: job.id,
        reason: "Unauthorized grant must be denied.",
        actor: { ...actor, role: "editor" },
      }),
      /FORBIDDEN/,
    );
    let pauseOverride = await grantProductionPauseOverride({
      productionId: job.id,
      reason: "Allow one isolated research stage.",
      actor,
    });
    assert.deepEqual(pauseOverride.stages, ["evidence", "research"]);
    await assert.rejects(
      ensureProductionAutomationAllowed("unrelated-production", "research"),
      /AUTOMATION_PAUSED/,
    );
    await assert.rejects(ensureProductionAutomationAllowed(job.id, "draft"), /AUTOMATION_PAUSED/);
    await db
      .collection("storyProductionPauseOverrides")
      .updateOne(
        { id: "global" },
        { $set: { "active.expiresAt": new Date(Date.now() - 1_000).toISOString() } },
      );
    await assert.rejects(
      ensureProductionAutomationAllowed(job.id, "research"),
      /AUTOMATION_PAUSED/,
    );
    assert.equal(await getProductionPauseOverride(), null);
    pauseOverride = await grantProductionPauseOverride({
      productionId: job.id,
      reason: "Restore a fresh test override.",
      actor,
    });
    await revokeProductionPauseOverride({
      productionId: job.id,
      reason: "Verify revoked overrides are denied.",
      actor,
    });
    await assert.rejects(
      ensureProductionAutomationAllowed(job.id, "research"),
      /AUTOMATION_PAUSED/,
    );
    pauseOverride = await grantProductionPauseOverride({
      productionId: job.id,
      reason: "Allow the final mocked research run.",
      actor,
    });
    assert.equal(pauseOverride.productionId, job.id);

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
    assert.equal((await getProductionJob(job.id))?.stage, "research");
    let mockedProviderCalls = 0;
    const fixtureGenerator = async ({ evidence: pack }: { evidence: typeof evidence }) => {
      mockedProviderCalls += 1;
      const bound = {
        text: "The service launched in Kenya.",
        claimIds: [pack.claims[0].id],
        documentIds: [pack.documents[0].id],
      };
      return {
        value: {
          event: bound,
          timeline: [{ eventId: pack.timeline[0].id, significance: "Launch date" }],
          supportedFacts: [bound],
          contestedFacts: [],
          context: [],
          kenyaAfricaImpact: {
            status: "supported" as const,
            text: "The event happened in Kenya.",
            claimIds: bound.claimIds,
            documentIds: bound.documentIds,
          },
          previousCoverage: [],
          openQuestions: ["Who can use it?"],
          editorialAngle: bound,
          risks: ["Confirm the full announcement before drafting."],
        },
        model: "deterministic-fixture",
        promptVersion: "a5-staging",
        usage: { inputTokens: 0, outputTokens: 0 },
      };
    };
    await runProductionResearch("unrelated-production", actor.id, fixtureGenerator);
    assert.equal(mockedProviderCalls, 0, "a stale queue payload for another story must be ignored");
    await setProductionPaused({
      productionId: job.id,
      paused: true,
      reason: "Verify the per-production pause blocks stage start.",
      actor,
    });
    await assert.rejects(
      runProductionResearch(job.id, actor.id, fixtureGenerator),
      /PRODUCTION_PAUSED/,
    );
    await setProductionPaused({
      productionId: job.id,
      paused: false,
      reason: "Resume after verifying the pause gate.",
      actor,
    });
    await setProductionStagePaused({
      productionId: job.id,
      stage: "research",
      paused: true,
      reason: "Verify the stage pause prevents provider work.",
      actor,
    });
    await assert.rejects(runProductionResearch(job.id, actor.id, fixtureGenerator), /STAGE_PAUSED/);
    await setProductionStagePaused({
      productionId: job.id,
      stage: "research",
      paused: false,
      reason: "Resume after verifying the stage pause.",
      actor,
    });
    await assert.rejects(
      runProductionResearch(job.id, actor.id, async () => {
        throw new Error("NETWORK_INTERRUPTED");
      }),
      /NETWORK_INTERRUPTED/,
    );
    const failed = await getProductionJob(job.id);
    assert.equal(failed?.state, "failed");
    assert.equal(failed.issue?.code, "NETWORK_INTERRUPTED");
    const failedAttempt = (await listStageExecutions(job.id)).find(
      (item) => item.stage === "research" && item.attempt === 1,
    );
    assert.equal(failedAttempt?.status, "failed");
    assert.equal(failedAttempt?.retryEligible, true);
    assert.equal(await db.collection("storyResearchPacks").countDocuments({}), 0);
    if (process.env.A5_QUEUE_PROBE !== "1") {
      await transitionProductionJob({
        id: job.id,
        expectedVersion: failed.version,
        command: { type: "retry", actorId: actor.id, note: "Retry after invalid research output" },
        actor,
      });
    }
    if (process.env.A5_QUEUE_PROBE === "1") {
      const queueName = `tdag-a5-${databaseName.slice(8)}`;
      const redis = (stagingRedis = getRedis());
      const queue = new Queue(queueName, { connection: redis });
      let worker: Worker | undefined;
      try {
        await queue.waitUntilReady();
        assert.deepEqual(await enqueueProductionResearch(job.id, actor, queueName), {
          queued: true,
        });
        await db
          .collection("storyProductionPauseOverrides")
          .updateOne(
            { id: "global" },
            { $set: { "active.expiresAt": new Date(Date.now() - 1_000).toISOString() } },
          );
        await runProductionResearch(job.id, actor.id, fixtureGenerator);
        assert.equal(mockedProviderCalls, 0, "expired queued authorization must not run research");
        assert.equal((await getProductionJob(job.id))?.state, "queued");
        await db.collection("storyProductionPauseOverrides").updateOne(
          { id: "global" },
          {
            $set: {
              active: {
                ...pauseOverride,
                expiresAt: new Date(Date.now() + 60_000).toISOString(),
              },
            },
          },
        );
        const queuedExecution = (await listStageExecutions(job.id)).find(
          (item) => item.stage === "research" && item.status === "queued",
        );
        assert.ok(queuedExecution);
        const leaseInput = {
          productionId: job.id,
          stage: "research" as const,
          attempt: queuedExecution.attempt,
        };
        const ownerToken = await claimStageExecutionLease(leaseInput);
        assert.ok(ownerToken, "queued research execution should acquire a durable lease");
        assert.equal(await claimStageExecutionLease(leaseInput), null, "lease is exclusive");
        assert.equal(
          await heartbeatStageExecutionLease({ ...leaseInput, ownerToken }),
          true,
          "owner heartbeat should renew lease",
        );
        assert.equal(
          await releaseStageExecutionLease({ ...leaseInput, ownerToken }),
          true,
          "owner should release lease explicitly",
        );
        await queue.obliterate({ force: true });
        const reconciled = await reconcileProductionResearchQueue();
        assert.equal(reconciled.restored, 1, "missing safe research job should be restored once");
        worker = new Worker(
          queueName,
          async (queued) =>
            runProductionResearch(
              String(queued.data.jobId),
              String(queued.data.actorId),
              fixtureGenerator,
            ),
          { connection: redis, concurrency: 1 },
        );
        worker.on("failed", (_queued, error) =>
          process.stderr.write(`A5 worker failed: ${error.message}\n`),
        );
        worker.on("error", (error) => process.stderr.write(`A5 worker error: ${error.message}\n`));
        await worker.waitUntilReady();
        const deadline = Date.now() + 45_000;
        while (Date.now() < deadline) {
          const current = await getProductionJob(job.id);
          if (current?.stage !== "research" || !["queued", "running"].includes(current.state))
            break;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        const observed = await getProductionJob(job.id);
        const counts = await queue.getJobCounts();
        assert.ok(
          Date.now() < deadline,
          `Research queue did not complete within 45 seconds (stage=${observed?.stage}, state=${observed?.state}, issue=${observed?.issue?.code ?? "none"}, waiting=${counts.waiting}, active=${counts.active}, delayed=${counts.delayed})`,
        );
      } finally {
        await worker?.close();
        await queue.obliterate({ force: true });
        await queue.close();
      }
    } else {
      await runProductionResearch(job.id, actor.id, fixtureGenerator);
    }
    const saved = await getProductionResearch(job.id);
    const advanced = await getProductionJob(job.id);
    assert.equal(saved?.status, "advisory_unverified");
    assert.equal(saved?.evidencePackId, evidence.id);
    assert.equal(advanced?.stage, "media_discovery");
    assert.equal(
      advanced?.outputs.find((item) => item.stage === "research")?.artifactRef,
      `research-pack:${saved?.id}`,
    );
    assert.equal(await db.collection("storyResearchPacks").countDocuments({}), 1);
    assert.equal(await db.collection("articles").countDocuments({}), 0);
    assert.equal(mockedProviderCalls, 1, "the authorized mocked research provider runs once");
    assert.equal(
      (await db.collection("newsroomAutomationSettings").findOne({ id: "global" }))?.globalPaused,
      true,
      "global automation remains paused through the authorized research run",
    );
    await assert.rejects(ensureProductionAutomationAllowed(job.id, "draft"), /AUTOMATION_PAUSED/);
    await runProductionResearch(job.id, actor.id, fixtureGenerator);
    assert.equal(mockedProviderCalls, 1, "a stale retry must not produce duplicate research");
    assert.equal(await db.collection("storyResearchPacks").countDocuments({}), 1);
    await revokeProductionPauseOverride({
      productionId: job.id,
      reason: "Close the isolated research permission after success.",
      actor,
    });
    await db
      .collection("newsroomAutomationSettings")
      .updateOne({ id: "global" }, { $set: { globalPaused: false } });
    const attempts = await listStageExecutions(job.id);
    assert.deepEqual(
      attempts.filter((item) => item.stage === "research").map((item) => item.status),
      ["failed", "completed"],
    );
    assert.equal(attempts.filter((item) => item.stage === "evidence").length, 1);

    const mediaSeed = newMediaPack(job.id, job.sourceFingerprint);
    await db.collection("storyMediaPacks").insertOne(mediaSeed);
    await declineMediaCover(
      job.id,
      actor,
      "No image has documented publication permission for this fixture.",
    );
    const readyMedia = await completeMediaDiscovery(job.id, actor);
    const visualQueueName = `tdag-a5-visual-${databaseName.slice(8)}`;
    const visualQueue = new Queue(visualQueueName, { connection: stagingRedis! });
    async function releaseVisualRetryBackoff(): Promise<void> {
      const delayed = await visualQueue.getJobs(["delayed"]);
      await Promise.all(delayed.map((queued) => queued.changeDelay(0)));
    }
    let visualWorker: Worker | undefined;
    const mockObjects = new Map<string, Buffer>();
    const visualBytes = await sharp({
      create: { width: 6, height: 4, channels: 3, background: { r: 24, g: 52, b: 64 } },
    })
      .png()
      .toBuffer();
    const mockedObjectStorage: NonNullable<Parameters<typeof runVisualGeneration>[3]> = {
      environment: "development" as const,
      privateBucket: "tsd-private-media-dev",
      put: async ({ key, body }) => {
        mockObjects.set(key, Buffer.from(body));
        return { bucket: "tsd-private-media-dev" };
      },
      verify: async ({ key, sizeBytes }) => {
        const saved = mockObjects.get(key);
        assert.ok(saved, "mock private object should exist before verification");
        assert.equal(saved.length, sizeBytes);
      },
    };
    try {
      await visualQueue.waitUntilReady();
      const pendingVisual = await createVisual(
        job.id,
        actor,
        "Abstract geometry representing a new public digital service launch.",
        visualQueueName,
      );
      assert.equal(pendingVisual.status, "generating");
      const firstVisualExecution = (await listStageExecutions(job.id)).find(
        (item) => item.stage === "visual_creation" && ["queued", "running"].includes(item.status),
      );
      assert.ok(firstVisualExecution?.queueJobId);
      let interruptionWorker: Worker | undefined;
      let leaseClaimed = false;
      try {
        const worker = new Worker(
          visualQueueName,
          async (): Promise<void> => {
            const ownerToken = await claimStageExecutionLease({
              productionId: job.id,
              stage: "visual_creation",
              attempt: firstVisualExecution.attempt,
            });
            assert.ok(ownerToken, "interrupted visual worker should hold its lease");
            leaseClaimed = true;
            throw new Error("A5_SIMULATED_WORKER_EXIT_BEFORE_PROVIDER");
          },
          { connection: stagingRedis!, concurrency: 1, lockDuration: 30_000 },
        );
        interruptionWorker = worker;
        await worker.waitUntilReady();
        const interruptedQueueJob = await visualQueue.getJob(firstVisualExecution.queueJobId);
        assert.ok(interruptedQueueJob);
        const interruptionDeadline = Date.now() + 15_000;
        let interruptionState = await interruptedQueueJob.getState();
        while (Date.now() < interruptionDeadline && !leaseClaimed) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          interruptionState = await interruptedQueueJob.getState();
        }
        assert.ok(leaseClaimed, `Worker did not claim lease; queue state: ${interruptionState}`);
        const persisted = (await listStageExecutions(job.id)).find(
          (item) => item.executionId === firstVisualExecution.executionId,
        );
        assert.equal(persisted?.status, "running");
        assert.equal(persisted?.providerStartedAt, undefined);
      } finally {
        await interruptionWorker?.close();
      }
      await visualQueue.obliterate({ force: true });
      await db
        .collection("storyProductionExecutions")
        .updateOne(
          { executionId: firstVisualExecution.executionId },
          { $set: { leaseExpiresAt: new Date(0).toISOString() } },
        );
      const interruptionRecovery = await reconcileProductionQueues();
      assert.equal(interruptionRecovery.escalated, 1);
      const interruptedJob = await getProductionJob(job.id);
      assert.equal(interruptedJob?.issue?.code, "WORKER_INTERRUPTED");
      const interruptedExecution = (await listStageExecutions(job.id)).find(
        (item) => item.executionId === firstVisualExecution.executionId,
      );
      assert.equal(interruptedExecution?.status, "blocked");
      assert.equal(interruptedExecution?.providerStartedAt, undefined);
      await retryProductionStage({
        productionId: job.id,
        stage: "visual_creation",
        executionId: firstVisualExecution.executionId,
        actor,
        queueName: visualQueueName,
      });
      await releaseVisualRetryBackoff();
      let uncertainWorker: Worker | undefined;
      let providerCalls = 0;
      try {
        uncertainWorker = new Worker(
          visualQueueName,
          async (queued) =>
            runVisualGeneration(
              String(queued.data.jobId),
              String(queued.data.actorId),
              async (input) => {
                providerCalls += 1;
                await input.onProviderStart?.();
                throw new Error("PROVIDER_TIMEOUT");
              },
              mockedObjectStorage,
              typeof queued.data.authorizationId === "string"
                ? queued.data.authorizationId
                : undefined,
            ),
          { connection: stagingRedis!, concurrency: 1, lockDuration: 30_000 },
        );
        uncertainWorker.on("failed", () => undefined);
        await uncertainWorker.waitUntilReady();
        const uncertainDeadline = Date.now() + 20_000;
        let uncertainPack = await getVisualPack(job.id);
        while (Date.now() < uncertainDeadline && uncertainPack?.status !== "failed") {
          await new Promise((resolve) => setTimeout(resolve, 100));
          uncertainPack = await getVisualPack(job.id);
        }
        assert.equal(uncertainPack?.status, "failed");
      } finally {
        await uncertainWorker?.close();
      }
      assert.equal(providerCalls, 1);
      const uncertainExecution = (await listStageExecutions(job.id)).find(
        (item) => item.stage === "visual_creation" && item.status === "uncertain",
      );
      assert.ok(uncertainExecution?.providerStartedAt);
      assert.equal(uncertainExecution?.retryEligible, false);
      await assert.rejects(
        retryProductionStage({
          productionId: job.id,
          stage: "visual_creation",
          executionId: uncertainExecution!.executionId,
          actor,
          queueName: visualQueueName,
        }),
        /PROVIDER_OUTCOME_UNCERTAIN/,
      );
      await resolveProductionExecutionException({
        productionId: job.id,
        executionId: uncertainExecution!.executionId,
        action: "confirm_not_executed",
        note: "Mock provider verification confirms the request did not complete.",
        actor,
      });
      await retryProductionStage({
        productionId: job.id,
        stage: "visual_creation",
        executionId: uncertainExecution!.executionId,
        actor,
        queueName: visualQueueName,
      });
      await releaseVisualRetryBackoff();
      visualWorker = new Worker(
        visualQueueName,
        async (queued) =>
          runVisualGeneration(
            String(queued.data.jobId),
            String(queued.data.actorId),
            async (input) => {
              await input.onProviderStart?.();
              await input.onProviderResponse?.("mock-visual-provider-request");
              return {
                bytes: visualBytes,
                model: "deterministic-mock-image-provider",
                promptVersion: "a5-visual-staging-v1",
              };
            },
            mockedObjectStorage,
            typeof queued.data.authorizationId === "string"
              ? queued.data.authorizationId
              : undefined,
          ),
        { connection: stagingRedis!, concurrency: 1, lockDuration: 30_000 },
      );
      visualWorker.on("failed", (_queued, error) =>
        process.stderr.write(`A5 visual worker failed: ${error.message}\n`),
      );
      visualWorker.on("error", (error) =>
        process.stderr.write(`A5 visual worker error: ${error.message}\n`),
      );
      await visualWorker.waitUntilReady();
      const visualDeadline = Date.now() + 30_000;
      let generatedVisual = await getVisualPack(job.id);
      while (
        Date.now() < visualDeadline &&
        generatedVisual?.status !== "pending_review" &&
        generatedVisual?.status !== "failed"
      ) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        generatedVisual = await getVisualPack(job.id);
      }
      assert.equal(generatedVisual?.status, "pending_review");
      assert.ok(generatedVisual.assetId);
      assert.equal(mockObjects.size, 1);
      const generatedAsset = await db
        .collection("mediaAssets")
        .findOne({ id: generatedVisual.assetId });
      assert.equal(generatedAsset?.uploadStatus, "uploaded");
      assert.equal(generatedAsset?.approvalStatus, "pending");
      assert.equal(generatedAsset?.visibility, "private");
      assert.equal(generatedAsset?.provider, "cloudflare_r2");
      assert.equal(generatedAsset?.aiGenerated, true);
      assert.equal(
        await db.collection("mediaAssets").countDocuments({ productionJobId: job.id }),
        1,
      );
      await assert.rejects(
        createVisual(
          job.id,
          actor,
          "A duplicate illustration must not be generated.",
          visualQueueName,
        ),
        /VISUAL_ALREADY_CREATED/,
      );
      assert.deepEqual(visualReadiness(generatedVisual), [
        "The illustration needs generated provenance and an editor's context review.",
      ]);
      const reviewedVisual = await reviewVisual(
        job.id,
        actor,
        true,
        "Approved as clearly labelled conceptual artwork with private media rights review recorded.",
      );
      assert.deepEqual(visualReadiness(reviewedVisual), []);
      await completeVisual(job.id, actor);
      const visualCompleted = await getProductionJob(job.id);
      assert.equal(visualCompleted?.stage, "draft");
      const visualExecution = (await listStageExecutions(job.id)).find(
        (item) => item.stage === "visual_creation",
      );
      assert.ok(visualExecution);
      await db
        .collection("storyProductionExecutions")
        .updateOne({ executionId: visualExecution.executionId }, { $set: { status: "running" } });
      assert.equal(
        await markStageExecutionCompletedFromArtifact({
          executionId: visualExecution.executionId,
          productionId: job.id,
          outputRef: `visualPack:${reviewedVisual.id}`,
        }),
        true,
      );
      const recoveredExecution = await db
        .collection("storyProductionExecutions")
        .findOne({ executionId: visualExecution.executionId });
      assert.equal(recoveredExecution?.status, "completed");
    } finally {
      await visualWorker?.close();
      await visualQueue.obliterate({ force: true });
      await visualQueue.close();
    }
    assert.ok(readyMedia.status === "ready" && (await getMediaPack(job.id))?.status === "ready");

    const draftOutput = {
      headline: "Kenya service launch opens a new route",
      standfirst: "An official notice says the service has launched in Kenya.",
      type: "news" as const,
      category: "kenya" as const,
      sections: [
        {
          heading: null,
          text: "The service launched in Kenya.",
          factIndexes: [0],
        },
      ],
    };
    await assert.rejects(
      runProductionDraft(job.id, actor.id, async () => {
        throw new Error("NETWORK_INTERRUPTED");
      }),
      /NETWORK_INTERRUPTED/,
    );
    const failedDraft = await getProductionJob(job.id);
    assert.equal(failedDraft?.stage, "draft");
    assert.equal(failedDraft?.state, "failed");
    assert.equal(
      (await listStageExecutions(job.id)).find((item) => item.stage === "draft")?.retryEligible,
      true,
    );
    if (process.env.A5_QUEUE_PROBE === "1") {
      const draftQueueName = `tdag-a5-draft-${databaseName.slice(8)}`;
      const redis = stagingRedis!;
      const queue = new Queue(draftQueueName, { connection: redis });
      let worker: Worker | undefined;
      try {
        await queue.waitUntilReady();
        await enqueueProductionDraft(job.id, actor, draftQueueName);
        await queue.obliterate({ force: true });
        const reconciled = await reconcileProductionQueues();
        assert.ok(reconciled.restored >= 1, "missing safe draft queue job should be restored");
        worker = new Worker(
          draftQueueName,
          async (queued) =>
            runProductionDraft(
              String(queued.data.jobId),
              String(queued.data.actorId),
              async () => ({
                value: draftOutput,
                model: "deterministic-fixture",
                promptVersion: "a5-draft-staging",
              }),
            ),
          { connection: redis, concurrency: 1 },
        );
        worker.on("failed", (_queued, error) =>
          process.stderr.write(`A5 draft worker failed: ${error.message}\n`),
        );
        await worker.waitUntilReady();
        const deadline = Date.now() + 60_000;
        while (Date.now() < deadline) {
          const current = await getProductionJob(job.id);
          if (current?.stage !== "draft" || !["queued", "running"].includes(current.state)) break;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        const current = await getProductionJob(job.id);
        assert.ok(Date.now() < deadline, "draft recovery queue did not finish");
        assert.equal(current?.stage, "citation");
        assert.equal(current?.state, "queued");
      } finally {
        await worker?.close();
        await queue.obliterate({ force: true });
        await queue.close();
      }
    } else {
      await runProductionDraft(job.id, actor.id, async () => ({
        value: draftOutput,
        model: "deterministic-fixture",
        promptVersion: "a5-draft-staging",
      }));
    }
    const draftPack = await getDraftPack(job.id);
    assert.ok(draftPack);
    assert.equal(draftPack.output.headline, draftOutput.headline);
    assert.equal(await db.collection("articles").countDocuments({ status: "published" }), 0);
    const cancellation = await requestProductionCancellation({
      productionId: job.id,
      note: "Verify safe cancellation before the next provider operation.",
      actor,
    });
    assert.equal(cancellation.cancellationRequest?.status, "requested");
    assert.equal(await acknowledgeProductionCancellation(job.id, cancellation.stage), true);
    assert.equal((await getProductionJob(job.id))?.state, "cancelled");
    const assignedStaffId = randomUUID();
    const reassignedStaffId = randomUUID();
    await db.collection("staffUsers").insertMany([
      {
        id: assignedStaffId,
        name: "A5 assigned investigator",
        email: "a5-investigator@example.invalid",
        role: "researcher",
        active: true,
      },
      {
        id: reassignedStaffId,
        name: "A5 reassigned investigator",
        email: "a5-investigator-2@example.invalid",
        role: "researcher",
        active: true,
      },
    ]);
    const exceptionKey = randomUUID().replaceAll("-", "");
    const exceptionNow = new Date().toISOString();
    await db.collection("managedProductionExceptions").insertOne({
      key: exceptionKey,
      productionId: job.id,
      stage: "citation",
      executionId: randomUUID(),
      kind: "blocked",
      code: "A5_FIXTURE_BLOCKER",
      detail: "A5 disposable blocker for exception-management verification.",
      status: "open",
      artifactRefs: [],
      createdAt: exceptionNow,
      updatedAt: exceptionNow,
      version: 1,
    });
    await assert.rejects(
      applyManagedExceptionAction({
        key: exceptionKey,
        actor: { ...actor, role: "analyst" },
        action: { action: "note", reason: "Unauthorized role must not edit this record." },
      }),
      /FORBIDDEN/,
    );
    await applyManagedExceptionAction({
      key: exceptionKey,
      actor,
      action: { action: "assign", assigneeId: assignedStaffId },
    });
    await applyManagedExceptionAction({
      key: exceptionKey,
      actor,
      action: { action: "assign", assigneeId: reassignedStaffId },
    });
    await applyManagedExceptionAction({
      key: exceptionKey,
      actor,
      action: { action: "note", reason: "Checked the current citation and production records." },
    });
    await applyManagedExceptionAction({
      key: exceptionKey,
      actor,
      action: {
        action: "request_correction",
        reason: "Correct the stage reference to match the latest review packet.",
      },
    });
    await applyManagedExceptionAction({
      key: exceptionKey,
      actor,
      action: {
        action: "request_evidence",
        reason: "Attach the current citation audit and its supporting source passage.",
      },
    });
    await applyManagedExceptionAction({
      key: exceptionKey,
      actor,
      action: {
        action: "resolve",
        reason: "The corrected citation audit confirms the blocker is resolved.",
        artifactRefs: [`citationAudit:${randomUUID()}`],
      },
    });
    await applyManagedExceptionAction({
      key: exceptionKey,
      actor,
      action: { action: "reopen", reason: "A later review found the citation issue remains open." },
    });
    const managedHistory = await getManagedExceptionHistory(exceptionKey);
    assert.deepEqual(
      managedHistory.map((event) => event.action),
      ["assign", "reassign", "note", "request_correction", "request_evidence", "resolve", "reopen"],
    );
    assert.equal(managedHistory[1]?.previousAssigneeId, assignedStaffId);
    assert.equal(managedHistory[1]?.assigneeId, reassignedStaffId);
    assert.equal(managedHistory[5]?.previousStatus, "evidence_requested");
    assert.equal(managedHistory[5]?.artifactRefs.length, 1);
    assert.equal(managedHistory[6]?.updatedStatus, "reopened");
    process.stdout.write(
      `A5 staging probe passed (${process.env.A5_QUEUE_PROBE === "1" ? "isolated BullMQ workers" : "mocked providers"}): research, visual and draft queues; visual uncertainty and recovery; mocked object persistence; media approval; exception assignment, notes, requests, resolution, reopening and role denial; pause/lease/retry/cancellation; and no published article.\n`,
    );
  } finally {
    try {
      if (db.databaseName !== databaseName) throw new Error("Refusing to clean another database");
      await db.dropDatabase();
    } finally {
      await mongoose.disconnect();
      await stagingRedis?.quit().catch(() => undefined);
    }
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `A5 staging probe failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
