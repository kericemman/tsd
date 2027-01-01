import { currentStaff } from "@/modules/newsroom/auth";
import { visualAsset } from "@/modules/production/visual-store";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await currentStaff();
  if (!actor?.active || !["super_admin", "editor", "researcher"].includes(actor.role))
    return new Response(null, { status: 404 });
  const { id } = await params;
  const bytes = await visualAsset(id);
  if (!bytes) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline; filename=tdag-illustration.png",
    },
  });
}
