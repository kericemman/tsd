import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { currentStaff } from "@/modules/newsroom/auth";
import { canEdit } from "@/modules/newsroom/policy";
import { staffMutation } from "@/modules/newsroom/http";
import {
  imageExtension,
  mediaAssetSchema,
  mediaObjectKey,
  validateImageSignature,
} from "@/modules/media/contracts";
import {
  createMediaAsset,
  completeMediaUpload,
  failMediaUpload,
  listMediaAssets,
} from "@/modules/media/store";
import { putPrivateObject, verifyPrivateObject } from "@/modules/media/r2-storage";
import { resolveR2Configuration } from "@/modules/media/storage-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const filterSchema = z.object({
  query: z.string().trim().max(100).optional(),
  approvalStatus: z.enum(["pending", "approved", "rejected"]).optional(),
  visibility: z.enum(["private", "public"]).optional(),
  mediaType: z.enum(["image", "video", "document"]).optional(),
});

const metadataSchema = z.object({
  sourceUrl: z.string().url().max(2000).optional().or(z.literal("")),
  creator: z.string().trim().max(160).optional(),
  copyrightOwner: z.string().trim().max(200).optional(),
  credit: z.string().trim().max(300).optional(),
  licence: z.string().trim().max(200).optional(),
  usageRestrictions: z.string().trim().max(1000).optional(),
  caption: z.string().trim().max(500).optional(),
  alt: z.string().trim().max(500).optional(),
  storyId: z.string().uuid().optional(),
});

function publicFields(asset: z.infer<typeof mediaAssetSchema>) {
  const { bucket, objectKey, originalObjectKey, optimizedObjectKey, publicObjectKey, ...safe } =
    asset;
  return {
    ...safe,
    previewUrl: `/api/newsroom/media/${asset.id}/preview`,
  };
}

