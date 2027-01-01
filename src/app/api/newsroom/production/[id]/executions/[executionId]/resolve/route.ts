import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import { resolveProductionExecutionException } from "@/modules/production/store";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; executionId: string }> },
) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    if (!["editor", "super_admin"].includes(auth.actor.role)) throw new Error("FORBIDDEN");
    const { id, executionId } = await params;
    const body = await readJson(request);
    if (
      !body ||
      typeof body !== "object" ||
      !("action" in body) ||
      body.action !== "confirm_not_executed" ||
      !("note" in body) ||
      typeof body.note !== "string"
    )
      throw new Error("INVALID_REQUEST");
    await resolveProductionExecutionException({
      productionId: id,
      executionId,
      action: body.action,
      note: body.note,
      actor: auth.actor,
    });
    return Response.json(
      { ok: true, productionId: id },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return newsroomError(error);
  }
}
