import { newsroomError, staffMutation } from "@/modules/newsroom/http";
import { getProductionJob, transitionProductionJob } from "@/modules/production/store";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  if (!["editor", "super_admin"].includes(auth.actor.role))
    return Response.json({ code: "FORBIDDEN" }, { status: 403 });
  try {
    const job = await getProductionJob((await params).id);
    if (!job) throw new Error("NOT_FOUND");
    if (job.stage !== "editorial_review" || job.state !== "needs_attention")
      throw new Error("EDITORIAL_STAGE_UNAVAILABLE");
    const next = await transitionProductionJob({
      id: job.id,
      expectedVersion: job.version,
      command: {
        type: "retry",
        actorId: auth.actor.id,
        note: "Retry editor review after checking issues",
      },
      actor: auth.actor,
    });
    return Response.json({ job: next }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
