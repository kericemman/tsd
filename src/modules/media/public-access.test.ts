import assert from "node:assert/strict";
import test from "node:test";
import { mediaAssetSchema } from "./contracts";
import { canDeliverManagedMedia } from "./public-access";

const fixture = mediaAssetSchema.parse({
  id: "027c6e8a-3129-4c5c-9e2d-c19d2a58f011",
  originalFilename: "cover.png",
  provider: "cloudflare_r2",
  bucket: "tsd-private",
  objectKey: "media/dev/uploads/id/optimized.webp",
  originalObjectKey: "media/dev/uploads/id/original.png",
  optimizedObjectKey: "media/dev/uploads/id/optimized.webp",
  mediaType: "image",
  mimeType: "image/png",
  optimizedMimeType: "image/webp",
  sizeBytes: 1200,
  optimizedSizeBytes: 900,
  width: 800,
  height: 600,
  checksumSha256: "a".repeat(64),
  visibility: "private",
  uploadStatus: "uploaded",
  processingStatus: "ready",
  approvalStatus: "approved",
  uploadedBy: "editor-1",
  alt: "A publication cover image",
  aiGenerated: false,
  migrationStatus: "none",
  version: 1,
  createdAt: "2026-12-17T00:00:00.000Z",
  updatedAt: "2026-12-17T00:00:00.000Z",
});

test("approved private media is delivered only through a published story reference", () => {
  assert.equal(canDeliverManagedMedia(fixture, false), false);
  assert.equal(canDeliverManagedMedia(fixture, true), true);
});

test("pending or failed media cannot be publicly delivered", () => {
  assert.equal(canDeliverManagedMedia({ ...fixture, approvalStatus: "pending" }, true), false);
  assert.equal(canDeliverManagedMedia({ ...fixture, uploadStatus: "failed" }, true), false);
  assert.equal(canDeliverManagedMedia({ ...fixture, processingStatus: "failed" }, true), false);
});
