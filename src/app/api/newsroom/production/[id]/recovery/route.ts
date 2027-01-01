import { z } from "zod";
import {
  authorizeResearchRecovery,
  queueResearchRecovery,
  revokeResearchRecovery,
} from "@/modules/production/research-recovery";
import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";

const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("authorize"), reason: z.string().trim().min(12).max(500) }),
  z.object({ action: z.literal("execute"), authorizationId: z.uuid() }),
  z.object({
    action: z.literal("revoke"),
    authorizationId: z.uuid(),
    reason: z.string().trim().min(12).max(500),
  }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const parsed = requestSchema.safeParse(await readJson(request));
    if (!parsed.success)
      return Response.json({ code: "INVALID_RECOVERY_REQUEST" }, { status: 400 });
    const input = parsed.data;
    const productionId = (await params).id;
    const result =
      input.action === "authorize"
        ? await authorizeResearchRecovery({ productionId, reason: input.reason, actor: auth.actor })
        : input.action === "execute"
          ? await queueResearchRecovery({
              productionId,
              authorizationId: input.authorizationId,
              actor: auth.actor,
            })
          : await revokeResearchRecovery({
              productionId,
              authorizationId: input.authorizationId,
              reason: input.reason,
              actor: auth.actor,
            });
    return Response.json({ ok: true, result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
