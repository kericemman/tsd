import assert from "node:assert/strict";
import test from "node:test";
import { parseStructuredResponse } from "../ai/gateway";
import { assertResearchHistoryEligible } from "./recovery-eligibility";
import { applyEvidenceAction, newEvidencePack } from "./evidence";
import {
  researchEvidenceIssues,
  researchOutputSchema,
  validateResearchOutput,
  type ResearchOutput,
} from "./research-contract";

const id = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const at = "2026-10-09T09:00:00.000Z";

function fixture() {
  let pack = newEvidencePack({
    jobId: id(1),
    actorId: id(2),
    at,
    sourceFingerprint: "a".repeat(64),
    sources: [
      {
        snapshot: {
          candidateId: id(3),
          sourceId: id(4),
          url: "https://example.org/notice",
          title: "Official notice",
          publisher: "Official body",
          authority: "primary",
          contentHash: "v1",
          detectedAt: at,
        },
        summary: "The service launched in Kenya on 9 October.",
      },
    ],
  });
  pack = applyEvidenceAction(
    pack,
    { type: "add_claim", text: "The service launched in Kenya.", important: true },
    id(2),
    at,
  );
  pack = applyEvidenceAction(
    pack,
    {
      type: "link_claim",
      claimId: pack.claims[0].id,
      documentId: pack.documents[0].id,
      relation: "supports",
      passage: "launched in Kenya",
      locator: "Feed summary",
    },
    id(2),
    at,
  );
  pack = applyEvidenceAction(
    pack,
    {
      type: "add_timeline",
      at,
      precision: "day",
      description: "The service launched",
      documentIds: [pack.documents[0].id],
    },
    id(2),
    at,
  );
  return pack;
}

function output(pack: ReturnType<typeof fixture>): ResearchOutput {
  const bound = {
    text: "The service launched in Kenya.",
    claimIds: [pack.claims[0].id],
    documentIds: [pack.documents[0].id],
  };
  return {
    event: bound,
    timeline: [{ eventId: pack.timeline[0].id, significance: "Launch date" }],
    supportedFacts: [bound],
    contestedFacts: [],
    context: [],
    kenyaAfricaImpact: {
      status: "supported",
      text: "The launch took place in Kenya.",
      claimIds: bound.claimIds,
      documentIds: bound.documentIds,
    },
    previousCoverage: [],
    openQuestions: ["Who can use it?"],
    editorialAngle: bound,
    risks: ["Feed summary requires source confirmation."],
  };
}

test("research output accepts bound claims and source-backed timeline", () => {
  const pack = fixture();
  assert.deepEqual(validateResearchOutput(output(pack), pack, []), output(pack));
});

test("research output rejects invented IDs and unsupported relations", () => {
  const pack = fixture();
  assert.throws(
    () =>
      validateResearchOutput(
        { ...output(pack), event: { ...output(pack).event, claimIds: [id(99)] } },
        pack,
        [],
      ),
    /UNSUPPORTED_CLAIM_REFERENCE/,
  );
  assert.throws(
    () =>
      validateResearchOutput({ ...output(pack), contestedFacts: [output(pack).event] }, pack, []),
    /UNSUPPORTED_FACT_REFERENCE/,
  );
  assert.throws(
    () =>
      validateResearchOutput(
        { ...output(pack), timeline: [{ eventId: id(99), significance: "Invented" }] },
        pack,
        [],
      ),
    /UNSUPPORTED_TIMELINE_REFERENCE/,
  );
  assert.throws(
    () =>
      validateResearchOutput(
        { ...output(pack), previousCoverage: [{ storyId: id(99), relevance: "Related" }] },
        pack,
        [],
      ),
    /UNSUPPORTED_COVERAGE_REFERENCE/,
  );
});

test("unsupported Kenya impact cannot carry fabricated citations", () => {
  const pack = fixture();
  const result = output(pack);
  result.kenyaAfricaImpact.status = "not_established";
  assert.throws(() => validateResearchOutput(result, pack, []), /UNSUPPORTED_IMPACT_REFERENCE/);
});

