import type { StaffActor } from "@/modules/newsroom/policy";
import { getAutomationSettings } from "@/modules/automation/store";
import { getStaffById } from "@/modules/newsroom/store";
import { getCurrentStageExecution, getProductionJob, listRecentProductionJobs } from "./store";
import type { AutomationSettingsValues } from "@/modules/automation/settings";

export function automaticDraftEnabled(
  settings: Pick<
    AutomationSettingsValues,
    "automationEnabled" | "globalPaused" | "paidAiExecutionEnabled" | "dailyAiBudgetCents"
  >,
  flag: string | undefined,
): boolean {
  return (
    flag === "true" &&
    settings.automationEnabled &&
    !settings.globalPaused &&
    settings.paidAiExecutionEnabled &&
    settings.dailyAiBudgetCents > 0
  );
}

/** Automatic drafting is opt-in and obeys the global emergency pause. */
export async function mayQueueAutomaticDraft(actor: StaffActor): Promise<boolean> {
  if (!actor.active || !["super_admin", "editor"].includes(actor.role)) return false;
  if (process.env.TSD_AUTOMATIC_DRAFT_ENABLED !== "true") return false;
  const settings = await getAutomationSettings();
  return automaticDraftEnabled(settings, process.env.TSD_AUTOMATIC_DRAFT_ENABLED);
}

/** Resume eligible drafts after a worker restart or a completed visual stage. */
export async function reconcileAutomaticDrafts(): Promise<void> {
  const settings = await getAutomationSettings();
  if (!automaticDraftEnabled(settings, process.env.TSD_AUTOMATIC_DRAFT_ENABLED)) return;
  const { enqueueProductionDraft, getDraftPack } = await import("./draft-agent");
  // Owner-requested revisions are explicitly scoped to the existing story.
  // The draft queue still requires a short-lived, single-use authorization.
  for (const job of await listRecentProductionJobs(100)) {
    try {
      const request = job.revisionRequests?.at(-1);
      if (
        request &&
        job.state === "queued" &&
        ["research", "media_discovery", "visual_creation"].includes(job.stage)
      ) {
        const actor = await getStaffById(request.actorId);
        if (!actor?.active || actor.role !== "super_admin") continue;
        if (job.stage === "research") {
          const { enqueueProductionResearch } = await import("./research-agent");
          const execution = await getCurrentStageExecution(job.id, "research");
          if (!execution?.queueJobId && !execution?.providerStartedAt)
            await enqueueProductionResearch(job.id, actor);
          continue;
        }
        if (job.stage === "media_discovery") {
          const { reuseApprovedRevisionMedia } = await import("./media-store");
          await reuseApprovedRevisionMedia(job.id);
          continue;
        }
        const { reuseApprovedRevisionVisual } = await import("./visual-store");
        await reuseApprovedRevisionVisual(job.id);
        continue;
      }
      if (
        request &&
        job.state === "queued" &&
        job.stage === "draft" &&
        request.categories.every((category) =>
          ["cover", "inline_media", "video"].includes(category),
        )
      ) {
        const { finishRevisionMedia } = await import("./media-revision");
        await finishRevisionMedia(job.id);
        continue;
      }
      if (request && job.stage === "citation" && job.state === "queued" && job.storyBinding) {
        const { prepareRevisionCitationAudit } =
          await import("@/modules/newsroom/citation-audit-store");
        await prepareRevisionCitationAudit(job.storyBinding.storyId, job.storyBinding.revision);
      }
      if (
        !request ||
        job.stage !== "draft" ||
        job.state !== "queued" ||
        job.storyBinding?.revision !== request.revision
      )
        continue;
      const actor = await getStaffById(request.actorId);
      if (!actor?.active || actor.role !== "super_admin") continue;
      const execution = await getCurrentStageExecution(job.id, "draft");
      if (execution?.draftAuthorization || execution?.providerStartedAt) continue;
      await enqueueProductionDraft(job.id, actor);
    } catch (error) {
      // One blocked revision must not prevent other stories from progressing.
      process.stderr.write(
        JSON.stringify({
          queue: "revision-coordinator",
          productionId: job.id,
          code:
            error instanceof Error && /^[A-Z_]+$/.test(error.message)
              ? error.message
              : "REVISION_COORDINATION_FAILED",
        }) + "\n",
      );
    }
  }
  for (const job of await listRecentProductionJobs(100)) {
    if (job.stage !== "draft" || job.state !== "queued") continue;
    // Automatic selections use the active owner who enabled the policy.
    // The existing single-use execution authorization still fences the call.
    const actor = await getStaffById(
      job.selectedBy === "system:automation" ? settings.updatedBy : job.selectedBy,
    );
    if (!actor || !(await mayQueueAutomaticDraft(actor)) || (await getDraftPack(job.id))) continue;
    const latest = await getProductionJob(job.id);
    if (latest?.version !== job.version) continue;
    const execution = await getCurrentStageExecution(job.id, "draft");
    if (execution?.draftAuthorization || execution?.providerStartedAt) continue;
    await enqueueProductionDraft(job.id, actor);
  }
}
