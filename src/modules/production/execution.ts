import { createHash } from "node:crypto";
import { z } from "zod";
import {
  productionStageSchema,
  stageInputHash,
  type ProductionJob,
  type ProductionStage,
} from "./workflow";

export const stageExecutionStatusSchema = z.enum([
  "queued",
  "running",
  "completed",
  "failed",
  "blocked",
  "uncertain",
]);

export const stageFailureCategorySchema = z.enum([
  "infrastructure",
  "provider",
  "content",
  "configuration",
  "policy",
  "unknown",
]);

export const productionStageExecutionSchema = z.object({
  id: z.uuid(),
  executionId: z.string().min(32).max(64),
  productionId: z.uuid(),
  candidateId: z.uuid(),
  storyId: z.uuid().optional(),
  stage: productionStageSchema,
  attempt: z.number().int().positive(),
  inputHash: z.string().min(1).max(128),
  inputRevision: z.number().int().positive().optional(),
  outputRef: z.string().max(300).optional(),
  queueName: z.string().max(100).optional(),
  queueJobId: z.string().max(200).optional(),
  actorId: z.string().max(100).optional(),
  status: stageExecutionStatusSchema,
  queuedAt: z.iso.datetime({ offset: true }),
  startedAt: z.iso.datetime({ offset: true }).optional(),
  completedAt: z.iso.datetime({ offset: true }).optional(),
  failedAt: z.iso.datetime({ offset: true }).optional(),
  leaseExpiresAt: z.iso.datetime({ offset: true }).optional(),
  leaseOwnerToken: z.string().min(32).max(64).optional(),
  heartbeatAt: z.iso.datetime({ offset: true }).optional(),
  retryAfter: z.iso.datetime({ offset: true }).optional(),
  providerStartedAt: z.iso.datetime({ offset: true }).optional(),
  providerRequestId: z.string().max(200).optional(),
  usage: z
    .object({ inputTokens: z.number().nonnegative(), outputTokens: z.number().nonnegative() })
    .optional(),
  failureCategory: stageFailureCategorySchema.optional(),
  errorCode: z.string().max(100).optional(),
  detail: z.string().max(500).optional(),
  retryEligible: z.boolean().default(false),
  executionClass: z.enum(["standard", "authorized_recovery"]).default("standard"),
  recoveryAuthorizationId: z.uuid().optional(),
  draftAuthorization: z
    .object({
      id: z.uuid(),
      actorId: z.uuid(),
      expiresAt: z.iso.datetime({ offset: true }),
      consumedAt: z.iso.datetime({ offset: true }).optional(),
    })
    .optional(),
  resolvedAt: z.iso.datetime({ offset: true }).optional(),
  resolvedBy: z.string().max(100).optional(),
  resolutionNote: z.string().max(500).optional(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

export type ProductionStageExecution = z.infer<typeof productionStageExecutionSchema>;

const stageRetryLimits: Record<ProductionStage, number> = {
  evidence: 3,
  research: 3,
  media_discovery: 3,
  visual_creation: 3,
  draft: 3,
  citation: 3,
  editorial_review: 1,
  ready_for_owner: 1,
};

export function maxStageAttempts(stage: ProductionStage): number {
  return stageRetryLimits[stage];
}

export function retryDelayMs(stage: ProductionStage, attempt: number): number {
  const base = stage === "visual_creation" ? 60_000 : 15_000;
  const cap = stage === "visual_creation" ? 15 * 60_000 : 5 * 60_000;
  const exponential = Math.min(cap, base * 2 ** Math.max(0, attempt - 1));
  const jitter = 0.8 + Math.random() * 0.4;
  return Math.round(exponential * jitter);
}

export function stageExecutionId(
  job: Pick<
    ProductionJob,
    "id" | "stage" | "attempts" | "sourceFingerprint" | "outputs" | "storyBinding"
  >,
  attempt: number,
): string {
  const inputHash = stageInputHash(job);
  return createHash("sha256")
    .update(`${job.id}|${job.stage}|${inputHash}|${attempt}`)
    .digest("hex");
}

export function createStageExecution(input: {
  job: ProductionJob;
  attempt: number;
  status: z.infer<typeof stageExecutionStatusSchema>;
  at: string;
  actorId?: string;
  outputRef?: string;
  executionClass?: "standard" | "authorized_recovery";
  recoveryAuthorizationId?: string;
  failure?: {
    code: string;
    detail: string;
    providerStarted?: boolean;
    providerResponded?: boolean;
  };
}): ProductionStageExecution {
  const { job, attempt, at } = input;
  const classified = input.failure
    ? classifyStageFailure({
        code: input.failure.code,
        providerStarted: input.failure.providerStarted ?? false,
        providerResponded: input.failure.providerResponded ?? false,
      })
    : undefined;
  const rawId = createHash("sha256").update(`${job.id}|${job.stage}|${attempt}`).digest("hex");
  const id = `${rawId.slice(0, 8)}-${rawId.slice(8, 12)}-4${rawId.slice(13, 16)}-a${rawId.slice(17, 20)}-${rawId.slice(20, 32)}`;
  return productionStageExecutionSchema.parse({
    id,
    executionId: stageExecutionId(job, attempt),
    productionId: job.id,
    candidateId: job.selectedCandidateId,
    storyId: job.storyBinding?.storyId,
    stage: job.stage,
    attempt,
    inputHash: stageInputHash(job),
    inputRevision: job.storyBinding?.revision,
    outputRef: input.outputRef,
    executionClass: input.executionClass ?? "standard",
    recoveryAuthorizationId: input.recoveryAuthorizationId,
    actorId: input.actorId,
    status: input.status === "blocked" ? "blocked" : (classified?.status ?? input.status),
    queuedAt: at,
    startedAt: input.status === "running" ? at : undefined,
    completedAt: input.status === "completed" ? at : undefined,
    failedAt: classified ? at : undefined,
    failureCategory: classified?.category,
    errorCode: input.failure?.code,
    detail: input.failure?.detail,
    retryEligible: classified?.retryEligible ?? false,
    createdAt: at,
    updatedAt: at,
  });
}

export function classifyStageFailure(input: {
  code: string;
  providerStarted: boolean;
  providerResponded?: boolean;
}): {
  status: "failed" | "uncertain";
  category: z.infer<typeof stageFailureCategorySchema>;
  retryEligible: boolean;
} {
  const code = input.code.toUpperCase();
  if (input.providerResponded)
    return { status: "failed", category: "provider", retryEligible: false };
  if (input.providerStarted && /PROVIDER|TIMEOUT|CONNECTION|EMPTY_OUTPUT|INVALID_MODEL/.test(code))
    return { status: "uncertain", category: "provider", retryEligible: false };
  if (/AUTH|CREDENTIAL|CONFIG|MODEL_UNAVAILABLE/.test(code))
    return { status: "failed", category: "configuration", retryEligible: false };
  if (
    /FORBIDDEN|POLICY|RIGHTS|UNSUPPORTED|EVIDENCE_NOT_READY|EVIDENCE_INSUFFICIENT|DRAFT_INPUTS|DRAFT_STALE|MEDIA_NOT_READY|VISUAL_NOT_READY/.test(
      code,
    )
  )
    return { status: "failed", category: "policy", retryEligible: false };
  if (/CONTRADICT|CITATION|CLAIM|EVIDENCE|MEDIA/.test(code))
    return { status: "failed", category: "content", retryEligible: false };
  if (/REDIS|MONGO|DATABASE|NETWORK|QUEUE|WORKER|STALLED/.test(code))
    return { status: "failed", category: "infrastructure", retryEligible: true };
  if (input.providerStarted)
    return { status: "uncertain", category: "provider", retryEligible: false };
  return { status: "failed", category: "unknown", retryEligible: true };
}

export function presentStageExecution(
  execution: ProductionStageExecution,
): ProductionStageExecution {
  if (execution.status !== "uncertain" || !execution.providerRequestId) return execution;
  return {
    ...execution,
    status: "failed",
    failureCategory: "provider",
    retryEligible: false,
    detail:
      execution.errorCode === "INVALID_MODEL_OUTPUT"
        ? "The provider returned a response, but it did not pass the required output validation. This attempt cannot be retried."
        : execution.detail,
  };
}
