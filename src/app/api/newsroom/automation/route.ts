import { z } from "zod";
import { currentStaff } from "@/modules/newsroom/auth";
import { readJson, staffMutation, newsroomError } from "@/modules/newsroom/http";
import {
  getAutomationSettings,
  listAutomationChanges,
  updateAutomationSettings,
} from "@/modules/automation/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const actor = await currentStaff();
  if (!actor?.active) return Response.json({ code: "UNAUTHORIZED" }, { status: 401 });
  if (actor.role !== "super_admin") return Response.json({ code: "FORBIDDEN" }, { status: 403 });
  try {
    const [settings, changes] = await Promise.all([
      getAutomationSettings(),
      listAutomationChanges(),
    ]);
    return Response.json({ settings, changes }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ code: "AUTOMATION_SETTINGS_UNAVAILABLE" }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  if (auth.actor.role !== "super_admin")
    return Response.json({ code: "FORBIDDEN" }, { status: 403 });
  try {
    const payload = await readJson(request);
    const settings = await updateAutomationSettings(payload, auth.actor);
    return Response.json({ settings }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof z.ZodError)
      return Response.json({ code: "INVALID_SETTINGS" }, { status: 400 });
    if (error instanceof Error && error.message === "VERSION_CONFLICT")
      return Response.json({ code: "VERSION_CONFLICT" }, { status: 409 });
    if (error instanceof Error && error.message === "AUTOMATION_POLICY_NOT_ALLOWED")
      return Response.json({ code: error.message }, { status: 400 });
    return newsroomError(error);
  }
}
