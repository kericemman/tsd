import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { revisionCategorySchema, revisionPlan } from "./revision-routing";

const isoTime = z.iso.datetime({ offset: true });
const identifier = z.uuid();
const shortText = z.string().trim().min(1).max(500);

export const productionStageSchema = z.enum([
  "evidence",
  "research",
  "media_discovery",
  "visual_creation",
  "draft",
  "citation",
  "editorial_review",
  "ready_for_owner",
]);
export type ProductionStage = z.infer<typeof productionStageSchema>;

export const productionStateSchema = z.enum([
  "queued",
  "running",
  "needs_attention",
  "failed",
  "ready_for_owner",
  "cancelled",
]);
export type ProductionState = z.infer<typeof productionStateSchema>;

export const sourceSnapshotSchema = z.object({
  candidateId: identifier,
  sourceId: identifier,
  url: z.url().refine((value) => ["http:", "https:"].includes(new URL(value).protocol)),
  title: shortText,
  publisher: shortText,
  authority: z.enum(["primary", "trusted_secondary", "specialist_secondary"]),
  contentHash: z.string().min(1).max(128),
  detectedAt: isoTime,
});
export type SourceSnapshot = z.infer<typeof sourceSnapshotSchema>;

export const stageOutputSchema = z.object({
  stage: productionStageSchema.exclude(["ready_for_owner"]),
  artifactRef: z.string().trim().min(1).max(200),
  inputHash: z.string().min(1).max(128),
  outputHash: z.string().min(1).max(128),
  agentVersion: z.string().trim().min(1).max(100),
  model: z.string().trim().max(100).optional(),
  promptVersion: z.string().trim().max(100).optional(),
  warnings: z.array(shortText).max(30).default([]),
  reviewNote: z.string().trim().min(10).max(500).optional(),
  reviewChecks: z
    .object({ originalityChecked: z.literal(true), legalRiskChecked: z.literal(true) })
    .optional(),
  reviewDecisions: z
    .array(
      z.object({
        exceptionId: z.string().regex(/^[a-f0-9]{20}$/),
        disposition: z.enum(["accepted", "mitigated"]),
        note: z.string().trim().min(10).max(300),
      }),
    )
    .max(30)
    .optional(),
  reviewedBy: identifier.optional(),
  completedAt: isoTime,
});
export type StageOutput = z.infer<typeof stageOutputSchema>;

