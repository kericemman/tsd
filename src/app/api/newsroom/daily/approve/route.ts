import { z } from "zod";
import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import { approveDailyStory } from "@/modules/daily/publish";

const schema = z.object({
  runId: z.uuid(),
  itemId: z.uuid(),
  revision: z.number().int().positive(),
  approved: z.boolean(),
});

export async function POST(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const input = schema.parse(await readJson(request));
    await approveDailyStory(input, auth.actor);
    return Response.json({ approved: input.approved });
  } catch (error) {
    return newsroomError(error);
  }
}
