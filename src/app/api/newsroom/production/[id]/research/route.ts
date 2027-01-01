import { enqueueProductionResearch } from "@/modules/production/research-agent";
import { newsroomError, staffMutation } from "@/modules/newsroom/http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const result = await enqueueProductionResearch((await params).id, auth.actor);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
