import { createHash } from "node:crypto";
import type { StaffActor } from "@/modules/newsroom/policy";
import { getCurrentCitationAudit } from "@/modules/newsroom/citation-audit-store";
import { getNewsroomStory } from "@/modules/newsroom/store";
import { getDraftPack } from "./draft-agent";
import { editorialExceptions } from "./editorial-exceptions";
import { validateEditorialDecisions, type EditorialDecision } from "./editorial-decisions";
import { getMediaPack } from "./media-store";
import { getProductionJob, transitionProductionJob } from "./store";
import { getVisualPack } from "./visual-store";
import { stageInputHash, type ProductionJob } from "./workflow";

export async function completeEditorialHandoff(
  jobId: string,
  actor: StaffActor,
  input: {
    note: string;
    originalityChecked: boolean;
    legalRiskChecked: boolean;
    decisions: EditorialDecision[];
  },
): Promise<ProductionJob> {
  if (!actor.active || !["editor", "super_admin"].includes(actor.role))
    throw new Error("FORBIDDEN");
  const note = input.note.trim();
  if (!input.originalityChecked || !input.legalRiskChecked || note.length < 20 || note.length > 500)
    throw new Error("EDITOR_REVIEW_REQUIRED");
  const job = await getProductionJob(jobId);
  if (!job) throw new Error("NOT_FOUND");
  if (job.stage !== "editorial_review" || job.state !== "queued")
    throw new Error("EDITORIAL_STAGE_UNAVAILABLE");
  const story = job.storyBinding ? await getNewsroomStory(job.storyBinding.storyId) : null;
  const [audit, media, visual, draft] = await Promise.all([
    story ? getCurrentCitationAudit(story.id) : null,
    getMediaPack(job.id),
    getVisualPack(job.id),
    getDraftPack(job.id),
  ]);
  const issues = editorialExceptions({ job, story, audit, media, visual, draft });
  if (issues.some((issue) => issue.blocking)) throw new Error("EDITORIAL_ISSUES_BLOCKING");
  const decisions = validateEditorialDecisions(issues, input.decisions);
  const started = await transitionProductionJob({
    id: job.id,
    expectedVersion: job.version,
    command: { type: "start" },
    actor,
  });
  try {
    return await transitionProductionJob({
      id: started.id,
      expectedVersion: started.version,
      command: {
        type: "complete",
        editorId: actor.id,
        output: {
          stage: "editorial_review",
          artifactRef: `story:${story!.id}:revision:${story!.revision}`,
          inputHash: stageInputHash(started),
          outputHash: createHash("sha256")
            .update(
              JSON.stringify({
                storyId: story!.id,
                revision: story!.revision,
                auditId: audit!.id,
                editorId: actor.id,
                note,
                originalityChecked: true,
                legalRiskChecked: true,
                decisions,
              }),
            )
            .digest("hex"),
          agentVersion: "human-editor-exception-review-v1",
          warnings: issues
            .filter((issue) => !issue.blocking)
            .map((issue) => issue.message)
            .slice(0, 30),
          reviewNote: note,
          reviewChecks: { originalityChecked: true, legalRiskChecked: true },
          reviewDecisions: decisions,
          reviewedBy: actor.id,
          completedAt: new Date().toISOString(),
        },
      },
      actor,
    });
  } catch (error) {
    try {
      await transitionProductionJob({
        id: started.id,
        expectedVersion: started.version,
        command: {
          type: "attention",
          code: "EDITORIAL_RECHECK_REQUIRED",
          detail: "The story changed during sign-off. Check the latest version and retry.",
        },
        actor,
      });
    } catch {
      // A concurrent transition may already have moved the job; preserve its result.
    }
    throw error;
  }
}
