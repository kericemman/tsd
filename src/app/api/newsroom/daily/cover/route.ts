import { z } from "zod";
import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import { replaceDailyCover } from "@/modules/daily/cover";

const schema = z.object({
  runId: z.uuid(),
  itemId: z.uuid(),
  revision: z.number().int().positive(),
  from: z.enum(["source", "ai"]),
});

export async function POST(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    await replaceDailyCover(schema.parse(await readJson(request)), auth.actor);
    return Response.json({ saved: true });
  } catch (error) {
    return newsroomError(error);
  }
}
