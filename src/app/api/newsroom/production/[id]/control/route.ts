import { newsroomError, staffMutation } from "@/modules/newsroom/http";
import {
  getProductionJob,
  getProductionControl,
  getProductionPauseOverride,
  grantProductionPauseOverride,
  revokeProductionPauseOverride,
  setProductionPaused,
  setProductionStagePaused,
} from "@/modules/production/store";
import { productionStageSchema } from "@/modules/production/workflow";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(_request);
  if (auth.error) return auth.error;
  const id = (await params).id;
  if (!(await getProductionJob(id))) return Response.json({ code: "NOT_FOUND" }, { status: 404 });
  return Response.json(
    { ...(await getProductionControl(id)), automationOverride: await getProductionPauseOverride() },
    {
      headers: { "Cache-Control": "no-store" },
    },
  );
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const id = (await params).id;
    if (!(await getProductionJob(id))) throw new Error("NOT_FOUND");
    const body: unknown = await request.json();
    if (
      body &&
      typeof body === "object" &&
      "operation" in body &&
      (body.operation === "grant_pause_override" || body.operation === "revoke_pause_override")
    ) {
      if (!("reason" in body) || typeof body.reason !== "string")
        throw new Error("INVALID_REQUEST");
      if (body.operation === "grant_pause_override") {
        const automationOverride = await grantProductionPauseOverride({
          productionId: id,
          reason: body.reason,
          actor: auth.actor,
        });
        return Response.json({ automationOverride }, { headers: { "Cache-Control": "no-store" } });
      }
      await revokeProductionPauseOverride({
        productionId: id,
        reason: body.reason,
        actor: auth.actor,
      });
      return Response.json(
        { automationOverride: null },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (
      !body ||
      typeof body !== "object" ||
      !("paused" in body) ||
      typeof body.paused !== "boolean" ||
      !("reason" in body) ||
      typeof body.reason !== "string"
    )
      throw new Error("INVALID_REQUEST");
    if ("stage" in body) {
      const stage = productionStageSchema.parse(body.stage);
      const control = await setProductionStagePaused({
        productionId: id,
        stage,
        paused: body.paused,
        reason: body.reason,
        actor: auth.actor,
      });
      return Response.json(control, { headers: { "Cache-Control": "no-store" } });
    }
    const control = await setProductionPaused({
      productionId: id,
      paused: body.paused,
      reason: body.reason,
      actor: auth.actor,
    });
    return Response.json(control, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
