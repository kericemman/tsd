import type { StaffActor } from "@/modules/newsroom/policy";
import { enqueueProductionDraft } from "./draft-agent";
import { getVisualPack, createVisual } from "./visual-store";
import { getProductionJob, listStageExecutions, transitionProductionJob } from "./store";
import { enqueueProductionResearch } from "./research-agent";
import type { ProductionStage } from "./workflow";

export async function retryProductionStage(input: {
  productionId: string;
  stage: string;
  executionId?: string;
  actor: StaffActor;
  queueName?: string;
}): Promise<void> {
  if (!input.actor.active || !["super_admin", "editor"].includes(input.actor.role))
    throw new Error("FORBIDDEN");
  const job = await getProductionJob(input.productionId);
  if (!job || job.stage !== input.stage) throw new Error("STAGE_NO_LONGER_CURRENT");
  const executions = await listStageExecutions(job.id);
  const execution = executions.find(
    (item) => item.executionId === input.executionId && item.stage === job.stage,
  );
  if (!execution) throw new Error("EXECUTION_NOT_FOUND");
  if (execution.status === "uncertain") throw new Error("PROVIDER_OUTCOME_UNCERTAIN");
  const preProviderInterruption =
    execution.status === "blocked" &&
    execution.errorCode === "WORKER_INTERRUPTED" &&
    !execution.providerStartedAt;
  if (!execution.retryEligible && !preProviderInterruption)
    throw new Error("STAGE_RETRY_NOT_ALLOWED");
  const note = `Reviewed ${execution.errorCode ?? execution.status}; retry requested by authorized staff.`;
  if (job.state === "needs_attention" && preProviderInterruption)
    await transitionProductionJob({
      id: job.id,
      expectedVersion: job.version,
      command: { type: "retry", actorId: input.actor.id, note },
      actor: input.actor,
    });
  if (job.stage === "research") {
    await enqueueProductionResearch(job.id, input.actor);
    return;
  }
  if (job.stage === "draft") {
    await enqueueProductionDraft(job.id, input.actor);
    return;
  }
  if (job.stage === "visual_creation") {
    const visual = await getVisualPack(job.id);
    if (!visual?.concept) throw new Error("VISUAL_CONCEPT_UNAVAILABLE");
    await createVisual(job.id, input.actor, visual.concept, input.queueName);
    return;
  }
  throw new Error("STAGE_RETRY_NOT_SUPPORTED");
}
