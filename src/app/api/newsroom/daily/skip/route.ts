import { z } from "zod";
import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import { skipDailyStory } from "@/modules/daily/publish";

const schema = z.object({ runId: z.uuid(), itemId: z.uuid() });

export async function POST(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const { runId, itemId } = schema.parse(await readJson(request));
    await skipDailyStory(runId, itemId, auth.actor);
    return Response.json({ skipped: true });
  } catch (error) {
    return newsroomError(error);
  }
}
