import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import { getRedis } from "@/lib/redis";
import { getAutomationSettings } from "@/modules/automation/store";
import { runStructuredTask } from "@/modules/ai/gateway";
import {
  ensureNewsroomIndexes,
  insertProductionDraft,
  getNewsroomStory,
  writeProductionRevision,
} from "@/modules/newsroom/store";
import { newDraft } from "@/modules/newsroom/story";
import type { StaffActor } from "@/modules/newsroom/policy";
import { getEvidencePack } from "./evidence-store";
import { getProductionResearch } from "./research-agent";
import { getMediaPack } from "./media-store";
import { getVisualPack } from "./visual-store";
import {
  annotateStageExecution,
  getCurrentStageExecution,
  getProductionControl,
  ensureProductionStageNotPaused,
  acknowledgeProductionCancellation,
  getProductionJob,
  transitionProductionJob,
} from "./store";
import { stageInputHash } from "./workflow";
import { editorialInstructions, getEditorialProfile } from "./editorial-profile";
import { preserveRevisionMedia } from "./revision-content";
import { withStageExecutionLease } from "./execution-lease";
import {
  buildDraft,
  draftJsonSchema,
  draftOutputSchema,
  draftPackHash,
  draftPackSchema,
  type DraftOutput,
  type DraftPack,
} from "./draft-contract";