export const productionJobSchema = z
  .object({
    id: identifier,
    subjectKey: z.string().regex(/^(candidate|cluster):[0-9a-f-]{36}$/),
    selectedCandidateId: identifier,
    clusterId: identifier.optional(),
    selectedBy: z.union([identifier, z.literal("system:automation")]),
    selectionMode: z.enum(["manual", "automatic"]).default("manual"),
    sourceSnapshots: z.array(sourceSnapshotSchema).min(1).max(30),
    sourceFingerprint: z.string().min(1).max(128),
    stage: productionStageSchema,
    state: productionStateSchema,
    version: z.number().int().positive(),
    attempts: z.record(z.string(), z.number().int().nonnegative()).default({}),
    outputs: z.array(stageOutputSchema).max(10).default([]),
    storyBinding: z
      .object({ storyId: identifier, revision: z.number().int().positive() })
      .optional(),
    editorSignoff: z
      .object({ actorId: identifier, storyRevision: z.number().int().positive(), at: isoTime })
      .optional(),
    ownerNotification: z
      .object({
        status: z.enum(["not_queued", "queued", "sent", "delivered", "failed"]),
        at: isoTime.optional(),
        providerMessageId: z.string().max(200).optional(),
      })
      .default({ status: "not_queued" }),
    revisionRequests: z
      .array(
        z.object({
          id: identifier,
          actorId: identifier,
          fromRevision: z.number().int().positive(),
          revision: z.number().int().positive(),
          note: shortText,
          categories: z.array(revisionCategorySchema).max(11),
          at: isoTime,
        }),
      )
      .max(3)
      .optional(),
    issue: z
      .object({
        code: z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/),
        detail: shortText,
        retryable: z.boolean(),
        at: isoTime,
      })
      .optional(),
    cancellationRequest: z
      .object({
        status: z.enum(["requested", "acknowledged", "completed_pending_review", "uncertain"]),
        stage: productionStageSchema,
        requestedAt: isoTime,
        requestedBy: identifier,
        note: shortText,
      })
      .optional(),
    createdAt: isoTime,
    updatedAt: isoTime,
  })
  .superRefine((job, context) => {
    if (
      job.subjectKey !==
      `${job.clusterId ? "cluster" : "candidate"}:${job.clusterId ?? job.selectedCandidateId}`
    )
      context.addIssue({ code: "custom", message: "Subject key does not match selected event" });
    if (
      !job.sourceSnapshots.some((source) => source.candidateId === job.selectedCandidateId) ||
      job.sourceFingerprint !== sourceFingerprint(job.sourceSnapshots)
    )
      context.addIssue({
        code: "custom",
        message: "Source snapshot does not match its fingerprint",
      });
    if ((job.stage === "ready_for_owner") !== (job.state === "ready_for_owner"))
      context.addIssue({ code: "custom", message: "Owner-ready stage and state must match" });
    if (
      job.state === "ready_for_owner" &&
      (job.stage !== "ready_for_owner" ||
        !job.storyBinding ||
        !job.editorSignoff ||
        job.editorSignoff.storyRevision !== job.storyBinding.revision)
    )
      context.addIssue({
        code: "custom",
        message: "Owner-ready job needs editor sign-off on its story revision",
      });
  });
export type ProductionJob = z.infer<typeof productionJobSchema>;

export const productionEventSchema = z.object({
  id: identifier,
  jobId: identifier,
  version: z.number().int().positive(),
  action: z.enum([
    "selected",
    "started",
    "completed_stage",
    "needs_attention",
    "failed",
    "retried",
    "recovery_queued",
    "sources_refreshed",
    "story_rebound",
    "cancelled",
    "cancellation_requested",
    "recovery_resolved",
    "revision_requested",
  ]),
  stage: productionStageSchema,
  nextStage: productionStageSchema.optional(),
  actorId: identifier.optional(),
  code: z.string().optional(),
  note: z.string().max(500).optional(),
  at: isoTime,
});
export type ProductionEvent = z.infer<typeof productionEventSchema>;

const stages: ProductionStage[] = [
  "evidence",
  "research",
  "media_discovery",
  "visual_creation",
  "draft",
  "citation",
  "editorial_review",
  "ready_for_owner",
];

export function sourceFingerprint(snapshots: SourceSnapshot[]): string {
  const normalized = sourceSnapshotSchema
    .array()
    .min(1)
    .parse(snapshots)
    .map(({ candidateId, sourceId, url, title, publisher, authority, contentHash }) =>
      JSON.stringify({ candidateId, sourceId, url, title, publisher, authority, contentHash }),
    )
    .sort()
    .join("|");
  return createHash("sha256").update(normalized).digest("hex");
}

export function stageInputHash(
  job: Pick<
    ProductionJob,
    "stage" | "sourceFingerprint" | "outputs" | "storyBinding" | "revisionRequests"
  >,
  stage: ProductionStage = job.stage,
): string {
  const dependencies = stageArtifactDependencies[stage];
  const upstream = job.outputs
    .filter((output) => dependencies.includes(output.stage))
    .map((output) => `${output.stage}:${output.outputHash}`)
    .join("|");
  const story =
    dependencies.includes("story_revision") && job.storyBinding
      ? `${job.storyBinding.storyId}:${job.storyBinding.revision}`
      : "";
  const revisionRequest = stage === "draft" ? job.revisionRequests?.at(-1)?.id : undefined;
  return createHash("sha256")
    .update(
      `${job.sourceFingerprint}|${upstream}|${story}${revisionRequest ? "|" + revisionRequest : ""}`,
    )
    .digest("hex");
}

