import { z } from "zod";
import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import { completeCitationHandoff } from "@/modules/production/citation-handoff";

const inputSchema = z.object({
  note: z.string().trim().min(10).max(500),
  sourceReviewConfirmed: z.literal(true),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const input = inputSchema.parse(await readJson(request));
    const job = await completeCitationHandoff((await params).id, auth.actor, input);
    return Response.json({ job }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
