import { staffMutation, newsroomError } from "@/modules/newsroom/http";
import { createOwnerReviewLink } from "@/modules/newsroom/review-links";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const url = await createOwnerReviewLink((await params).id, auth.actor);
    return Response.json(
      { url },
      { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } },
    );
  } catch (error) {
    return newsroomError(error);
  }
}
