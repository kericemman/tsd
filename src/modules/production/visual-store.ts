import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { GridFSBucket } from "mongodb";
import { Queue } from "bullmq";
import mongoose from "mongoose";
import sharp from "sharp";
import { connectMongoDB } from "@/lib/mongodb";
import { getRedis } from "@/lib/redis";
import { ensureAutomationNotPaused, getAutomationSettings } from "@/modules/automation/store";
import { generateConceptualImage } from "@/modules/ai/gateway";
import {
  completeMediaUpload,
  createMediaAsset,
  failMediaUpload,
  getMediaAsset,
  reviewMediaAsset,
} from "@/modules/media/store";
import { mediaAssetSchema, mediaObjectKey } from "@/modules/media/contracts";
import {
  putPrivateObject,
  readPrivateObject,
  verifyPrivateObject,
} from "@/modules/media/r2-storage";
import { resolveR2Configuration } from "@/modules/media/storage-config";
import type { StaffActor } from "@/modules/newsroom/policy";
import { getProductionResearch } from "./research-agent";
import {
  annotateStageExecution,
  getCurrentStageExecution,
  getProductionControl,
  getProductionJob,
  ensureProductionStageNotPaused,
  acknowledgeProductionCancellation,
  transitionProductionJob,
  listStageExecutions,
} from "./store";
import { stageInputHash } from "./workflow";
import { withStageExecutionLease } from "./execution-lease";
import {
  newVisualPack,
  visualPackHash,
  visualPackSchema,
  visualPrompt,
  visualReadiness,
  type VisualPack,
} from "./visual";

async function storage() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const packs = db.collection<VisualPack>("storyVisualPacks");
  await packs.createIndex({ jobId: 1 }, { unique: true });
  return { packs, bucket: new GridFSBucket(db, { bucketName: "storyVisualAssets" }) };
}

const visualQueues = new Map<string, Queue>();
function queue(name = "production-visual"): Queue {
  let instance = visualQueues.get(name);
  if (!instance) {
    instance = new Queue(name, { connection: getRedis() });
    visualQueues.set(name, instance);
  }
  return instance;
}

function editor(actor: StaffActor) {
  if (!actor.active || !["super_admin", "editor"].includes(actor.role))
    throw new Error("FORBIDDEN");
}

async function context(jobId: string, allowRunning = false) {
  const job = await getProductionJob(jobId);
  if (
    !job ||
    job.stage !== "visual_creation" ||
    (job.state !== "queued" && !(allowRunning && job.state === "running"))
  )
    throw new Error("VISUAL_STAGE_UNAVAILABLE");
  const media = job.outputs.find((output) => output.stage === "media_discovery");
  if (!media) throw new Error("MEDIA_NOT_READY");
  return { job, media };
}

export async function getVisualPack(jobId: string): Promise<VisualPack | null> {
  const record = await (await storage()).packs.findOne({ jobId });
  return record ? visualPackSchema.parse(record) : null;
}

export async function reuseApprovedRevisionVisual(jobId: string): Promise<void> {
  const { job, media } = await context(jobId);
  const pack = await getVisualPack(jobId);
  if (
    !job.revisionRequests?.length ||
    !pack ||
    visualReadiness(pack).length ||
    pack.sourceFingerprint !== job.sourceFingerprint
  )
    return;
  if (pack.mediaOutputHash !== media.outputHash) {
    const db = mongoose.connection.db!;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await db.collection("storyVisualRevisionHistory").insertOne(
          {
            jobId,
            revisionRequestId: job.revisionRequests!.at(-1)!.id,
            snapshot: pack,
            at: new Date().toISOString(),
          },
          { session },
        );
        const next = visualPackSchema.parse({
          ...pack,
          mediaOutputHash: media.outputHash,
          version: pack.version + 1,
          updatedAt: new Date().toISOString(),
        });
        const result = await db
          .collection("storyVisualPacks")
          .replaceOne({ jobId, version: pack.version }, next, { session });
        if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
      });
    } finally {
      await session.endSession();
    }
  }
  const actorId = pack.reviewedBy;
  if (!actorId) return;
  const actor = await (await import("@/modules/newsroom/store")).getStaffById(actorId);
  if (actor && ["editor", "super_admin"].includes(actor.role)) await completeVisual(jobId, actor);
}

