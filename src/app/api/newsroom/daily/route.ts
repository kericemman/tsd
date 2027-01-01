import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import { saveDailySettings } from "@/modules/daily/store";

export async function PATCH(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const settings = await saveDailySettings(await readJson(request), auth.actor);
    return Response.json({ settings });
  } catch (error) {
    return newsroomError(error);
  }
}
