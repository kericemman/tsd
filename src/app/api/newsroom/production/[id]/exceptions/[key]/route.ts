import { newsroomError, readJson, staffMutation } from "@/modules/newsroom/http";
import {
  applyManagedExceptionAction,
  getManagedException,
  managedExceptionActionSchema,
  retryManagedStage,
} from "@/modules/production/managed-exceptions";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; key: string }> },
) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const { id, key } = await params;
    const exception = await getManagedException(key);
    if (!exception || exception.productionId !== id) throw new Error("EXCEPTION_NOT_FOUND");
    const action = managedExceptionActionSchema.parse(await readJson(request));
    if (action.action === "retry") {
      const saved = await retryManagedStage({
        key,
        actor: auth.actor,
        reason: action.reason,
        artifactRefs: action.artifactRefs,
      });
      return Response.json(saved, { headers: { "Cache-Control": "no-store" } });
    }
    const saved = await applyManagedExceptionAction({ key, actor: auth.actor, action });
    return Response.json(saved, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return newsroomError(error);
  }
}
