import { staffMutation, newsroomError } from "@/modules/newsroom/http";
import { runCitationAudit } from "@/modules/newsroom/citation-audit-store";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const report = await runCitationAudit((await params).id, auth.actor);
    return Response.json({ report }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
