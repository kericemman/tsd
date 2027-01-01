import { newsroomError, staffMutation } from "@/modules/newsroom/http";
import { getNewsroomStory, transitionStory } from "@/modules/newsroom/store";
import { runCitationAudit } from "@/modules/newsroom/citation-audit-store";
import { getProductionJob, transitionProductionJob } from "@/modules/production/store";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  if (!["super_admin", "editor"].includes(auth.actor.role))
    return Response.json({ code: "FORBIDDEN" }, { status: 403 });
  try {
    const job = await getProductionJob((await params).id);
    if (!job?.storyBinding || job.stage !== "editorial_review" || job.state !== "queued")
      throw new Error("STORY_REBOUND_NOT_AVAILABLE");
    let story = await getNewsroomStory(job.storyBinding.storyId);
    if (
      !story ||
      (story.revision !== job.storyBinding.revision &&
        !(story.status === "ready_for_review" && story.revision === job.storyBinding.revision + 1))
    )
      throw new Error("STORY_REVISION_CHANGED");
    if (story.status === "editorial_review")
      story = await transitionStory(story.id, story.revision, "ready_for_review", auth.actor);
    else if (story.status !== "ready_for_review") throw new Error("STATUS_LOCKED");
    await runCitationAudit(story.id, auth.actor);
    const next = await transitionProductionJob({
      id: job.id,
      expectedVersion: job.version,
      actor: auth.actor,
      command: {
        type: "bind_story_revision",
        resumeEditorial: true,
        actorId: auth.actor.id,
        storyBinding: { storyId: story.id, revision: story.revision },
        note: "Editor prepared the current story revision for sign-off.",
      },
    });
    return Response.json({ job: next }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