export const stageArtifactDependencies: Record<ProductionStage, readonly string[]> = {
  evidence: [],
  research: ["evidence"],
  media_discovery: ["evidence", "research"],
  visual_creation: ["evidence", "research", "media_discovery"],
  draft: ["evidence", "research", "media_discovery", "visual_creation"],
  citation: [
    "evidence",
    "research",
    "media_discovery",
    "visual_creation",
    "draft",
    "story_revision",
  ],
  editorial_review: [
    "evidence",
    "research",
    "media_discovery",
    "visual_creation",
    "draft",
    "citation",
    "story_revision",
  ],
  ready_for_owner: [
    "evidence",
    "research",
    "media_discovery",
    "visual_creation",
    "draft",
    "citation",
    "editorial_review",
    "story_revision",
  ],
};

export function downstreamStagesFor(artifact: string): ProductionStage[] {
  return stages.filter((stage) => stageArtifactDependencies[stage].includes(artifact));
}

export function newProductionJob(input: {
  candidateId: string;
  clusterId?: string;
  actorId: string | "system:automation";
  selectionMode?: "manual" | "automatic";
  sources: SourceSnapshot[];
  at: string;
}): ProductionJob {
  const sources = sourceSnapshotSchema.array().min(1).max(30).parse(input.sources);
  if (!sources.some((source) => source.candidateId === input.candidateId))
    throw new Error("CANDIDATE_NOT_IN_SNAPSHOT");
  return productionJobSchema.parse({
    id: randomUUID(),
    subjectKey: `${input.clusterId ? "cluster" : "candidate"}:${input.clusterId ?? input.candidateId}`,
    selectedCandidateId: input.candidateId,
    clusterId: input.clusterId,
    selectedBy: input.actorId,
    selectionMode: input.selectionMode ?? "manual",
    sourceSnapshots: sources,
    sourceFingerprint: sourceFingerprint(sources),
    stage: "evidence",
    state: "queued",
    version: 1,
    attempts: {},
    outputs: [],
    ownerNotification: { status: "not_queued" },
    createdAt: input.at,
    updatedAt: input.at,
  });
}

type Command =
  | { type: "start"; recoveryAuthorizationId?: string }
  | {
      type: "complete";
      output: StageOutput;
      storyBinding?: ProductionJob["storyBinding"];
      editorId?: string;
    }
  | { type: "attention"; code: string; detail: string }
  | { type: "fail"; code: string; detail: string; retryable: boolean }
  | { type: "retry"; actorId: string; note: string }
  | {
      type: "finish_media_revision";
      storyBinding: NonNullable<ProductionJob["storyBinding"]>;
      note: string;
    }
  | {
      type: "recover_research";
      actorId: string;
      note: string;
      authorizationId: string;
      queueName: string;
      queueJobId: string;
    }
  | { type: "refresh_sources"; actorId: string; sources?: SourceSnapshot[]; note: string }
  | {
      type: "bind_story_revision";
      actorId: string;
      storyBinding: NonNullable<ProductionJob["storyBinding"]>;
      resumeEditorial?: boolean;
      note: string;
    }
  | { type: "cancel"; actorId: string; note: string }
  | { type: "request_cancel"; actorId: string; note: string }
  | { type: "acknowledge_cancel"; note: string };
export type ProductionCommand = Command;

