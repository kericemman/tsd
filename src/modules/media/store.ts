import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import { mediaAssetSchema, type MediaAsset } from "./contracts";

async function collection() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const assets = db.collection<MediaAsset>("mediaAssets");
  await Promise.all([
    assets.createIndex({ id: 1 }, { unique: true }),
    assets.createIndex({ uploadStatus: 1, approvalStatus: 1, visibility: 1, updatedAt: -1 }),
    assets.createIndex({ storyId: 1, archivedAt: 1 }),
    assets.createIndex({ objectKey: 1 }, { unique: true, sparse: true }),
  ]);
  return assets;
}

export async function createMediaAsset(asset: MediaAsset): Promise<void> {
  await (await collection()).insertOne(mediaAssetSchema.parse(asset));
}

export async function getMediaAsset(id: string): Promise<MediaAsset | null> {
  const record = await (await collection()).findOne({ id, archivedAt: { $exists: false } });
  return record ? mediaAssetSchema.parse(record) : null;
}

export async function listMediaAssets(
  input: {
    query?: string;
    approvalStatus?: MediaAsset["approvalStatus"];
    visibility?: MediaAsset["visibility"];
    mediaType?: MediaAsset["mediaType"];
    limit?: number;
  } = {},
): Promise<MediaAsset[]> {
  const filter: Record<string, unknown> = { archivedAt: { $exists: false } };
  if (input.approvalStatus) filter.approvalStatus = input.approvalStatus;
  if (input.visibility) filter.visibility = input.visibility;
  if (input.mediaType) filter.mediaType = input.mediaType;
  const query = input.query?.trim().slice(0, 100);
  if (query) {
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { originalFilename: { $regex: escaped, $options: "i" } },
      { caption: { $regex: escaped, $options: "i" } },
      { alt: { $regex: escaped, $options: "i" } },
      { storyId: { $regex: escaped, $options: "i" } },
      { credit: { $regex: escaped, $options: "i" } },
    ];
  }
  const items = await (
    await collection()
  )
    .find(filter)
    .sort({ updatedAt: -1 })
    .limit(Math.min(Math.max(input.limit ?? 60, 1), 100))
    .toArray();
  return items.map((item) => mediaAssetSchema.parse(item));
}

export async function completeMediaUpload(
  id: string,
  details: Pick<
    MediaAsset,
    "sizeBytes" | "optimizedSizeBytes" | "width" | "height" | "processingStatus" | "uploadStatus"
  >,
): Promise<MediaAsset> {
  const assets = await collection();
  const current = await assets.findOne({ id, uploadStatus: "uploading" });
  if (!current) throw new Error("MEDIA_UPLOAD_NOT_FOUND");
  const next = mediaAssetSchema.parse({
    ...current,
    ...details,
    updatedAt: new Date().toISOString(),
    version: current.version + 1,
  });
  const result = await assets.replaceOne({ id, version: current.version }, next);
  if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
  return next;
}

export async function failMediaUpload(id: string): Promise<void> {
  await (
    await collection()
  ).updateOne(
    { id, uploadStatus: "uploading" },
    {
      $set: {
        uploadStatus: "failed",
        processingStatus: "failed",
        updatedAt: new Date().toISOString(),
      },
      $inc: { version: 1 },
    },
  );
}

export async function updateMediaDetails(
  id: string,
  input: Pick<
    MediaAsset,
    | "alt"
    | "caption"
    | "storyId"
    | "sourceUrl"
    | "creator"
    | "copyrightOwner"
    | "credit"
    | "licence"
    | "usageRestrictions"
  >,
): Promise<MediaAsset> {
  const assets = await collection();
  const current = await assets.findOne({ id, archivedAt: { $exists: false } });
  if (!current) throw new Error("NOT_FOUND");
  const next = mediaAssetSchema.parse({
    ...current,
    ...input,
    approvalStatus: "pending",
    visibility: "private",
    reviewedBy: undefined,
    reviewedAt: undefined,
    reviewNote: undefined,
    version: current.version + 1,
    updatedAt: new Date().toISOString(),
  });
  const result = await assets.replaceOne({ id, version: current.version }, next);
  if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
  return next;
}

export async function reviewMediaAsset(
  id: string,
  input: {
    approved: boolean;
    note: string;
    reviewedBy: string;
  },
): Promise<MediaAsset> {
  const assets = await collection();
  const current = await assets.findOne({ id, archivedAt: { $exists: false } });
  if (!current) throw new Error("NOT_FOUND");
  if (current.uploadStatus !== "uploaded" || current.processingStatus !== "ready")
    throw new Error("MEDIA_NOT_READY");
  if (input.note.trim().length < 10) throw new Error("MEDIA_REVIEW_NOTE_REQUIRED");
  if (
    input.approved &&
    (!(current.sourceUrl || current.copyrightOwner) ||
      !current.credit ||
      !current.licence ||
      !current.alt.trim())
  )
    throw new Error("MEDIA_RIGHTS_REQUIRED");
  const now = new Date().toISOString();
  const next = mediaAssetSchema.parse({
    ...current,
    approvalStatus: input.approved ? "approved" : "rejected",
    visibility: "private",
    reviewNote: input.note.trim(),
    reviewedBy: input.reviewedBy,
    reviewedAt: now,
    updatedAt: now,
    version: current.version + 1,
  });
  const result = await assets.replaceOne({ id, version: current.version }, next);
  if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
  return next;
}

export async function archiveMediaAsset(id: string): Promise<void> {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const refs = [db.collection("articles"), db.collection("articleRevisions")];
  const referenceCounts = await Promise.all(
    refs.map((collection, index) =>
      collection.countDocuments(
        index === 0
          ? {
              $or: [{ "hero.mediaAssetId": id }, { "document.content.attrs.mediaAssetId": id }],
            }
          : {
              $or: [
                { "snapshot.hero.mediaAssetId": id },
                { "snapshot.document.content.attrs.mediaAssetId": id },
              ],
            },
      ),
    ),
  );
  if (referenceCounts.some(Boolean)) throw new Error("MEDIA_ASSET_IN_USE");
  const assets = await collection();
  const result = await assets.updateOne(
    { id, archivedAt: { $exists: false } },
    {
      $set: { archivedAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      $inc: { version: 1 },
    },
  );
  if (!result.matchedCount) throw new Error("NOT_FOUND");
}
