import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { generateConceptualImage } from "@/modules/ai/gateway";
import { publicSiteUrl } from "@/lib/public-urls";
import { brand } from "@/modules/domain/brand";
import {
  mediaAssetSchema,
  mediaObjectKey,
  publicMediaPath,
  type MediaAsset,
  type MediaKind,
} from "@/modules/media/contracts";
import { putPrivateObject, verifyPrivateObject } from "@/modules/media/r2-storage";
import { resolveR2Configuration } from "@/modules/media/storage-config";
import { completeMediaUpload, createMediaAsset, failMediaUpload } from "@/modules/media/store";
import type { StoryInput } from "@/modules/newsroom/story";
import type { SourcePicture } from "./contracts";
import { download } from "./source-page";
import { suitsCover } from "./story-picture";

export function pictureStorageReady(): boolean {
  try {
    resolveR2Configuration();
    return true;
  } catch {
    return false;
  }
}

/** Shrinks a picture to web size and saves it privately in the site's own storage. */
async function savePicture(
  original: Buffer,
  kind: MediaKind,
  details: Pick<MediaAsset, "uploadedBy" | "alt" | "caption" | "credit" | "licence" | "creator"> &
    Partial<MediaAsset>,
): Promise<MediaAsset> {
  const config = resolveR2Configuration();
  const { data, info } = await sharp(original, { failOn: "error", limitInputPixels: 50_000_000 })
    .rotate()
    .resize({ width: 1600, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true });
  const assetId = randomUUID();
  const { key } = mediaObjectKey({
    environment: config.environment,
    kind,
    assetId,
    mimeType: "image/webp",
  });
  const checksumSha256 = createHash("sha256").update(data).digest("hex");
  const now = new Date().toISOString();
  await createMediaAsset(
    mediaAssetSchema.parse({
      ...details,
      id: assetId,
      originalFilename: `${assetId}.webp`,
      provider: "cloudflare_r2",
      bucket: config.privateBucket,
      objectKey: key,
      originalObjectKey: key,
      optimizedObjectKey: key,
      mediaType: "image",
      mimeType: "image/webp",
      optimizedMimeType: "image/webp",
      sizeBytes: data.length,
      optimizedSizeBytes: data.length,
      width: info.width,
      height: info.height,
      checksumSha256,
      visibility: "private",
      uploadStatus: "uploading",
      processingStatus: "pending",
      approvalStatus: "pending",
      aiGenerated: details.aiGenerated ?? false,
      migrationStatus: "none",
      version: 1,
      createdAt: now,
      updatedAt: now,
    }),
  );
  try {
    const object = { key, assetId, contentType: "image/webp", checksumSha256 };
    await putPrivateObject({ ...object, body: data });
    await verifyPrivateObject({ ...object, sizeBytes: data.length });
    return await completeMediaUpload(assetId, {
      sizeBytes: data.length,
      optimizedSizeBytes: data.length,
      width: info.width,
      height: info.height,
      uploadStatus: "uploaded",
      processingStatus: "ready",
    });
  } catch (error) {
    await failMediaUpload(assetId).catch(() => undefined);
    throw error;
  }
}

export async function createCover(input: {
  actorId: string;
  storyId: string;
  idea: string;
  authorize: () => Promise<void>;
  reserveBudget: () => Promise<void>;
  recordUsage: (outputTokens: number | undefined) => Promise<void>;
}): Promise<NonNullable<StoryInput["hero"]>> {
  const prompt = `Editorial illustration for a technology news article. Scene: ${input.idea}
Style: clean, modern flat illustration with simple shapes, soft depth and generous empty space. Palette: deep navy #101820, warm orange #FF6940 and off-white #F6F5F2.
No words, letters, numbers, logos, brand marks, flags, screenshots or recognisable people.`;
  const image = await generateConceptualImage({
    actorId: input.actorId,
    subjectId: input.storyId,
    prompt,
    quality: "medium",
    authorize: input.authorize,
    reserveBudget: input.reserveBudget,
  });
  await input.recordUsage(image.outputTokens);
  const alt = `Illustration: ${input.idea}`.slice(0, 500);
  const credit = `Illustration · ${brand.name}`;
  const creator = `${brand.name} AI illustration`;
  const licence = `Generated for ${brand.name}`;
  const asset = await savePicture(image.bytes, "covers", {
    uploadedBy: input.actorId,
    storyId: input.storyId,
    alt,
    caption: "Illustration",
    credit,
    creator,
    copyrightOwner: brand.name,
    licence,
    aiGenerated: true,
    aiProvider: "OpenAI",
    aiModel: image.model,
    generatedAt: new Date().toISOString(),
    generationPrompt: prompt,
  });
  return {
    src: publicMediaPath(asset.id),
    mediaAssetId: asset.id,
    alt,
    width: asset.width!,
    height: asset.height!,
    caption: "Illustration",
    credit,
    rightsStatus: "approved",
    originUrl: publicSiteUrl(),
    creator,
    licence,
    generated: true,
    verificationNote: "Illustration made for this story. The owner sees it before publication.",
  };
}

type PictureTarget = { actorId: string; storyId: string; headline: string };

const downloadPicture = async (picture: SourcePicture) =>
  (
    await download(picture.url, {
      accept: "image/webp,image/png,image/jpeg",
      type: /^image\/(webp|png|jpe?g)/i,
      maxBytes: 8_000_000,
    })
  ).bytes;

function saveSourcePicture(
  bytes: Buffer,
  kind: MediaKind,
  picture: SourcePicture,
  input: PictureTarget,
  licence: string,
): Promise<MediaAsset> {
  return savePicture(bytes, kind, {
    uploadedBy: input.actorId,
    storyId: input.storyId,
    alt: (picture.alt || input.headline).slice(0, 500),
    caption: (picture.alt || input.headline).slice(0, 500),
    credit: `Picture: ${picture.publisher}`.slice(0, 300),
    creator: picture.publisher.slice(0, 160),
    copyrightOwner: picture.publisher.slice(0, 200),
    licence,
    sourceUrl: picture.pageUrl,
  });
}

/** Copies a source's lead picture after the owner has confirmed permission to use it. */
export async function copySourcePicture(
  picture: SourcePicture,
  input: PictureTarget,
): Promise<MediaAsset> {
  return saveSourcePicture(
    await downloadPicture(picture),
    "content",
    picture,
    input,
    "Used with permission confirmed by the site owner",
  );
}

/**
 * Uses a source's lead picture as the cover, credited and linked. The owner asked for this on
 * 2027-01-02. Nobody has checked the licence, so the record says so.
 */
export async function createSourceCover(
  picture: SourcePicture,
  input: PictureTarget,
): Promise<NonNullable<StoryInput["hero"]>> {
  const bytes = await downloadPicture(picture);
  const { autoOrient } = await sharp(bytes).metadata();
  if (!suitsCover(picture.url, autoOrient.width, autoOrient.height))
    throw new Error("PICTURE_UNSUITABLE");
  const licence = "Source picture, credited. Licence not checked";
  const asset = await saveSourcePicture(bytes, "covers", picture, input, licence);
  return {
    src: publicMediaPath(asset.id),
    mediaAssetId: asset.id,
    alt: asset.alt,
    width: asset.width!,
    height: asset.height!,
    caption: asset.caption || asset.alt,
    credit: asset.credit!,
    rightsStatus: "approved",
    originUrl: picture.pageUrl,
    creator: asset.creator,
    licence,
    verificationNote:
      "Copied from the source page at the owner's direction, with credit. No licence was checked. The owner sees it before publication and can replace it.",
  };
}
