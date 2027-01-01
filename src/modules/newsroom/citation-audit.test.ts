import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { buildCitationAudit } from "./citation-audit";
import { newDraft } from "./story";

test("citation audit exposes missing links and contradictions without verifying claims", () => {
  const sourceId = randomUUID();
  const claimId = randomUUID();
  const story = newDraft({
    slug: "citation-audit-fixture",
    headline: "Citation audit fixture",
    standfirst: "Fixture for citation audit behavior",
    type: "news",
    category: "cybersecurity",
    authorName: "TDAG News Team",
    document: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "A factual sentence with enough detail." }],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "An unsupported sentence with enough detail." }],
        },
      ],
    },
    sources: [
      {
        id: sourceId,
        publisher: "Official source",
        title: "Release notice",
        url: "https://example.com/release",
        authority: "primary",
        accessState: "accessible",
        retrievedAt: new Date().toISOString(),
      },
    ],
    citations: [{ blockIndex: 0, sourceId }],
    claims: [
      {
        id: claimId,
        text: "An important claim",
        status: "unverified",
        important: true,
        sourceIds: [],
        evidence: [{ sourceId, relation: "contradicts" }],
      },
    ],
  });
  const report = buildCitationAudit(story, randomUUID(), [
    { id: sourceId, reachable: false, detail: "HTTP 404" },
  ]);
  assert.deepEqual(
    report.findings.map((finding) => finding.kind).sort(),
    ["contradicted_claim", "source_unreachable", "uncited_block", "unsupported_claim"].sort(),
  );
  assert.equal(report.status, "advisory_unverified");
  assert.equal(story.claims[0].status, "unverified");
  assert.deepEqual(
    report.blocks.map((block) => block.sourceIds),
    [[sourceId], []],
  );
  assert.deepEqual(
    report.proposedClaims.map((claim) => claim.suggestedSourceIds),
    [[sourceId], []],
  );
});
