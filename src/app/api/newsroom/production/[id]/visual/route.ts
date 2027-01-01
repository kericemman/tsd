import { z } from "zod";
import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import { currentStaff } from "@/modules/newsroom/auth";
import {
  completeVisual,
  createVisual,
  getVisualPack,
  reviewVisual,
  skipVisual,
} from "@/modules/production/visual-store";

const schema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("skip"), rationale: z.string().trim().min(10).max(500) }),
  z.object({ type: z.literal("generate"), concept: z.string().trim().min(15).max(500) }),
  z.object({
    type: z.literal("review"),
    approved: z.boolean(),
    note: z.string().trim().min(10).max(500),
  }),
  z.object({ type: z.literal("complete") }),
]);

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await currentStaff();
  if (!actor?.active || !["super_admin", "editor", "researcher"].includes(actor.role))
    return new Response(null, { status: 404 });
  const pack = await getVisualPack((await params).id);
  return Response.json({ pack }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const input = schema.parse(await readJson(request));
    const { id } = await params;
    const pack =
      input.type === "skip"
        ? await skipVisual(id, auth.actor, input.rationale)
        : input.type === "generate"
          ? await createVisual(id, auth.actor, input.concept)
          : input.type === "review"
            ? await reviewVisual(id, auth.actor, input.approved, input.note)
            : await completeVisual(id, auth.actor);
    return Response.json({ pack }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