export async function skipVisual(
  jobId: string,
  actor: StaffActor,
  rationale: string,
): Promise<VisualPack> {
  editor(actor);
  const { job, media } = await context(jobId);
  if (rationale.trim().length < 10) throw new Error("VISUAL_RATIONALE_REQUIRED");
  const existing = await getVisualPack(jobId);
  if (existing?.status === "generating" || existing?.status === "pending_review")
    throw new Error("VISUAL_REVIEW_REQUIRED");
  const next = visualPackSchema.parse({
    ...(existing ?? newVisualPack(jobId, job.sourceFingerprint, media.outputHash)),
    version: (existing?.version ?? 0) + 1,
    sourceFingerprint: job.sourceFingerprint,
    mediaOutputHash: media.outputHash,
    status: "ready",
    decision: "not_needed",
    rationale: rationale.trim(),
    concept: undefined,
    prompt: undefined,
    promptVersion: undefined,
    authorization: undefined,
    model: undefined,
    assetId: undefined,
    mimeType: undefined,
    byteCount: undefined,
    label: undefined,
    generatedAt: undefined,
    reviewNote: undefined,
    errorCode: undefined,
    reviewedBy: actor.id,
    reviewedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const { packs } = await storage();
  const result = existing
    ? await packs.replaceOne({ jobId, version: existing.version }, next, { ignoreUndefined: true })
    : await packs.updateOne(
        { jobId: { $eq: jobId }, version: { $exists: false } },
        { $setOnInsert: next },
        { upsert: true, ignoreUndefined: true },
      );
  if (existing && !result.matchedCount) throw new Error("VERSION_CONFLICT");
  return next;
}

export async function createVisual(
  jobId: string,
  actor: StaffActor,
  concept: string,
  queueName = "production-visual",
): Promise<VisualPack> {
  editor(actor);
  let job = await getProductionJob(jobId);
  if (!job || job.stage !== "visual_creation") throw new Error("VISUAL_STAGE_UNAVAILABLE");
  if ((await getProductionControl(job.id)).paused) throw new Error("PRODUCTION_PAUSED");
  await ensureProductionStageNotPaused(job.id, "visual_creation");
  if (job.state === "failed" && job.issue?.retryable)
    job = await transitionProductionJob({
      id: job.id,
      expectedVersion: job.version,
      command: {
        type: "retry",
        actorId: actor.id,
        note: "Retry visual generation after queue or infrastructure recovery",
      },
      actor,
    });
  const { media } = await context(jobId, true);
  const research = await getProductionResearch(jobId);
  if (!research) throw new Error("RESEARCH_NOT_READY");
  const prompt = visualPrompt(research, concept);
  const existing = await getVisualPack(jobId);
  if (existing && existing.status !== "failed" && existing.status !== "planning") {
    const executions = await listStageExecutions(jobId);
    const current = await getCurrentStageExecution(jobId, "visual_creation");
    const explicitlyRecovered =
      existing.status === "generating" &&
      Boolean(
        current &&
        executions.some(
          (execution) =>
            execution.stage === "visual_creation" &&
            execution.attempt < current.attempt &&
            ((execution.errorCode === "WORKER_INTERRUPTED" && !execution.providerStartedAt) ||
              (execution.resolvedAt && execution.retryEligible)),
        ),
      );
    if (!explicitlyRecovered) throw new Error("VISUAL_ALREADY_CREATED");
  }
  const base = existing ?? newVisualPack(jobId, job.sourceFingerprint, media.outputHash);
  const pending = visualPackSchema.parse({
    ...base,
    version: base.version + 1,
    status: "generating",
    decision: "conceptual_illustration",
    concept: concept.trim(),
    prompt,
    promptVersion: "conceptual-visual-v1",
    authorization: {
      id: randomUUID(),
      actorId: actor.id,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    },
    errorCode: undefined,
    updatedAt: new Date().toISOString(),
  });
  const { packs } = await storage();
  const locked = existing
    ? await packs.replaceOne({ jobId, version: existing.version }, pending, {
        ignoreUndefined: true,
      })
    : await packs.updateOne(
        { jobId: { $eq: jobId }, version: { $exists: false } },
        { $setOnInsert: pending },
        { upsert: true, ignoreUndefined: true },
      );
  if (existing && !locked.matchedCount) throw new Error("VERSION_CONFLICT");
  try {
    const needsStart = job.state === "queued";
    if (needsStart)
      job = await transitionProductionJob({
        id: job.id,
        expectedVersion: job.version,
        command: { type: "start" },
        actor,
      });
    const currentExecution = await getCurrentStageExecution(job.id, "visual_creation");
    const attempt = currentExecution?.attempt ?? (job.attempts.visual_creation ?? 0) + 1;
    const queueId = `visual-${jobId}-${pending.version}`;
    await annotateStageExecution({
      job,
      attempt,
      actorId: actor.id,
      queueName,
      queueJobId: queueId,
    });
    await queue(queueName).add(
      "create-visual",
      { jobId, actorId: actor.id, authorizationId: pending.authorization!.id },
      {
        jobId: queueId,
        attempts: 1,
        delay: currentExecution?.retryAfter
          ? Math.max(0, Date.parse(currentExecution.retryAfter) - Date.now())
          : 0,
        removeOnComplete: true,
        removeOnFail: 1000,
      },
    );
  } catch (error) {
    await markVisualFailed(jobId, pending, "QUEUE_UNAVAILABLE");
    const latest = await getProductionJob(jobId);
    if (latest?.state === "running" && latest.stage === "visual_creation")
      await transitionProductionJob({
        id: latest.id,
        expectedVersion: latest.version,
        command: {
          type: "fail",
          code: "QUEUE_SUBMISSION_FAILED",
          detail:
            "Visual generation could not be submitted to the worker queue. Check queue health, then retry.",
          retryable: true,
        },
        actor,
      });
    throw error;
  }
  return pending;
}

async function markVisualFailed(jobId: string, pending: VisualPack, code: string): Promise<void> {
  const current = await getVisualPack(jobId);
  const failed = visualPackSchema.parse({
    ...pending,
    authorization:
      current?.version === pending.version ? current.authorization : pending.authorization,
    version: pending.version + 1,
    status: "failed",
    errorCode: code.slice(0, 100),
    updatedAt: new Date().toISOString(),
  });
  await (
    await storage()
  ).packs.replaceOne({ jobId, version: pending.version }, failed, { ignoreUndefined: true });
}

export async function reconcileInterruptedVisual(jobId: string, uncertain: boolean): Promise<void> {
  const pack = await getVisualPack(jobId);
  if (!pack || pack.status !== "generating") return;
  await markVisualFailed(
    jobId,
    pack,
    uncertain ? "PROVIDER_OUTCOME_UNKNOWN" : "WORKER_INTERRUPTED",
  );
}

export async function runVisualGeneration(
  jobId: string,
  actorId: string,
  generate: typeof generateConceptualImage = generateConceptualImage,
  objectStorage?: {
    environment: "development" | "staging" | "production";
    privateBucket: string;
    put: typeof putPrivateObject;
    verify: typeof verifyPrivateObject;
  },
  authorizationId?: string,
): Promise<void> {
  const pending = await getVisualPack(jobId);
  if (!pending || pending.status !== "generating" || !pending.prompt) return;
  const pausedJob = await getProductionJob(jobId);
  if (!pausedJob) return;
  try {
    await ensureProductionStageNotPaused(jobId, "visual_creation");
  } catch (error) {
    if (error instanceof Error && error.message === "STAGE_PAUSED") return;
    throw error;
  }
  const prompt = pending.prompt;
  const authorized = Boolean(
    authorizationId &&
    pending.authorization?.id === authorizationId &&
    pending.authorization.actorId === actorId &&
    !pending.authorization.consumedAt &&
    Date.parse(pending.authorization.expiresAt) > Date.now(),
  );
  if (pending.authorization && !authorized) return;
  if ((await getAutomationSettings()).globalPaused && !authorized) {
    await markVisualFailed(jobId, pending, "AUTOMATION_PAUSED");
    const job = await getProductionJob(jobId);
    if (job?.state === "running" && job.stage === "visual_creation")
      await transitionProductionJob({
        id: job.id,
        expectedVersion: job.version,
        command: {
          type: "fail",
          code: "AUTOMATION_PAUSED",
          detail:
            "Global automation pause prevented visual generation. Resume only after reviewing current controls.",
          retryable: true,
        },
      });
    return;
  }
  const { packs } = await storage();
  const initialJob = await getProductionJob(jobId);
  if (!initialJob || initialJob.stage !== "visual_creation" || initialJob.state !== "running")
    return;
  const attempt =
    (await getCurrentStageExecution(initialJob.id, "visual_creation"))?.attempt ??
    initialJob.attempts.visual_creation ??
    1;
  await withStageExecutionLease({
    productionId: initialJob.id,
    stage: "visual_creation",
    attempt,
    work: async (lease) => {
      try {
        if (!authorized) await ensureAutomationNotPaused();
        await ensureProductionStageNotPaused(jobId, "visual_creation");
        if (await acknowledgeProductionCancellation(jobId, "visual_creation")) return;
        const { bytes, model, promptVersion } = await generate({
          actorId,
          subjectId: jobId,
          prompt,
          authorize: authorized
            ? async () => {
                const current = await getProductionJob(jobId);
                if (
                  !current ||
                  current.stage !== "visual_creation" ||
                  current.state !== "running" ||
                  current.sourceFingerprint !== pending.sourceFingerprint ||
                  current.outputs.find((output) => output.stage === "media_discovery")
                    ?.outputHash !== pending.mediaOutputHash
                )
                  throw new Error("VISUAL_AUTHORIZATION_INVALID");
                await ensureProductionStageNotPaused(jobId, "visual_creation");
                const result = await packs.updateOne(
                  {
                    jobId,
                    version: pending.version,
                    status: "generating",
                    "authorization.id": authorizationId,
                    "authorization.actorId": actorId,
                    "authorization.consumedAt": { $exists: false },
                    "authorization.expiresAt": { $gt: new Date().toISOString() },
                  },
                  { $set: { "authorization.consumedAt": new Date().toISOString() } },
                );
                if (!result.matchedCount) throw new Error("VISUAL_AUTHORIZATION_INVALID");
              }
            : undefined,
          onProviderStart: async () => {
            if (await acknowledgeProductionCancellation(jobId, "visual_creation"))
              throw new Error("CANCELLED_BEFORE_PROVIDER");
            const current = await getProductionJob(jobId);
            if (!current) throw new Error("NOT_FOUND");
            await annotateStageExecution({
              job: current,
              attempt,
              providerStarted: true,
              ownerToken: lease.ownerToken,
            });
          },
          onProviderResponse: async (providerRequestId) => {
            const current = await getProductionJob(jobId);
            if (!current) throw new Error("NOT_FOUND");
            await annotateStageExecution({
              job: current,
              attempt,
              providerRequestId,
              ownerToken: lease.ownerToken,
            });
          },
        });
        const assetId = randomUUID();
        const config = objectStorage ?? resolveR2Configuration();
        const object = mediaObjectKey({
          environment: config.environment,
          kind: "generated",
          assetId,
          mimeType: "image/png",
        });
        const imageInfo = await sharp(bytes, {
          failOn: "error",
          limitInputPixels: 50_000_000,
        }).metadata();
        if (!imageInfo.width || !imageInfo.height) throw new Error("INVALID_GENERATED_IMAGE");
        const checksumSha256 = createHash("sha256").update(bytes).digest("hex");
        const generatedAt = new Date().toISOString();
        await createMediaAsset(
          mediaAssetSchema.parse({
            id: assetId,
            originalFilename: `${assetId}.png`,
            provider: "cloudflare_r2",
            bucket: config.privateBucket,
            objectKey: object.key,
            originalObjectKey: object.key,
            optimizedObjectKey: object.key,
            mediaType: "image",
            mimeType: "image/png",
            optimizedMimeType: "image/png",
            sizeBytes: bytes.length,
            optimizedSizeBytes: bytes.length,
            width: imageInfo.width,
            height: imageInfo.height,
            checksumSha256,
            visibility: "private",
            uploadStatus: "uploading",
            processingStatus: "pending",
            approvalStatus: "pending",
            productionJobId: jobId,
            uploadedBy: actorId,
            creator: "Tech Stories Daily AI-assisted visual workflow",
            copyrightOwner: "Tech Stories Daily",
            credit: "AI-generated conceptual illustration · Tech Stories Daily",
            licence: "Original TSD-generated conceptual illustration",
            alt: `Conceptual illustration: ${pending.concept ?? "technology reporting"}`.slice(
              0,
              500,
            ),
            aiGenerated: true,
            aiProvider: "OpenAI",
            aiModel: model,
            generatedAt,
            generationPrompt: pending.prompt,
            migrationStatus: "none",
            version: 1,
            createdAt: generatedAt,
            updatedAt: generatedAt,
          }),
        );
        try {
          await (objectStorage ? objectStorage.put : putPrivateObject)({
            key: object.key,
            body: bytes,
            contentType: "image/png",
            checksumSha256,
            assetId,
          });
          await (objectStorage ? objectStorage.verify : verifyPrivateObject)({
            key: object.key,
            assetId,
            sizeBytes: bytes.length,
            contentType: "image/png",
            checksumSha256,
          });
          await completeMediaUpload(assetId, {
            sizeBytes: bytes.length,
            optimizedSizeBytes: bytes.length,
            width: imageInfo.width,
            height: imageInfo.height,
            uploadStatus: "uploaded",
            processingStatus: "ready",
          });
        } catch (error) {
          await failMediaUpload(assetId).catch(() => undefined);
          throw error;
        }
        const latest = await getProductionJob(jobId);
        if (
          !latest ||
          latest.stage !== "visual_creation" ||
          latest.sourceFingerprint !== pending.sourceFingerprint ||
          latest.outputs.find((output) => output.stage === "media_discovery")?.outputHash !==
            pending.mediaOutputHash
        )
          throw new Error("SOURCE_CHANGED");
        await lease.assertOwned();
        const ready = visualPackSchema.parse({
          ...pending,
          authorization: (await getVisualPack(jobId))?.authorization,
          version: pending.version + 1,
          status: "pending_review",
          model,
          promptVersion,
          assetId,
          mimeType: "image/png",
          byteCount: bytes.length,
          label: "TSD illustration",
          generatedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        const result = await packs.replaceOne({ jobId, version: pending.version }, ready, {
          ignoreUndefined: true,
        });
        if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
        const job = await getProductionJob(jobId);
        const completedAttempt = job
          ? ((await getCurrentStageExecution(job.id, "visual_creation"))?.attempt ??
            job.attempts.visual_creation ??
            1)
          : 1;
        if (job)
          await annotateStageExecution({
            job,
            attempt: completedAttempt,
            status: "blocked",
            errorCode: "VISUAL_REVIEW_REQUIRED",
            ownerToken: lease.ownerToken,
            detail:
              "Generated illustration is saved privately and awaits editor rights and quality review.",
          });
      } catch (error) {
        await markVisualFailed(
          jobId,
          pending,
          error instanceof Error ? error.message : "PROVIDER_FAILURE",
        );
        const latest = await getProductionJob(jobId);
        if (latest?.state === "running" && latest.stage === "visual_creation") {
          const code =
            error instanceof Error && /^[A-Z][A-Z0-9_]{1,63}$/.test(error.message)
              ? error.message
              : "VISUAL_GENERATION_FAILED";
          await transitionProductionJob({
            id: latest.id,
            expectedVersion: latest.version,
            executionOwnerToken: lease.ownerToken,
            command: {
              type: "fail",
              code,
              detail:
                "Visual generation did not produce a verified private asset. Review provider status before retrying.",
              retryable: true,
            },
          });
        }
        throw error;
      }
    },
  });
}

export async function reviewVisual(
  jobId: string,
  actor: StaffActor,
  approved: boolean,
  note: string,
): Promise<VisualPack> {
  editor(actor);
  await context(jobId, true);
  const pack = await getVisualPack(jobId);
  if (!pack || pack.status !== "pending_review" || !pack.assetId)
    throw new Error("VISUAL_REVIEW_REQUIRED");
  if (note.trim().length < 10) throw new Error("VISUAL_REVIEW_NOTE_REQUIRED");
  await reviewMediaAsset(pack.assetId, {
    approved,
    note,
    reviewedBy: actor.id,
  });
  const next = visualPackSchema.parse({
    ...pack,
    version: pack.version + 1,
    status: approved ? "ready" : "planning",
    decision: approved ? "conceptual_illustration" : undefined,
    reviewNote: note.trim(),
    reviewedBy: actor.id,
    reviewedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const result = await (
    await storage()
  ).packs.replaceOne({ jobId, version: pack.version }, next, { ignoreUndefined: true });
  if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
  return next;
}

export async function completeVisual(jobId: string, actor: StaffActor): Promise<VisualPack> {
  editor(actor);
  let { job, media } = await context(jobId, true);
  const pack = await getVisualPack(jobId);
  if (
    !pack ||
    pack.sourceFingerprint !== job.sourceFingerprint ||
    pack.mediaOutputHash !== media.outputHash ||
    visualReadiness(pack).length
  )
    throw new Error("VISUAL_NOT_READY");
  if (job.state === "queued")
    job = await transitionProductionJob({
      id: jobId,
      expectedVersion: job.version,
      command: { type: "start" },
      actor,
    });
  await transitionProductionJob({
    id: jobId,
    expectedVersion: job.version,
    command: {
      type: "complete",
      output: {
        stage: "visual_creation",
        artifactRef: `visualPack:${pack.id}`,
        inputHash: stageInputHash(job),
        outputHash: visualPackHash(pack),
        agentVersion: "conceptual-visual-v1",
        model: pack.model,
        promptVersion: pack.promptVersion,
        warnings:
          pack.decision === "not_needed"
            ? ["No illustration needed"]
            : ["Conceptual illustration; never documentary media"],
        reviewedBy: actor.id,
        reviewNote: pack.reviewNote ?? pack.rationale,
        completedAt: new Date().toISOString(),
      },
    },
    actor,
  });
  const { mayQueueAutomaticDraft } = await import("./automatic-draft");
  if (await mayQueueAutomaticDraft(actor)) {
    const { enqueueProductionDraft } = await import("./draft-agent");
    await enqueueProductionDraft(jobId, actor);
  }
  return pack;
}

export async function visualAsset(jobId: string): Promise<Buffer | null> {
  const pack = await getVisualPack(jobId);
  if (!pack?.assetId) return null;
  const asset = await getMediaAsset(pack.assetId).catch(() => null);
  if (asset?.provider === "cloudflare_r2" && asset.optimizedObjectKey)
    return readPrivateObject(asset.optimizedObjectKey);
  const { bucket } = await storage();
  const file = await bucket.find({ filename: pack.assetId, "metadata.jobId": jobId }).next();
  if (!file || file.length > 15_000_000) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of bucket.openDownloadStream(file._id)) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}
