import { z } from "zod";
import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import { completeEditorialHandoff } from "@/modules/production/editorial-handoff";
import { editorialDecisionSchema } from "@/modules/production/editorial-decisions";

const inputSchema = z.object({
  note: z.string().trim().min(20).max(500),
  originalityChecked: z.literal(true),
  legalRiskChecked: z.literal(true),
  decisions: z.array(editorialDecisionSchema).max(30),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const input = inputSchema.parse(await readJson(request));
    const job = await completeEditorialHandoff((await params).id, auth.actor, input);
    return Response.json({ job }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
