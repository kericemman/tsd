import assert from "node:assert/strict";
import test from "node:test";
import {
  createStageExecution,
  classifyStageFailure,
  maxStageAttempts,
  presentStageExecution,
  retryDelayMs,
  stageExecutionId,
} from "./execution";
import { newProductionJob } from "./workflow";

const at = "2026-12-20T12:00:00.000Z";
const candidateId = "148344bf-5477-4d38-8f76-8a9804b3c71a";
const job = newProductionJob({
  candidateId,
  actorId: "e31c7d0e-2271-4f65-9398-a8e63ac46c81",
  sources: [
    {
      candidateId,
      sourceId: "d780534a-283a-48aa-ae24-14ab9c3902be",
      url: "https://example.org/source",
      title: "Official technology update",
      publisher: "Example source",
      authority: "primary",
      contentHash: "fixture-v1",
      detectedAt: at,
    },
  ],
  at,
});

test("stage executions are deterministic by production, stage, input and attempt", () => {
  assert.equal(stageExecutionId(job, 1), stageExecutionId(job, 1));
  assert.notEqual(stageExecutionId(job, 1), stageExecutionId(job, 2));
  const record = createStageExecution({ job, attempt: 1, status: "queued", at });
  assert.match(record.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(record.status, "queued");
});

test("provider outcomes with ambiguous completion are not retryable", () => {
  assert.deepEqual(classifyStageFailure({ code: "PROVIDER_TIMEOUT", providerStarted: true }), {
    status: "uncertain",
    category: "provider",
    retryEligible: false,
  });
  const record = createStageExecution({
    job,
    attempt: 1,
    status: "failed",
    at,
    failure: {
      code: "PROVIDER_TIMEOUT",
      detail: "Provider response not observed",
      providerStarted: true,
    },
  });
  assert.equal(record.status, "uncertain");
  assert.equal(record.retryEligible, false);
});

test("provider response with invalid structured output is a known non-retryable failure", () => {
  assert.deepEqual(
    classifyStageFailure({
      code: "INVALID_MODEL_OUTPUT",
      providerStarted: true,
      providerResponded: true,
    }),
    { status: "failed", category: "provider", retryEligible: false },
  );

  const record = createStageExecution({
    job,
    attempt: 2,
    status: "failed",
    at,
    failure: {
      code: "INVALID_MODEL_OUTPUT",
      detail: "Provider returned a response that did not match the required schema.",
      providerStarted: true,
      providerResponded: true,
    },
  });
  assert.equal(record.status, "failed");
  assert.equal(record.failureCategory, "provider");
  assert.equal(record.retryEligible, false);
});

test("persisted uncertain attempt with provider response is presented as a known failure", () => {
  const uncertain = createStageExecution({
    job,
    attempt: 3,
    status: "failed",
    at,
    failure: {
      code: "INVALID_MODEL_OUTPUT",
      detail: "Research did not produce a valid source-bound pack. Review evidence and retry.",
      providerStarted: true,
    },
  });
  const presented = presentStageExecution({
    ...uncertain,
    providerRequestId: "provider-response-fixture",
  });
  assert.equal(presented.status, "failed");
  assert.equal(presented.retryEligible, false);
  assert.match(presented.detail ?? "", /cannot be retried/);
  assert.doesNotMatch(presented.detail ?? "", /Review evidence and retry/);
});

test("recoverable infrastructure failures may be retried after staff review", () => {
  assert.deepEqual(classifyStageFailure({ code: "NETWORK_INTERRUPTED", providerStarted: false }), {
    status: "failed",
    category: "infrastructure",
    retryEligible: true,
  });
});

test("stage retry limits and backoff remain bounded", () => {
  assert.equal(maxStageAttempts("research"), 3);
  assert.equal(maxStageAttempts("visual_creation"), 3);
  assert.ok(retryDelayMs("research", 1) >= 12_000);
  assert.ok(retryDelayMs("research", 1) <= 18_000);
  assert.ok(retryDelayMs("visual_creation", 20) <= 18 * 60_000);
});
