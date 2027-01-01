import assert from "node:assert/strict";
import test from "node:test";
import { brand, publicByline } from "./brand";
import { storyRecordSchema } from "@/modules/newsroom/story";

test("brand configuration carries the TSD public identity", () => {
  assert.equal(brand.name, "Tech Stories Daily");
  assert.equal(brand.websiteUrl, "https://techstoriesdaily.com");
  assert.equal(brand.byline, "Tech Stories Daily Team");
});

test("legacy institutional byline remains valid in records and projects publicly as TSD", () => {
  const existingRecord = {
    id: "5c304caf-b76d-4a6c-a38d-fda65341afe7",
    slug: "legacy-story",
    headline: "A historical story",
    standfirst: "A preserved article",
    type: "news",
    category: "ai",
    authorName: "TDAG News Team",
    status: "published",
    revision: 1,
    document: { type: "doc", content: [] },
    sources: [],
    citations: [],
    claims: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    publishedAt: "2026-01-01T00:00:00.000Z",
  };
  assert.equal(storyRecordSchema.parse(existingRecord).authorName, "TDAG News Team");
  assert.equal(publicByline("TDAG News Team"), brand.byline);
  assert.equal(publicByline("A real human author"), "A real human author");
});
