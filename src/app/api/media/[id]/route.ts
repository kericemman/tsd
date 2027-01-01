import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import { getMediaAsset } from "@/modules/media/store";
import { canDeliverManagedMedia } from "@/modules/media/public-access";
import { readPrivateObject } from "@/modules/media/r2-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const asset = await getMediaAsset(id).catch(() => null);
  if (!asset) return new Response(null, { status: 404 });
  try {
    await connectMongoDB();
    const db = mongoose.connection.db;
    if (!db) return new Response(null, { status: 404 });
    const referenced = await db.collection("articles").findOne(
      {
        status: { $in: ["published", "updated"] },
        publishedAt: { $lte: new Date().toISOString() },
        $or: [{ "hero.mediaAssetId": id }, { "document.content.attrs.mediaAssetId": id }],
      },
      { projection: { _id: 1 }, maxTimeMS: 1500 },
    );
    if (!canDeliverManagedMedia(asset, Boolean(referenced)))
      return new Response(null, { status: 404 });
    const bytes = await readPrivateObject(asset.optimizedObjectKey!);
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": asset.optimizedMimeType!,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
        ETag: `"${asset.checksumSha256}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
