import { currentStaff } from "@/modules/newsroom/auth";
import { consumeOwnerReviewLink } from "@/modules/newsroom/review-links";

export async function GET(request: Request) {
  const actor = await currentStaff();
  if (!actor || actor.role !== "super_admin")
    return Response.redirect(new URL("/newsroom/sign-in", request.url), 303);
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const storyId = await consumeOwnerReviewLink(token, actor);
  if (!storyId)
    return new Response(
      "Review link is invalid, expired, or already used. Ask the editor for a new link.",
      { status: 410, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } },
    );
  return Response.redirect(new URL(`/newsroom/story/${storyId}/review`, request.url), 303);
}