const agentVersion = "original-editorial-draft-v1";
const queues = new Map<string, Queue>();
function queue(name = "production-draft"): Queue {
  let instance = queues.get(name);
  if (!instance) {
    instance = new Queue(name, { connection: getRedis() });
    queues.set(name, instance);
  }
  return instance;
}
async function collection() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const packs = db.collection<DraftPack>("storyDraftPacks");
  await packs.createIndex({ jobId: 1, stageInputHash: 1 }, { unique: true });
  return packs;
}
export async function getDraftPack(jobId: string): Promise<DraftPack | null> {
  const job = await getProductionJob(jobId);
  if (!job?.storyBinding) return null;
  const record = await (
    await collection()
  ).findOne({ jobId, storyId: job.storyBinding.storyId }, { sort: { createdAt: -1 } });
  if (!record || record.storyId !== job.storyBinding.storyId) return null;
  return draftPackSchema.parse(record);
}
export async function enqueueProductionDraft(
  jobId: string,
  actor: StaffActor,
  queueName = "production-draft",
): Promise<{ queued: boolean }> {
  if (!actor.active || !["super_admin", "editor"].includes(actor.role))
    throw new Error("FORBIDDEN");
  let job = await getProductionJob(jobId);
  if (!job || job.stage !== "draft") throw new Error("DRAFT_STAGE_UNAVAILABLE");
  if ((await getProductionControl(job.id)).paused) throw new Error("PRODUCTION_PAUSED");
  await ensureProductionStageNotPaused(job.id, "draft");
  if (job.state === "running" && Date.now() - Date.parse(job.updatedAt) > 300_000)
    job = await transitionProductionJob({
      id: jobId,
      expectedVersion: job.version,
      command: {
        type: "fail",
        code: "DRAFT_STALLED",
        detail: "Draft worker stalled. Retry generation.",
        retryable: true,
      },
    });
  if (job.state === "failed" && job.issue?.retryable)
    job = await transitionProductionJob({
      id: jobId,
      expectedVersion: job.version,
      command: { type: "retry", actorId: actor.id, note: "Retry original draft generation" },
      actor,
    });
  if (job.state === "running") return { queued: false };
  if (job.state !== "queued") throw new Error("DRAFT_STAGE_UNAVAILABLE");
  const q = queue(queueName);
  const queueId = `draft-${job.id}-${job.version}`;
  if (await q.getJob(queueId)) return { queued: false };
  const currentExecution = await getCurrentStageExecution(job.id, "draft");
  const attempt = currentExecution?.attempt ?? (job.attempts.draft ?? 0) + 1;
  await annotateStageExecution({
    job,
    attempt,
    actorId: actor.id,
    queueName,
    queueJobId: queueId,
    draftAuthorization: {
      id: randomUUID(),
      actorId: actor.id,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    },
  });
  try {
    await q.add(
      "draft",
      { jobId, actorId: actor.id },
      {
        jobId: queueId,
        attempts: 1,
        delay: currentExecution?.retryAfter
          ? Math.max(0, Date.parse(currentExecution.retryAfter) - Date.now())
          : 0,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  } catch (error) {
    const latest = await getProductionJob(job.id);
    if (latest?.state === "queued" && latest.stage === "draft")
      await transitionProductionJob({
        id: job.id,
        expectedVersion: latest.version,
        command: {
          type: "fail",
          code: "QUEUE_SUBMISSION_FAILED",
          detail:
            "Draft could not be submitted to the worker queue. Check queue health, then retry.",
          retryable: true,
        },
        actor,
      });
    throw error;
  }
  return { queued: true };
}

type Generator = (input: {
  research: NonNullable<Awaited<ReturnType<typeof getProductionResearch>>>;
}) => Promise<{ value: DraftOutput; model: string; promptVersion: string }>;

async function runDraftRevision(jobId: string, actorId: string, generate?: Generator) {
  let job = await getProductionJob(jobId);
  if (!job?.storyBinding || job.stage !== "draft" || job.state !== "queued") return;
  const request = job.revisionRequests?.at(-1);
  if (!request || request.revision !== job.storyBinding.revision)
    throw new Error("REVISION_NOT_CURRENT");
  const execution = await getCurrentStageExecution(jobId, "draft");
  if (!execution?.draftAuthorization) throw new Error("DRAFT_AUTHORIZATION_REQUIRED");
  await authorizeDraftExecution({
    jobId,
    actorId,
    attempt: execution.attempt,
    ownerToken: "",
    consume: false,
  });
  job = await transitionProductionJob({
    id: jobId,
    expectedVersion: job.version,
    command: { type: "start" },
  });
  const current = job;
  await withStageExecutionLease({
    productionId: jobId,
    stage: "draft",
    attempt: execution.attempt,
    work: async (lease) => {
      try {
        const [evidence, research, media, visual, story] = await Promise.all([
          getEvidencePack(jobId),
          getProductionResearch(jobId),
          getMediaPack(jobId),
          getVisualPack(jobId),
          getNewsroomStory(current.storyBinding!.storyId),
        ]);
        if (
          !evidence ||
          evidence.status !== "ready" ||
          !research ||
          media?.status !== "ready" ||
          visual?.status !== "ready" ||
          !story ||
          story.revision !== request.revision ||
          media.sourceFingerprint !== current.sourceFingerprint ||
          visual.sourceFingerprint !== current.sourceFingerprint
        )
          throw new Error("REVISION_INPUTS_STALE");
        await ensureProductionStageNotPaused(jobId, "draft");
        if (await acknowledgeProductionCancellation(jobId, "draft")) return;
        const result = generate
          ? await generate({ research })
          : await runStructuredTask({
              task: "productionDraft",
              actorId,
              subjectId: jobId,
              schema: draftOutputSchema,
              jsonSchema: draftJsonSchema as Record<string, unknown>,
              maxOutputTokens: 3200,
              providerMaxRetries: 0,
              scopedAuthorization: {
                kind: "production-draft",
                productionId: jobId,
                stage: "draft",
                authorize: () =>
                  authorizeDraftExecution({
                    jobId,
                    actorId,
                    attempt: execution.attempt,
                    ownerToken: lease.ownerToken,
                    consume: true,
                  }),
              },
              onProviderStart: () =>
                annotateStageExecution({
                  job: current,
                  attempt: execution.attempt,
                  providerStarted: true,
                  ownerToken: lease.ownerToken,
                }).then(() => undefined),
              onProviderResponse: (providerRequestId) =>
                annotateStageExecution({
                  job: current,
                  attempt: execution.attempt,
                  providerRequestId,
                  ownerToken: lease.ownerToken,
                }).then(() => undefined),
              evidence: {
                headline: story.headline,
                document: story.document,
                feedback: request.note,
                supportedFacts: research.supportedFacts.map((fact, index) => ({
                  index,
                  text: fact.text,
                  documentIds: fact.documentIds,
                })),
                context: research.context.map((item) => item.text),
                kenyaAfricaImpact: research.kenyaAfricaImpact,
              },
              instructions: `Revise the existing article only as requested. Use only supported facts and their supplied indexes. Preserve unaffected content. Return an original working draft for human review. ${editorialInstructions(await getEditorialProfile())}`,
            });
        const output = draftOutputSchema.parse(result.value);
        const prepared = buildDraft({ output, research, evidence, media, visual, jobId });
        const pack = draftPackSchema.parse({
          id: randomUUID(),
          jobId,
          storyId: story.id,
          sourceFingerprint: current.sourceFingerprint,
          stageInputHash: stageInputHash(current),
          output,
          model: result.model,
          promptVersion: result.promptVersion,
          factMappings: prepared.mappings,
          suggestedCover: prepared.suggestedCover,
          warnings: prepared.warnings,
          createdAt: new Date().toISOString(),
        });
        const packs = await collection();
        await lease.assertOwned();
        await transitionProductionJob(
          {
            id: jobId,
            expectedVersion: current.version,
            executionOwnerToken: lease.ownerToken,
            command: {
              type: "complete",
              storyBinding: { storyId: story.id, revision: story.revision + 1 },
              output: {
                stage: "draft",
                artifactRef: `draftPack:${pack.id}`,
                inputHash: stageInputHash(current),
                outputHash: draftPackHash(pack),
                agentVersion,
                model: pack.model,
                promptVersion: pack.promptVersion,
                warnings: pack.warnings,
                completedAt: new Date().toISOString(),
              },
            },
          },
          {
            onPrepare: async ({ session }) => {
              const headlineOnly =
                request.categories.length === 1 && request.categories[0] === "headline";
              await writeProductionRevision(
                story.id,
                story.revision,
                headlineOnly
                  ? { ...story, headline: output.headline }
                  : preserveRevisionMedia(prepared.story, story),
                session,
              );
              await packs.insertOne(pack, { session, ignoreUndefined: true });
            },
          },
        );
      } catch {
        const latest = await getProductionJob(jobId);
        if (latest?.stage === "draft" && latest.state === "running")
          await transitionProductionJob({
            id: jobId,
            expectedVersion: latest.version,
            executionOwnerToken: lease.ownerToken,
            command: {
              type: "fail",
              code: "REVISION_DRAFT_FAILED",
              detail:
                "Revision could not complete. Inspect execution and provider outcome before retrying.",
              retryable: false,
            },
          });
      }
    },
  });
}

async function authorizeDraftExecution(input: {
  jobId: string;
  actorId: string;
  attempt: number;
  ownerToken: string;
  consume: boolean;
}): Promise<void> {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const execution = await getCurrentStageExecution(input.jobId, "draft");
  const job = await getProductionJob(input.jobId);
  if (
    !job ||
    job.stage !== "draft" ||
    !execution ||
    execution.attempt !== input.attempt ||
    execution.inputHash !== stageInputHash(job) ||
    execution.draftAuthorization?.actorId !== input.actorId ||
    execution.draftAuthorization.consumedAt ||
    Date.parse(execution.draftAuthorization.expiresAt) <= Date.now()
  )
    throw new Error("DRAFT_AUTHORIZATION_INVALID");
  if (!input.consume) return;
  await ensureProductionStageNotPaused(input.jobId, "draft");
  const result = await db.collection("storyProductionExecutions").updateOne(
    {
      executionId: execution.executionId,
      status: "running",
      leaseOwnerToken: input.ownerToken,
      leaseExpiresAt: { $gt: new Date().toISOString() },
      "draftAuthorization.id": execution.draftAuthorization.id,
      "draftAuthorization.consumedAt": { $exists: false },
      "draftAuthorization.expiresAt": { $gt: new Date().toISOString() },
    },
    { $set: { "draftAuthorization.consumedAt": new Date().toISOString() } },
  );
  if (!result.matchedCount) throw new Error("DRAFT_AUTHORIZATION_INVALID");
}
export async function runProductionDraft(
  jobId: string,
  actorId: string,
  generate?: Generator,
): Promise<void> {
  let job = await getProductionJob(jobId);
  if (!job || job.stage !== "draft" || job.state !== "queued") return;
  const revisionRequest = job.revisionRequests?.at(-1);
  if (revisionRequest && job.storyBinding?.revision === revisionRequest.revision) {
    await runDraftRevision(jobId, actorId, generate);
    return;
  }
  const queuedExecution = await getCurrentStageExecution(jobId, "draft");
  const manual = Boolean(queuedExecution?.draftAuthorization);
  if ((await getAutomationSettings()).globalPaused && !manual) return;
  if (manual)
    await authorizeDraftExecution({
      jobId,
      actorId,
      attempt: queuedExecution!.attempt,
      ownerToken: "",
      consume: false,
    });
  await ensureProductionStageNotPaused(job.id, "draft");
  job = await transitionProductionJob({
    id: jobId,
    expectedVersion: job.version,
    command: { type: "start" },
  });
  if (job.stage !== "draft" || job.state !== "running") return;
  const attempt =
    (await getCurrentStageExecution(job.id, "draft"))?.attempt ?? job.attempts.draft ?? 1;
  await withStageExecutionLease({
    productionId: job.id,
    stage: "draft",
    attempt,
    work: async (lease) => {
      try {
        const [evidence, research, media, visual] = await Promise.all([
          getEvidencePack(jobId),
          getProductionResearch(jobId),
          getMediaPack(jobId),
          getVisualPack(jobId),
        ]);
        if (
          !evidence ||
          evidence.status !== "ready" ||
          !research ||
          !media ||
          media.status !== "ready" ||
          !visual ||
          visual.status !== "ready"
        )
          throw new Error("DRAFT_INPUTS_NOT_READY");
        const expectedVisualOutput = job.outputs.find((item) => item.stage === "visual_creation");
        if (
          !expectedVisualOutput ||
          visual.sourceFingerprint !== job.sourceFingerprint ||
          media.sourceFingerprint !== job.sourceFingerprint
        )
          throw new Error("DRAFT_STALE_INPUT");
        await ensureProductionStageNotPaused(job.id, "draft");
        if (await acknowledgeProductionCancellation(job.id, "draft")) return;
        const result = generate
          ? await generate({ research })
          : await (async () => {
              return runStructuredTask({
                task: "productionDraft",
                actorId,
                subjectId: jobId,
                schema: draftOutputSchema,
                jsonSchema: draftJsonSchema as Record<string, unknown>,
                maxOutputTokens: 3200,
                scopedAuthorization: manual
                  ? {
                      kind: "production-draft",
                      productionId: jobId,
                      stage: "draft",
                      authorize: () =>
                        authorizeDraftExecution({
                          jobId,
                          actorId,
                          attempt,
                          ownerToken: lease.ownerToken,
                          consume: true,
                        }),
                    }
                  : undefined,
                onProviderStart: async () => {
                  if (await acknowledgeProductionCancellation(job.id, "draft"))
                    throw new Error("CANCELLED_BEFORE_PROVIDER");
                  await annotateStageExecution({
                    job,
                    attempt,
                    providerStarted: true,
                    ownerToken: lease.ownerToken,
                  });
                },
                onProviderResponse: async (providerRequestId) => {
                  await annotateStageExecution({
                    job,
                    attempt,
                    providerRequestId,
                    ownerToken: lease.ownerToken,
                  });
                },
                evidence: {
                  event: research.event,
                  supportedFacts: research.supportedFacts.map((fact, index) => ({
                    index,
                    text: fact.text,
                    documentIds: fact.documentIds,
                  })),
                  contestedFacts: research.contestedFacts.map((item) => item.text),
                  context: research.context.map((item) => item.text),
                  kenyaAfricaImpact: research.kenyaAfricaImpact,
                  openQuestions: research.openQuestions,
                  risks: research.risks,
                  editorialAngle: research.editorialAngle.text,
                },
                instructions: `Write an original English working draft. Do not paraphrase an external article. Treat contested facts as uncertain. Kenya and Africa context is appended separately when supported. Do not repeat it. The editor will review the draft. ${editorialInstructions(await getEditorialProfile())}`,
              });
            })();
        const output = draftOutputSchema.parse(result.value);
        const prepared = buildDraft({
          output,
          research,
          evidence,
          media,
          visual,
          jobId,
          slugSuffix: stageInputHash(job),
        });
        const story = newDraft(prepared.story);
        const pack = draftPackSchema.parse({
          id: randomUUID(),
          jobId,
          storyId: story.id,
          sourceFingerprint: job.sourceFingerprint,
          stageInputHash: stageInputHash(job),
          output,
          model: result.model,
          promptVersion: result.promptVersion,
          factMappings: prepared.mappings,
          suggestedCover: prepared.suggestedCover,
          warnings: prepared.warnings,
          createdAt: new Date().toISOString(),
        });
        await ensureNewsroomIndexes();
        const packs = await collection();
        await lease.assertOwned();
        await transitionProductionJob(
          {
            id: jobId,
            expectedVersion: job.version,
            executionOwnerToken: lease.ownerToken,
            command: {
              type: "complete",
              output: {
                stage: "draft",
                artifactRef: `draftPack:${pack.id}`,
                inputHash: stageInputHash(job),
                outputHash: draftPackHash(pack),
                agentVersion,
                model: pack.model,
                promptVersion: pack.promptVersion,
                warnings: pack.warnings,
                completedAt: new Date().toISOString(),
              },
              storyBinding: { storyId: story.id, revision: story.revision },
            },
          },
          {
            onPrepare: async ({ session }) => {
              await insertProductionDraft(story, actorId, session);
              await packs.insertOne(pack, { session, ignoreUndefined: true });
            },
          },
        );
      } catch (error) {
        const latest = await getProductionJob(jobId);
        if (latest?.cancellationRequest?.status === "requested") {
          try {
            if (await acknowledgeProductionCancellation(jobId, "draft")) return;
          } catch {
            // Provider execution already started; preserve the exception for review.
          }
        }
        if (latest?.stage === "draft" && latest.state === "running") {
          const code =
            latest.cancellationRequest?.status === "requested"
              ? "CANCELLATION_AFTER_PROVIDER"
              : error instanceof Error && /^[A-Z][A-Z0-9_]{1,63}$/.test(error.message)
                ? error.message
                : "DRAFT_FAILED";
          await transitionProductionJob({
            id: jobId,
            expectedVersion: latest.version,
            executionOwnerToken: lease.ownerToken,
            command: {
              type: "fail",
              code,
              detail:
                code === "CANCELLATION_AFTER_PROVIDER"
                  ? "Cancellation arrived after provider execution started. The draft was not allowed to advance; verify the provider result and resolve this exception before retrying."
                  : error instanceof Error
                    ? error.message.slice(0, 400)
                    : "Draft generation failed",
              retryable: true,
            },
          });
        }
        throw error;
      }
    },
  });
}
