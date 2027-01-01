import { currentStaff } from "@/modules/newsroom/auth";
import { canViewNewsroom } from "@/modules/newsroom/policy";
import { getMediaAsset } from "@/modules/media/store";
import { readPrivateObject } from "@/modules/media/r2-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await currentStaff();
  if (!actor?.active || !canViewNewsroom(actor.role)) return new Response(null, { status: 404 });
  const asset = await getMediaAsset((await params).id).catch(() => null);
  if (
    !asset ||
    asset.provider !== "cloudflare_r2" ||
    asset.uploadStatus !== "uploaded" ||
    asset.processingStatus !== "ready" ||
    !asset.optimizedObjectKey
  )
    return new Response(null, { status: 404 });
  try {
    const bytes = await readPrivateObject(asset.optimizedObjectKey);
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": asset.optimizedMimeType ?? "image/webp",
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  } catch {
    return Response.json({ code: "MEDIA_PREVIEW_UNAVAILABLE" }, { status: 503 });
  }
}