export function reopenForRevision(
  job: ProductionJob,
  input: {
    actorId: string;
    revision: number;
    note: string;
    categories: import("./revision-routing").RevisionCategory[];
    at: string;
    id: string;
  },
): ProductionJob {
  if (
    job.state !== "ready_for_owner" ||
    !job.storyBinding ||
    input.revision <= job.storyBinding.revision
  )
    throw new Error("REVISION_NOT_AVAILABLE");
  if ((job.revisionRequests?.length ?? 0) >= 3) throw new Error("REVISION_LIMIT");
  const plan = revisionPlan(job, input.categories);
  if (!input.note.trim() || input.note.length > 500) throw new Error("REASON_REQUIRED");
  const stage = plan.stage ?? "editorial_review";
  return productionJobSchema.parse({
    ...job,
    version: job.version + 1,
    updatedAt: input.at,
    stage,
    state: plan.stage ? "queued" : "needs_attention",
    outputs: plan.retained,
    storyBinding: { ...job.storyBinding, revision: input.revision },
    editorSignoff: undefined,
    ownerNotification: { status: "not_queued" },
    issue: plan.stage
      ? undefined
      : {
          code: plan.stage ? "REVISION_REQUIRES_WORK" : "REVISION_CLASSIFICATION_REQUIRED",
          detail: plan.stage
            ? "Revision requested. Correction work is awaiting routing."
            : "An editor must classify the owner feedback before work can resume.",
          retryable: false,
          at: input.at,
        },
    revisionRequests: [
      ...(job.revisionRequests ?? []),
      {
        id: input.id,
        actorId: input.actorId,
        fromRevision: job.storyBinding.revision,
        revision: input.revision,
        note: input.note,
        categories: input.categories,
        at: input.at,
      },
    ],
  });
}

