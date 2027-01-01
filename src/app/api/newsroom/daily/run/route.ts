import { newsroomError, staffMutation } from "@/modules/newsroom/http";
import { requestDailyRun } from "@/modules/daily/store";

export async function POST(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    await requestDailyRun(auth.actor);
    return Response.json({ requested: true }, { status: 202 });
  } catch (error) {
    return newsroomError(error);
  }
}
