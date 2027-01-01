import assert from "node:assert/strict";
import test from "node:test";
import {
  applyEvidenceAction,
  claimAssessment,
  evidenceHash,
  evidencePackSchema,
  evidenceReadiness,
  newEvidencePack,
} from "./evidence";

const jobId = "11111111-1111-4111-8111-111111111111";
const candidateId = "22222222-2222-4222-8222-222222222222";
const sourceId = "33333333-3333-4333-8333-333333333333";
const actorId = "44444444-4444-4444-8444-444444444444";
const now = "2026-10-09T09:00:00.000Z";

function pack() {
  return newEvidencePack({
    jobId,
    sourceFingerprint: "a".repeat(64),
    actorId,
    at: now,
    sources: [
      {
        snapshot: {
          candidateId,
          sourceId,
          url: "https://example.org/official-announcement",
          title: "Official announcement",
          publisher: "Example Organization",
          authority: "primary",
          contentHash: "source-v1",
          detectedAt: now,
        },
        summary: "Example Organization launched a new service on 9 October.",
      },
    ],
  });
}

test("collector excerpt is a labelled, hash-bound source document", () => {
  const first = pack();
  assert.equal(first.documents.length, 1);
  assert.equal(first.documents[0].kind, "feed_excerpt");
  assert.equal(first.documents[0].locator, "Collector feed summary");
  assert.equal(first.documents[0].candidateId, candidateId);
  assert.equal(first.documents[0].retrievedAt, now);
  assert.equal(first.documents[0].contentHash.length, 64);
  assert.deepEqual(evidenceReadiness(first), [
    "Add a reviewed document extract; feed summaries are leads only.",
    "Add a source-backed event timeline entry.",
    "Add at least one important factual claim.",
  ]);
});

test("important claims require exact source passages and timeline evidence", () => {
  let current = pack();
  const feedId = current.documents[0].id;
  current = applyEvidenceAction(
    current,
    {
      type: "add_document",
      url: "https://example.org/official-announcement",
      title: "Official announcement",
      publisher: "Example Organization",
      authority: "primary",
      excerpt: "Example Organization launched a new service on 9 October.",
      locator: "Announcement paragraph 1",
    },
    actorId,
    now,
  );
  current = applyEvidenceAction(
    current,
    { type: "remove_document", documentId: feedId },
    actorId,
    now,
  );
  current = applyEvidenceAction(
    current,
    { type: "add_claim", text: "The organization launched a new service.", important: true },
    actorId,
    now,
  );
  assert.equal(claimAssessment(current.claims[0]), "missing");
  assert.throws(
    () =>
      applyEvidenceAction(
        current,
        {
          type: "link_claim",
          claimId: current.claims[0].id,
          documentId: current.documents[0].id,
          relation: "supports",
          passage: "invented passage",
          locator: "Collector feed summary",
        },
        actorId,
        now,
      ),
    /PASSAGE_NOT_IN_DOCUMENT/,
  );
  current = applyEvidenceAction(
    current,
    {
      type: "link_claim",
      claimId: current.claims[0].id,
      documentId: current.documents[0].id,
      relation: "supports",
      passage: "launched a new service",
      locator: "Collector feed summary",
    },
    actorId,
    now,
  );
  assert.equal(claimAssessment(current.claims[0]), "researched");
  current = applyEvidenceAction(
    current,
    {
      type: "add_timeline",
      at: now,
      precision: "day",
      description: "The official announcement was published.",
      documentIds: [current.documents[0].id],
    },
    actorId,
    now,
  );
  assert.deepEqual(evidenceReadiness(current), []);
  assert.equal(evidenceHash(current).length, 64);
  evidencePackSchema.parse({ ...current, status: "ready" });
});

test("contradictions remain visible and block evidence completion", () => {
  let current = pack();
  current = applyEvidenceAction(
    current,
    { type: "add_claim", text: "The service is available in Kenya.", important: true },
    actorId,
    now,
  );
  current = applyEvidenceAction(
    current,
    {
      type: "link_claim",
      claimId: current.claims[0].id,
      documentId: current.documents[0].id,
      relation: "contradicts",
      passage: "launched a new service",
      locator: "Collector feed summary",
    },
    actorId,
    now,
  );
  assert.equal(claimAssessment(current.claims[0]), "contradicted");
  assert.ok(evidenceReadiness(current).some((issue) => issue.includes("Resolve important claim")));
  assert.throws(() => evidencePackSchema.parse({ ...current, status: "ready" }));
});

test("multiple source documents need a recorded relationship", () => {
  let current = pack();
  current = applyEvidenceAction(
    current,
    {
      type: "add_document",
      url: "https://example.net/independent-report",
      title: "Independent report",
      publisher: "Example Newsroom",
      authority: "trusted_secondary",
      excerpt: "The service became available on 9 October.",
      locator: "Paragraph 2",
    },
    actorId,
    now,
  );
  assert.ok(evidenceReadiness(current).some((issue) => issue.includes("source relates")));
  current = applyEvidenceAction(
    current,
    {
      type: "add_relationship",
      firstDocumentId: current.documents[0].id,
      secondDocumentId: current.documents[1].id,
      relation: "independent",
      basis: "Separate newsroom reporting with named source.",
    },
    actorId,
    now,
  );
  assert.equal(current.relationships[0].relation, "independent");
  assert.ok(!evidenceReadiness(current).some((issue) => issue.includes("source relates")));
});

test("incorrect links and dependent documents can be corrected before handoff", () => {
  let current = pack();
  current = applyEvidenceAction(
    current,
    { type: "add_claim", text: "Incorrect claim", important: true },
    actorId,
    now,
  );
  const claimId = current.claims[0].id;
  const documentId = current.documents[0].id;
  current = applyEvidenceAction(
    current,
    {
      type: "link_claim",
      claimId,
      documentId,
      relation: "contradicts",
      passage: "launched a new service",
      locator: "Feed summary",
    },
    actorId,
    now,
  );
  assert.throws(
    () => applyEvidenceAction(current, { type: "remove_document", documentId }, actorId, now),
    /DOCUMENT_IN_USE/,
  );
  current = applyEvidenceAction(
    current,
    { type: "unlink_claim", claimId, evidenceId: current.claims[0].evidence[0].id },
    actorId,
    now,
  );
  assert.equal(claimAssessment(current.claims[0]), "missing");
  current = applyEvidenceAction(current, { type: "remove_claim", claimId }, actorId, now);
  current = applyEvidenceAction(current, { type: "remove_document", documentId }, actorId, now);
  assert.equal(current.documents.length, 0);
  assert.equal(current.claims.length, 0);
});
