import { newsroomError, staffMutation } from "@/modules/newsroom/http";
import { addStarterSources } from "@/modules/daily/starter-sources";

export async function POST(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    return Response.json({ added: await addStarterSources(auth.actor) });
  } catch (error) {
    return newsroomError(error);
  }
}
