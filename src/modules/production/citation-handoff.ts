import { createHash } from "node:crypto";
import type { StaffActor } from "@/modules/newsroom/policy";
import type { CitationAudit } from "@/modules/newsroom/citation-audit";
import { getCurrentCitationAudit } from "@/modules/newsroom/citation-audit-store";
import { getNewsroomStory, transitionStory } from "@/modules/newsroom/store";
import { prepareRevisionCitationAudit } from "@/modules/newsroom/citation-audit-store";
import { getProductionJob, transitionProductionJob } from "./store";
import { stageInputHash, type ProductionJob } from "./workflow";

export function citationHandoffIssues(job: ProductionJob, report: CitationAudit | null): string[] {
  if (job.stage !== "citation" || job.state !== "queued") return ["CITATION_STAGE_UNAVAILABLE"];
  if (!job.storyBinding) return ["STORY_BINDING_REQUIRED"];
  if (
    !report ||
    report.storyId !== job.storyBinding.storyId ||
    report.revision !== job.storyBinding.revision
  )
    return ["CURRENT_AUDIT_REQUIRED"];
  if (report.findings.some((finding) => finding.severity === "blocking"))
    return ["CITATION_FINDINGS_BLOCKING"];
  return [];
}

export async function completeCitationHandoff(
  jobId: string,
  actor: StaffActor,
  input: { note: string; sourceReviewConfirmed: boolean },
): Promise<ProductionJob> {
  if (!actor.active || !["super_admin", "editor"].includes(actor.role))
    throw new Error("FORBIDDEN");
  const note = input.note.trim();
  if (!input.sourceReviewConfirmed || note.length < 10 || note.length > 500)
    throw new Error("EDITOR_REVIEW_REQUIRED");
  const job = await getProductionJob(jobId);
  if (!job) throw new Error("NOT_FOUND");
  const report = job.storyBinding && (await getCurrentCitationAudit(job.storyBinding.storyId));
  const issue = citationHandoffIssues(job, report || null)[0];
  if (issue) throw new Error(issue);
  const currentReport = report!;
  const started = await transitionProductionJob({
    id: job.id,
    expectedVersion: job.version,
    command: { type: "start" },
    actor,
  });
  const next = await transitionProductionJob({
    id: started.id,
    expectedVersion: started.version,
    command: {
      type: "complete",
      output: {
        stage: "citation",
        artifactRef: `citationAudit:${currentReport.id}`,
        inputHash: stageInputHash(started),
        outputHash: createHash("sha256")
          .update(`${currentReport.id}:${actor.id}:${note}`)
          .digest("hex"),
        agentVersion: "human-citation-review-v1",
        warnings: currentReport.findings.map((finding) => finding.message).slice(0, 30),
        reviewNote: note,
        reviewedBy: actor.id,
        completedAt: new Date().toISOString(),
      },
    },
    actor,
  });
  if (next.revisionRequests?.length && next.storyBinding) {
    const story = await getNewsroomStory(next.storyBinding.storyId);
    if (!story || story.revision !== next.storyBinding.revision)
      throw new Error("STORY_REVISION_CHANGED");
    const ready =
      story.status === "editorial_review"
        ? await transitionStory(story.id, story.revision, "ready_for_review", actor)
        : story;
    await prepareRevisionCitationAudit(ready.id, ready.revision);
    return transitionProductionJob({
      id: next.id,
      expectedVersion: next.version,
      actor,
      command: {
        type: "bind_story_revision",
        actorId: actor.id,
        resumeEditorial: true,
        storyBinding: { storyId: ready.id, revision: ready.revision },
        note: "Prepare the revised story for human editorial sign-off.",
      },
    });
  }
  return next;
}
