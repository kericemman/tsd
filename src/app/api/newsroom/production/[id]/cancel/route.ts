import { newsroomError, staffMutation } from "@/modules/newsroom/http";
import {
  acknowledgeProductionCancellation,
  getProductionJob,
  requestProductionCancellation,
} from "@/modules/production/store";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object") throw new Error("INVALID_REQUEST");
    const id = (await params).id;
    if ("acknowledge" in body && body.acknowledge === true) {
      if (!["super_admin", "editor"].includes(auth.actor.role)) throw new Error("FORBIDDEN");
      const current = await getProductionJob(id);
      if (!current) throw new Error("NOT_FOUND");
      if (!(await acknowledgeProductionCancellation(id, current.stage)))
        throw new Error("CANCELLATION_NOT_REQUESTED");
      return Response.json(await getProductionJob(id), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (!("note" in body) || typeof body.note !== "string") throw new Error("INVALID_REQUEST");
    const job = await requestProductionCancellation({
      productionId: id,
      note: body.note,
      actor: auth.actor,
    });
    return Response.json(job, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
