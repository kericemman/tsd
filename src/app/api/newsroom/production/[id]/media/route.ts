import { z } from "zod";
import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import {
  completeMediaDiscovery,
  declineMediaCover,
  discoverOfficialMedia,
  reviewMediaCandidate,
} from "@/modules/production/media-store";

const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("discover") }),
  z.object({
    type: z.literal("review"),
    candidateId: z.uuid(),
    rightsStatus: z.enum(["approved", "rejected"]),
    credit: z.string().trim().max(300),
    permissionBasis: z.string().trim().max(500),
    reviewNote: z.string().trim().max(500),
    select: z.boolean(),
  }),
  z.object({ type: z.literal("complete") }),
  z.object({ type: z.literal("no_cover"), note: z.string().trim().min(10).max(500) }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const parsed = actionSchema.safeParse(await readJson(request));
    if (!parsed.success)
      return Response.json(
        {
          code: "INVALID_INPUT",
          fields: parsed.error.issues.map((issue) => ({
            field: issue.path.join(".") || "type",
            code: issue.code,
          })),
        },
        { status: 400 },
      );
    const input = parsed.data;
    const { id } = await params;
    const pack =
      input.type === "discover"
        ? await discoverOfficialMedia(id, auth.actor)
        : input.type === "review"
          ? await reviewMediaCandidate(id, auth.actor, input)
          : input.type === "no_cover"
            ? await declineMediaCover(id, auth.actor, input.note)
            : await completeMediaDiscovery(id, auth.actor);
    return Response.json({ pack }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
