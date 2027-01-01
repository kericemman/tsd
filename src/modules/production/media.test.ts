import assert from "node:assert/strict";
import test from "node:test";
import {
  articleImageCandidates,
  imageFromMetadata,
  mediaPackSchema,
  mediaReadiness,
} from "./media";

const jobId = "11111111-1111-4111-8111-111111111111";
const candidateId = "22222222-2222-4222-8222-222222222222";
const sourceCandidateId = "33333333-3333-4333-8333-333333333333";
const actorId = "44444444-4444-4444-8444-444444444444";
const at = "2026-10-10T12:00:00.000Z";

test("article image discovery excludes site furniture and unsafe URLs", () => {
  const html =
    '<img src="/logo.png"><article><img src="/photo.jpg"><img src="/logo.png"><img src="http://example.org/no.jpg"><img data-src="/detail.jpg"></article>';
  assert.deepEqual(articleImageCandidates(html, "https://example.org/story"), [
    "https://example.org/photo.jpg",
    "https://example.org/detail.jpg",
  ]);
});

test("official page metadata yields only HTTPS image candidates", () => {
  assert.equal(
    imageFromMetadata(
      '<meta content="/cover.jpg" property="og:image">',
      "https://example.org/story",
    ),
    "https://example.org/cover.jpg",
  );
  assert.equal(
    imageFromMetadata(
      '<meta property="og:image" content="http://example.org/cover.jpg">',
      "https://example.org/story",
    ),
    null,
  );
  assert.equal(imageFromMetadata("<p>No image</p>", "https://example.org/story"), null);
});

test("media selection requires an approved candidate with recorded rights", () => {
  const base = mediaPackSchema.parse({
    id: "55555555-5555-4555-8555-555555555555",
    jobId,
    sourceFingerprint: "a".repeat(64),
    version: 1,
    status: "collecting",
    updatedAt: at,
    candidates: [
      {
        id: candidateId,
        imageUrl: "https://example.org/cover.jpg",
        originUrl: "https://example.org/story",
        sourceCandidateId,
        title: "Official story",
        publisher: "Example Org",
        discoveryMethod: "official_page_metadata",
        discoveredAt: at,
        rightsStatus: "pending",
      },
    ],
  });
  assert.ok(mediaReadiness(base).length);
  const approved = mediaPackSchema.parse({
    ...base,
    selectedCandidateId: candidateId,
    candidates: [
      {
        ...base.candidates[0],
        rightsStatus: "approved",
        credit: "Example Org",
        permissionBasis: "Written permission from Example Org",
        reviewedBy: actorId,
        reviewedAt: at,
      },
    ],
  });
  assert.deepEqual(mediaReadiness(approved), []);
  assert.ok(mediaReadiness({ ...approved, selectedCandidateId: undefined }).length);
  assert.deepEqual(
    mediaReadiness({
      ...base,
      candidates: [{ ...base.candidates[0], rightsStatus: "rejected" }],
      decision: "no_suitable_media",
      decisionNote: "Image rights could not be established.",
    }),
    [],
  );
  assert.ok(
    mediaReadiness({
      ...base,
      decision: "no_suitable_media",
      decisionNote: "Image rights could not be established.",
    }).length,
  );
});
