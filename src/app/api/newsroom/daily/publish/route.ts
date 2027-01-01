import { z } from "zod";
import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import { publishDaily } from "@/modules/daily/publish";

export const maxDuration = 120;

const schema = z.object({
  runId: z.uuid(),
  sendEmail: z.boolean(),
  stories: z
    .array(
      z.object({
        itemId: z.uuid(),
        revision: z.number().int().positive(),
        useSourcePicture: z.boolean(),
      }),
    )
    .max(6),
});

export async function POST(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    return Response.json(await publishDaily(schema.parse(await readJson(request)), auth.actor));
  } catch (error) {
    return newsroomError(error);
  }
}
