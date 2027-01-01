import { z } from "zod";
import { staffMutation, readJson, newsroomError } from "@/modules/newsroom/http";
import { selectProductionJob } from "@/modules/production/store";

const selectionSchema = z.object({
  candidateId: z.uuid(),
  clusterId: z.uuid().optional(),
});

export async function POST(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const selection = selectionSchema.parse(await readJson(request));
    const job = await selectProductionJob(selection, auth.actor);
    return Response.json(
      { id: job.id, state: job.state, stage: job.stage },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof z.ZodError)
      return Response.json({ code: "INVALID_INPUT" }, { status: 400 });
    return newsroomError(error);
  }
}
