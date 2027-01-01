import { currentStaff } from "@/modules/newsroom/auth";
import { readJson, staffMutation } from "@/modules/newsroom/http";
import { getEditorialProfile, saveEditorialProfile } from "@/modules/production/editorial-profile";
import { ZodError } from "zod";

export async function GET() {
  const actor = await currentStaff();
  if (!actor?.active || actor.role !== "super_admin")
    return Response.json({ code: "FORBIDDEN" }, { status: 403 });
  return Response.json(
    { profile: await getEditorialProfile() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export async function PATCH(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  if (auth.actor.role !== "super_admin")
    return Response.json({ code: "FORBIDDEN" }, { status: 403 });
  try {
    return Response.json({
      profile: await saveEditorialProfile(await readJson(request), auth.actor),
    });
  } catch (error) {
    return Response.json(
      {
        code:
          error instanceof ZodError
            ? "INVALID_INPUT"
            : error instanceof Error && error.message === "VERSION_CONFLICT"
              ? "VERSION_CONFLICT"
              : "SAVE_FAILED",
      },
      {
        status:
          error instanceof ZodError
            ? 400
            : error instanceof Error && error.message === "VERSION_CONFLICT"
              ? 409
              : 503,
      },
    );
  }
}
