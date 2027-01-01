import type { MediaAsset } from "./contracts";

export function canDeliverManagedMedia(asset: MediaAsset, referencedByPublishedStory: boolean) {
  return Boolean(
    referencedByPublishedStory &&
    asset.provider === "cloudflare_r2" &&
    asset.uploadStatus === "uploaded" &&
    asset.processingStatus === "ready" &&
    asset.approvalStatus === "approved" &&
    asset.optimizedObjectKey &&
    asset.optimizedMimeType,
  );
}
