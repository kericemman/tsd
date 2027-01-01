import { newsroomError, staffMutation } from "@/modules/newsroom/http";
import { getNewsroomStory } from "@/modules/newsroom/store";
import { getProductionJob, transitionProductionJob } from "@/modules/production/store";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  if (!["super_admin", "editor"].includes(auth.actor.role))
    return Response.json({ code: "FORBIDDEN" }, { status: 403 });
  try {
    const job = await getProductionJob((await params).id);
    if (!job?.storyBinding) throw new Error("STORY_BINDING_REQUIRED");
    if (
      !["citation", "editorial_review"].includes(job.stage) ||
      !["queued", "needs_attention"].includes(job.state)
    )
      throw new Error("STORY_REBOUND_NOT_AVAILABLE");
    const story = await getNewsroomStory(job.storyBinding.storyId);
    if (!story || story.revision <= job.storyBinding.revision)
      throw new Error("STORY_REVISION_UNCHANGED");
    const next = await transitionProductionJob({
      id: job.id,
      expectedVersion: job.version,
      command: {
        type: "bind_story_revision",
        actorId: auth.actor.id,
        storyBinding: { storyId: story.id, revision: story.revision },
        note: `Rebind after editing story to revision ${story.revision}`,
      },
      actor: auth.actor,
    });
    return Response.json({ job: next }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