export function advanceProductionJob(
  job: ProductionJob,
  command: Command,
  at: string,
): ProductionJob {
  productionJobSchema.parse(job);
  isoTime.parse(at);
  if (["cancelled", "ready_for_owner"].includes(job.state)) throw new Error("JOB_TERMINAL");
  const next = { ...job, version: job.version + 1, updatedAt: at };
  switch (command.type) {
    case "start":
      if (job.state !== "queued") throw new Error("STAGE_NOT_QUEUED");
      return productionJobSchema.parse({
        ...next,
        state: "running",
        attempts: { ...job.attempts, [job.stage]: (job.attempts[job.stage] ?? 0) + 1 },
      });
    case "finish_media_revision":
      if (
        job.stage !== "draft" ||
        job.state !== "queued" ||
        !job.storyBinding ||
        command.storyBinding.storyId !== job.storyBinding.storyId ||
        command.storyBinding.revision !== job.storyBinding.revision + 1 ||
        !job.revisionRequests
          ?.at(-1)
          ?.categories.every((category) => ["cover", "inline_media", "video"].includes(category)) ||
        !job.outputs.some((output) => output.stage === "draft")
      )
        throw new Error("MEDIA_REVISION_NOT_ALLOWED");
      return productionJobSchema.parse({
        ...next,
        stage: "citation",
        storyBinding: command.storyBinding,
        issue: undefined,
      });
    case "complete": {
      if (job.state !== "running" || command.output.stage !== job.stage)
        throw new Error("STAGE_NOT_RUNNING");
      const output = stageOutputSchema.parse(command.output);
      if (output.inputHash !== stageInputHash(job)) throw new Error("STALE_STAGE_INPUT");
      if (job.stage === "draft" && !command.storyBinding) throw new Error("STORY_BINDING_REQUIRED");
      if (job.stage === "editorial_review") {
        if (!job.storyBinding || !command.editorId) throw new Error("EDITOR_SIGNOFF_REQUIRED");
      }
      if (job.stage !== "draft" && command.storyBinding)
        throw new Error("STORY_REBIND_REQUIRES_EDITOR_ACTION");
      const index = stages.indexOf(job.stage);
      const stage = stages[index + 1];
      return productionJobSchema.parse({
        ...next,
        stage,
        state: stage === "ready_for_owner" ? "ready_for_owner" : "queued",
        outputs: [...job.outputs.filter((item) => item.stage !== job.stage), output],
        storyBinding: command.storyBinding ?? job.storyBinding,
        editorSignoff:
          job.stage === "editorial_review"
            ? { actorId: command.editorId, storyRevision: job.storyBinding!.revision, at }
            : job.editorSignoff,
        issue: undefined,
      });
    }
    case "attention":
    case "fail":
      if (!["queued", "running"].includes(job.state)) throw new Error("STAGE_NOT_ACTIVE");
      return productionJobSchema.parse({
        ...next,
        state: command.type === "attention" ? "needs_attention" : "failed",
        issue: {
          code: command.code,
          detail: command.detail,
          retryable: command.type === "fail" ? command.retryable : false,
          at,
        },
      });
    case "retry":
    case "recover_research":
      if (!["failed", "needs_attention"].includes(job.state)) throw new Error("JOB_NOT_RETRYABLE");
      if (
        job.state === "failed" &&
        !job.issue?.retryable &&
        !(
          command.type === "recover_research" &&
          job.stage === "research" &&
          job.issue?.code === "INVALID_MODEL_OUTPUT"
        )
      )
        throw new Error("JOB_NOT_RETRYABLE");
      if (!command.note.trim()) throw new Error("RETRY_NOTE_REQUIRED");
      return productionJobSchema.parse({ ...next, state: "queued", issue: undefined });
    case "refresh_sources": {
      if (!command.note.trim()) throw new Error("RETRY_NOTE_REQUIRED");
      if (!["needs_attention", "failed"].includes(job.state))
        throw new Error("REFRESH_NOT_ALLOWED");
      const sources = sourceSnapshotSchema.array().min(1).max(30).parse(command.sources);
      if (!sources.some((source) => source.candidateId === job.selectedCandidateId))
        throw new Error("CANDIDATE_NOT_IN_SNAPSHOT");
      return productionJobSchema.parse({
        ...next,
        sourceSnapshots: sources,
        sourceFingerprint: sourceFingerprint(sources),
        stage: "evidence",
        state: "queued",
        attempts: {},
        outputs: [],
        storyBinding: undefined,
        editorSignoff: undefined,
        ownerNotification: { status: "not_queued" },
        issue: undefined,
      });
    }
    case "bind_story_revision":
      if (
        !["citation", "editorial_review"].includes(job.stage) ||
        !["queued", "needs_attention"].includes(job.state)
      )
        throw new Error("REBOUND_NOT_ALLOWED");
      if (!job.storyBinding || job.storyBinding.storyId !== command.storyBinding.storyId)
        throw new Error("STORY_BINDING_MISMATCH");
      if (!command.note.trim()) throw new Error("RETRY_NOTE_REQUIRED");
      return productionJobSchema.parse({
        ...next,
        stage:
          command.resumeEditorial && job.stage === "editorial_review"
            ? "editorial_review"
            : "citation",
        state: "queued",
        outputs: job.outputs.filter(
          (output) =>
            output.stage !== "editorial_review" &&
            (command.resumeEditorial || output.stage !== "citation"),
        ),
        storyBinding: command.storyBinding,
        editorSignoff: undefined,
        issue: undefined,
      });
    case "cancel":
      if (!command.note.trim()) throw new Error("CANCEL_NOTE_REQUIRED");
      return productionJobSchema.parse({
        ...next,
        state: "cancelled",
        cancellationRequest: job.cancellationRequest
          ? { ...job.cancellationRequest, status: "acknowledged" }
          : undefined,
        issue: { code: "CANCELLED", detail: command.note, retryable: false, at },
      });
    case "request_cancel":
      if (!command.note.trim()) throw new Error("CANCEL_NOTE_REQUIRED");
      return productionJobSchema.parse({
        ...next,
        cancellationRequest: {
          status: "requested",
          stage: job.stage,
          requestedAt: at,
          requestedBy: command.actorId,
          note: command.note.trim(),
        },
      });
    case "acknowledge_cancel":
      if (job.cancellationRequest?.status !== "requested")
        throw new Error("CANCELLATION_NOT_REQUESTED");
      return productionJobSchema.parse({
        ...next,
        state: "cancelled",
        cancellationRequest: { ...job.cancellationRequest, status: "acknowledged" },
        issue: {
          code: "CANCELLED",
          detail: command.note.trim() || job.cancellationRequest.note,
          retryable: false,
          at,
        },
      });
  }
}
