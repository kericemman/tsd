import { z } from "zod";

export const mediaAssetSchema = z.object({
  id: z.uuid(),
  originalFilename: z.string().trim().min(1).max(180),
  provider: z.enum(["cloudflare_r2", "gridfs_legacy", "external", "static"]),
  bucket: z.string().trim().min(1).max(100).optional(),
  objectKey: z.string().trim().min(1).max(500).optional(),
  originalObjectKey: z.string().trim().min(1).max(500).optional(),
  optimizedObjectKey: z.string().trim().min(1).max(500).optional(),
  publicObjectKey: z.string().trim().min(1).max(500).optional(),
  mediaType: z.enum(["image", "video", "document"]),
  mimeType: z.string().trim().min(1).max(100),
  optimizedMimeType: z.string().trim().min(1).max(100).optional(),
  sizeBytes: z.number().int().nonnegative().max(50_000_000),
  optimizedSizeBytes: z.number().int().nonnegative().max(50_000_000).optional(),
  width: z.number().int().positive().max(30_000).optional(),
  height: z.number().int().positive().max(30_000).optional(),
  checksumSha256: z.string().regex(/^[a-f0-9]{64}$/),
  visibility: z.enum(["private", "public"]),
  uploadStatus: z.enum(["uploading", "uploaded", "failed"]),
  processingStatus: z.enum(["pending", "ready", "failed"]),
  approvalStatus: z.enum(["pending", "approved", "rejected"]),
  storyId: z.uuid().optional(),
  articleId: z.uuid().optional(),
  productionJobId: z.uuid().optional(),
  uploadedBy: z.string().trim().min(1).max(100),
  sourceUrl: z.url().optional(),
  creator: z.string().trim().max(160).optional(),
  copyrightOwner: z.string().trim().max(200).optional(),
  credit: z.string().trim().max(300).optional(),
  licence: z.string().trim().max(200).optional(),
  usageRestrictions: z.string().trim().max(1000).optional(),
  alt: z.string().trim().max(500),
  caption: z.string().trim().max(500).optional(),
  aiGenerated: z.boolean(),
  aiProvider: z.string().trim().max(100).optional(),
  aiModel: z.string().trim().max(100).optional(),
  generatedAt: z.iso.datetime({ offset: true }).optional(),
  generationPrompt: z.string().max(4000).optional(),
  migrationStatus: z.enum(["none", "pending", "migrated", "skipped", "failed"]),
  legacyProvider: z.string().trim().max(80).optional(),
  legacyReference: z.string().trim().max(500).optional(),
  reviewNote: z.string().trim().max(1000).optional(),
  reviewedBy: z.string().trim().max(100).optional(),
  reviewedAt: z.iso.datetime({ offset: true }).optional(),
  archivedAt: z.iso.datetime({ offset: true }).optional(),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

export type MediaAsset = z.infer<typeof mediaAssetSchema>;
export type MediaKind = "uploads" | "covers" | "content" | "generated" | "research" | "resources";

const extensionByMime: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export function imageExtension(mimeType: string): string {
  const extension = extensionByMime[mimeType];
  if (!extension) throw new Error("UNSUPPORTED_MEDIA_TYPE");
  return extension;
}

export function publicMediaPath(assetId: string): string {
  if (!z.uuid().safeParse(assetId).success) throw new Error("INVALID_MEDIA_ID");
  return `/api/media/${assetId}`;
}

export function mediaObjectKey(input: {
  environment: string;
  kind: MediaKind;
  assetId: string;
  mimeType: string;
  variant?: "original" | "optimized";
}): { assetId: string; key: string } {
  const assetId = input.assetId;
  if (!z.uuid().safeParse(assetId).success) throw new Error("INVALID_MEDIA_ID");
  const extension = input.variant === "optimized" ? "webp" : imageExtension(input.mimeType);
  const safeEnvironment = input.environment.replace(/[^a-z0-9-]/gi, "").toLowerCase();
  if (!safeEnvironment) throw new Error("INVALID_MEDIA_ENVIRONMENT");
  return {
    assetId,
    key: `media/${safeEnvironment}/${input.kind}/${assetId}/${input.variant ?? "original"}.${extension}`,
  };
}

export function validateImageSignature(bytes: Uint8Array): string {
  const data = bytes;
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
    return "image/jpeg";
  if (
    data.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => data[index] === byte)
  )
    return "image/png";
  if (
    data.length >= 12 &&
    String.fromCharCode(...data.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...data.subarray(8, 12)) === "WEBP"
  )
    return "image/webp";
  if (data.length >= 12 && String.fromCharCode(...data.subarray(4, 8)) === "ftyp")
    return "image/avif";
  throw new Error("UNSUPPORTED_MEDIA_TYPE");
}