test("research refuses a pack supported only by collector summaries", () => {
  const pack = fixture();
  const ready = { ...pack, status: "ready" as const };
  assert.ok(
    researchEvidenceIssues(ready).some((issue) => issue.includes("reviewed source document")),
  );
});

test("structured research handles valid, invalid and incomplete provider responses offline", () => {
  const pack = fixture();
  const valid = output(pack);
  const response = (value: unknown) => ({
    id: "fixture",
    status: "completed",
    output_text: JSON.stringify(value),
  });
  assert.deepEqual(parseStructuredResponse(response(valid), researchOutputSchema), valid);
  assert.deepEqual(
    parseStructuredResponse(
      response({
        ...valid,
        contestedFacts: [],
        context: [],
        previousCoverage: [],
        risks: [],
        openQuestions: [],
      }),
      researchOutputSchema,
    ).context,
    [],
  );
  for (const invalid of [
    { ...valid, event: undefined },
    { ...valid, timeline: "wrong" },
    { ...valid, event: { ...valid.event, claimIds: ["invalid"] } },
    { ...valid, extra: true },
    { ...valid, event: { ...valid.event, extra: true } },
  ])
    assert.throws(() => parseStructuredResponse(response(invalid), researchOutputSchema));
  const uncertain = {
    ...valid,
    kenyaAfricaImpact: {
      status: "not_established" as const,
      text: "Impact is not established.",
      claimIds: [],
      documentIds: [],
    },
    openQuestions: ["What remains unknown?"],
    risks: ["Only one source."],
  };
  assert.deepEqual(
    validateResearchOutput(
      parseStructuredResponse(response(uncertain), researchOutputSchema),
      pack,
      [],
    ),
    uncertain,
  );
  assert.throws(
    () =>
      validateResearchOutput({ ...valid, event: { ...valid.event, claimIds: [id(99)] } }, pack, []),
    /UNSUPPORTED_CLAIM_REFERENCE/,
  );
  assert.throws(
    () =>
      parseStructuredResponse(
        { id: "fixture", status: "completed", output_text: '{"event":' },
        researchOutputSchema,
      ),
    /MALFORMED_JSON/,
  );
  assert.throws(
    () =>
      parseStructuredResponse(
        {
          id: "fixture",
          status: "incomplete",
          incomplete_details: { reason: "max_output_tokens" },
        },
        researchOutputSchema,
      ),
    /OUTPUT_TRUNCATED/,
  );
  assert.throws(
    () => parseStructuredResponse({ id: "fixture", status: "incomplete" }, researchOutputSchema),
    /PROVIDER_INCOMPLETE/,
  );
  assert.throws(
    () =>
      parseStructuredResponse(
        {
          id: "fixture",
          status: "completed",
          output: [{ type: "message", content: [{ type: "refusal" }] }],
        },
        researchOutputSchema,
      ),
    /PROVIDER_REFUSAL/,
  );
  assert.throws(
    () => parseStructuredResponse({ id: "fixture", status: "completed" }, researchOutputSchema),
    /UNEXPECTED_PROVIDER_RESPONSE/,
  );
});

test("one further recovery requires a recorded validation failure and cannot repeat", () => {
  const failed = {
    status: "uncertain",
    executionClass: "authorized_recovery",
    providerRequestId: "fixture",
    errorCode: "INVALID_MODEL_OUTPUT",
  };
  assert.doesNotThrow(() => assertResearchHistoryEligible([failed]));
  assert.throws(() => assertResearchHistoryEligible([failed, failed]), /RECOVERY_ALREADY_USED/);
  assert.throws(
    () => assertResearchHistoryEligible([{ ...failed, providerRequestId: undefined }]),
    /RECOVERY_PROVIDER_OUTCOME_UNCERTAIN/,
  );
  assert.throws(
    () => assertResearchHistoryEligible([{ ...failed, errorCode: "PROVIDER_TIMEOUT" }]),
    /RECOVERY_PROVIDER_OUTCOME_UNCERTAIN/,
  );
});
