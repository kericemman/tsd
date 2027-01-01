import { currentStaff } from "@/modules/newsroom/auth";
import { newsroomError, staffMutation } from "@/modules/newsroom/http";
import { enqueueProductionDraft, getDraftPack } from "@/modules/production/draft-agent";
import { getProductionJob } from "@/modules/production/store";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await currentStaff();
  if (!actor?.active || !["super_admin", "editor", "researcher"].includes(actor.role))
    return new Response(null, { status: 404 });
  const { id } = await params;
  const [job, pack] = await Promise.all([getProductionJob(id), getDraftPack(id)]);
  if (!job) return new Response(null, { status: 404 });
  return Response.json(
    { stage: job.stage, state: job.state, issue: job.issue, pack },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const result = await enqueueProductionDraft((await params).id, auth.actor);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