export async function GET(request: Request) {
  const actor = await currentStaff();
  if (!actor?.active) return Response.json({ code: "UNAUTHORIZED" }, { status: 401 });
  const url = new URL(request.url);
  const filters = filterSchema.safeParse(Object.fromEntries(url.searchParams));
  if (!filters.success) return Response.json({ code: "INVALID_FILTER" }, { status: 400 });
  try {
    const assets = await listMediaAssets({ ...filters.data, limit: 80 });
    return Response.json(
      { assets: assets.map(publicFields) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ code: "MEDIA_LIBRARY_UNAVAILABLE" }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  if (!canEdit(auth.actor.role)) return Response.json({ code: "FORBIDDEN" }, { status: 403 });

  let assetId: string | undefined;
  try {
    const config = resolveR2Configuration();
    const rawContentLength = request.headers.get("content-length");
    const contentLength = Number(rawContentLength ?? 0);
    if (!rawContentLength || !Number.isSafeInteger(contentLength) || contentLength < 1)
      return Response.json({ code: "CONTENT_LENGTH_REQUIRED" }, { status: 411 });
    if (contentLength > config.uploadMaxBytes + 100_000)
      return Response.json({ code: "MEDIA_SIZE_LIMIT" }, { status: 413 });
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File))
      return Response.json({ code: "MEDIA_FILE_REQUIRED" }, { status: 400 });
    if (file.size < 1 || file.size > config.uploadMaxBytes)
      return Response.json({ code: "MEDIA_SIZE_LIMIT" }, { status: 413 });
    const metadata = metadataSchema.safeParse({
      sourceUrl: form.get("sourceUrl")?.toString() || undefined,
      creator: form.get("creator")?.toString(),
      copyrightOwner: form.get("copyrightOwner")?.toString(),
      credit: form.get("credit")?.toString(),
      licence: form.get("licence")?.toString(),
      usageRestrictions: form.get("usageRestrictions")?.toString(),
      caption: form.get("caption")?.toString(),
      alt: form.get("alt")?.toString(),
      storyId: form.get("storyId")?.toString() || undefined,
    });
    if (!metadata.success)
      return Response.json({ code: "INVALID_MEDIA_METADATA" }, { status: 400 });
    if (metadata.data.sourceUrl && new URL(metadata.data.sourceUrl).protocol !== "https:")
      return Response.json({ code: "HTTPS_SOURCE_REQUIRED" }, { status: 400 });

    const original = Buffer.from(await file.arrayBuffer());
    const detectedMime = validateImageSignature(original);
    const image = sharp(original, { failOn: "error", limitInputPixels: 50_000_000 });
    const details = await image.metadata();
    const detectedFormat =
      details.format === "jpeg"
        ? "image/jpeg"
        : details.format === "png"
          ? "image/png"
          : details.format === "webp"
            ? "image/webp"
            : undefined;
    if (!detectedFormat || detectedFormat !== detectedMime)
      return Response.json({ code: "UNSUPPORTED_MEDIA_TYPE" }, { status: 415 });
    if (!details.width || !details.height || details.width * details.height > 50_000_000)
      return Response.json({ code: "MEDIA_DIMENSION_LIMIT" }, { status: 413 });

    assetId = randomUUID();
    const now = new Date().toISOString();
    const originalPath = mediaObjectKey({
      environment: config.environment,
      kind: "uploads",
      assetId,
      mimeType: detectedMime,
    });
    const optimizedPath = mediaObjectKey({
      environment: config.environment,
      kind: "uploads",
      assetId,
      mimeType: "image/webp",
      variant: "optimized",
    });
    const optimized = await sharp(original, {
      failOn: "error",
      limitInputPixels: 50_000_000,
    })
      .rotate()
      .webp({ quality: 84, effort: 4 })
      .toBuffer();
    const optimizedDetails = await sharp(optimized).metadata();
    const originalChecksum = createHash("sha256").update(original).digest("hex");
    const optimizedChecksum = createHash("sha256").update(optimized).digest("hex");
    const safeFilename =
      file.name
        .replace(/[\u0000-\u001f/\\]/g, "_")
        .trim()
        .slice(0, 180) || `${assetId}.${imageExtension(detectedMime)}`;
    const asset = mediaAssetSchema.parse({
      id: assetId,
      originalFilename: safeFilename,
      provider: "cloudflare_r2",
      bucket: config.privateBucket,
      objectKey: optimizedPath.key,
      originalObjectKey: originalPath.key,
      optimizedObjectKey: optimizedPath.key,
      mediaType: "image",
      mimeType: detectedMime,
      optimizedMimeType: "image/webp",
      sizeBytes: original.length,
      optimizedSizeBytes: optimized.length,
      width: optimizedDetails.width ?? details.width,
      height: optimizedDetails.height ?? details.height,
      checksumSha256: originalChecksum,
      visibility: "private",
      uploadStatus: "uploading",
      processingStatus: "pending",
      approvalStatus: "pending",
      storyId: metadata.data.storyId,
      uploadedBy: auth.actor.id,
      sourceUrl: metadata.data.sourceUrl || undefined,
      creator: metadata.data.creator,
      copyrightOwner: metadata.data.copyrightOwner,
      credit: metadata.data.credit,
      licence: metadata.data.licence,
      usageRestrictions: metadata.data.usageRestrictions,
      alt: metadata.data.alt ?? "",
      caption: metadata.data.caption,
      aiGenerated: false,
      migrationStatus: "none",
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    await createMediaAsset(asset);
    try {
      await putPrivateObject({
        key: originalPath.key,
        body: original,
        contentType: detectedMime,
        checksumSha256: originalChecksum,
        assetId,
      });
      await putPrivateObject({
        key: optimizedPath.key,
        body: optimized,
        contentType: "image/webp",
        checksumSha256: optimizedChecksum,
        assetId,
      });
      await verifyPrivateObject({
        key: originalPath.key,
        assetId,
        sizeBytes: original.length,
        contentType: detectedMime,
        checksumSha256: originalChecksum,
      });
      await verifyPrivateObject({
        key: optimizedPath.key,
        assetId,
        sizeBytes: optimized.length,
        contentType: "image/webp",
        checksumSha256: optimizedChecksum,
      });
    } catch {
      await failMediaUpload(assetId);
      return Response.json({ code: "R2_UPLOAD_FAILED" }, { status: 502 });
    }
    const saved = await completeMediaUpload(assetId, {
      sizeBytes: original.length,
      optimizedSizeBytes: optimized.length,
      width: optimizedDetails.width ?? details.width,
      height: optimizedDetails.height ?? details.height,
      uploadStatus: "uploaded",
      processingStatus: "ready",
    });
    return Response.json({ asset: publicFields(saved) }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "R2_NOT_CONFIGURED")
      return Response.json({ code: "R2_NOT_CONFIGURED" }, { status: 503 });
    if (assetId) await failMediaUpload(assetId).catch(() => undefined);
    if (error instanceof Error && error.message === "UNSUPPORTED_MEDIA_TYPE")
      return Response.json({ code: "UNSUPPORTED_MEDIA_TYPE" }, { status: 415 });
    if (error instanceof Error && error.message === "MEDIA_SIZE_LIMIT")
      return Response.json({ code: "MEDIA_SIZE_LIMIT" }, { status: 413 });
    return Response.json({ code: "MEDIA_UPLOAD_FAILED" }, { status: 500 });
  }
}
