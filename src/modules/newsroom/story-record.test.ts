import assert from "node:assert/strict";
import test from "node:test";
import { storyRecordSchema } from "./story";

const record = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "a-story",
  headline: "A story",
  standfirst: "A short summary.",
  type: "news",
  category: "kenya",
  authorName: "Tech Stories Daily Team",
  status: "rejected",
  revision: 2,
  document: { type: "doc", content: [] },
  sources: [],
  citations: [],
  claims: [],
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
};

test("a story whose approval was cleared can be saved and read again", () => {
  const saved = storyRecordSchema.parse({
    ...record,
    approvedBy: undefined,
    scheduledAt: undefined,
  });
  assert.equal("approvedBy" in saved, false);
  const read = storyRecordSchema.parse({ ...record, approvedBy: null, approvedAt: null });
  assert.equal(read.approvedAt, undefined);
});
