import assert from "node:assert/strict";
import test from "node:test";
import { newDraft } from "@/modules/newsroom/story";
import type { ProductionJob } from "./workflow";
import { editorialExceptions } from "./editorial-exceptions";

const sourceId = "11111111-1111-4111-8111-111111111111";
const story = newDraft({
  slug: "editorial-exception-test",
  headline: "Editorial exception test",
  standfirst: "A source-backed test story.",
  type: "news",
  category: "ai",
  authorName: "TDAG News Team",
  document: {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "A verified event happened." }] },
    ],
  },
  sources: [
    {
      id: sourceId,
      publisher: "Official source",
      title: "Announcement",
      url: "https://example.org/announcement",
      authority: "primary",
      accessState: "accessible",
      retrievedAt: new Date().toISOString(),
    },
  ],
  citations: [{ blockIndex: 0, sourceId }],
  claims: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      text: "A verified event happened",
      status: "verified",
      important: true,
      sourceIds: [sourceId],
    },
  ],
});

test("editor desk groups stale revision, contradictions and missing review work as blockers", () => {
  const job = {
    storyBinding: { storyId: story.id, revision: story.revision - 1 },
  } as ProductionJob;
  const problems = editorialExceptions({
    job,
    story: {
      ...story,
      status: "ready_for_review",
      claims: [{ ...story.claims[0], evidence: [{ sourceId, relation: "contradicts" }] }],
    },
    audit: null,
    media: null,
    visual: null,
    draft: null,
  });
  assert.ok(problems.some((item) => item.group === "Story quality" && item.blocking));
  assert.ok(problems.some((item) => item.group === "Evidence and contradictions" && item.blocking));
  assert.ok(problems.some((item) => item.group === "Media rights" && item.blocking));
});
