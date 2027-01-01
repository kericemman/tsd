import assert from "node:assert/strict";
import test from "node:test";
import { citationHandoffIssues } from "./citation-handoff";
import {
  advanceProductionJob,
  downstreamStagesFor,
  newProductionJob,
  productionJobSchema,
  stageArtifactDependencies,
  sourceFingerprint,
  stageInputHash,
  type ProductionJob,
  type SourceSnapshot,
  type StageOutput,
} from "./workflow";

const candidateId = "11111111-1111-4111-8111-111111111111";
const sourceId = "22222222-2222-4222-8222-222222222222";
const actorId = "33333333-3333-4333-8333-333333333333";
const storyId = "44444444-4444-4444-8444-444444444444";
const now = "2026-10-08T08:00:00.000Z";

const source: SourceSnapshot = {
  candidateId,
  sourceId,
  url: "https://example.org/official-announcement",
  title: "Official announcement",
  publisher: "Example Organization",
  authority: "primary",
  contentHash: "content-v1",
  detectedAt: now,
};

function job(): ProductionJob {
  return newProductionJob({ candidateId, actorId, sources: [source], at: now });
}

function output(current: ProductionJob): StageOutput {
  if (current.stage === "ready_for_owner") throw new Error("No output for terminal stage");
  return {
    stage: current.stage,
    artifactRef: `${current.stage}:artifact-1`,
    inputHash: stageInputHash(current),
    outputHash: `${current.stage}-output-v1`,
    agentVersion: "agent-v1",
    model: "test-model",
    promptVersion: "prompt-v1",
    warnings: [],
    completedAt: now,
  };
}

function finish(current: ProductionJob): ProductionJob {
  const running = advanceProductionJob(current, { type: "start" }, now);
  return advanceProductionJob(
    running,
    {
      type: "complete",
      output: output(running),
      ...(running.stage === "draft" ? { storyBinding: { storyId, revision: 3 } } : {}),
      ...(running.stage === "editorial_review" ? { editorId: actorId } : {}),
    },
    now,
  );
}

test("selection has a stable subject key and source fingerprint", () => {
  const first = job();
  const second = job();
  assert.equal(first.subjectKey, second.subjectKey);
  assert.equal(first.subjectKey, `candidate:${candidateId}`);
  assert.equal(first.sourceFingerprint, sourceFingerprint([source]));
  assert.equal(first.stage, "evidence");
  assert.equal(first.state, "queued");
  assert.notEqual(first.id, second.id);
  assert.notEqual(
    sourceFingerprint([source]),
    sourceFingerprint([{ ...source, contentHash: "v2" }]),
  );
});

test("stage output is bound to exact upstream inputs and advances one stage", () => {
  const running = advanceProductionJob(job(), { type: "start" }, now);
  assert.equal(running.attempts.evidence, 1);
  assert.throws(
    () =>
      advanceProductionJob(
        running,
        { type: "complete", output: { ...output(running), inputHash: "old" } },
        now,
      ),
    /STALE_STAGE_INPUT/,
  );
  const next = advanceProductionJob(running, { type: "complete", output: output(running) }, now);
  assert.equal(next.stage, "research");
  assert.equal(next.state, "queued");
  assert.equal(next.version, running.version + 1);
  assert.equal(next.outputs[0].stage, "evidence");
  assert.notEqual(stageInputHash(next), stageInputHash(running));
  assert.throws(
    () => advanceProductionJob(next, { type: "complete", output: output(running) }, now),
    /STAGE_NOT_RUNNING/,
  );
});

test("stage dependencies keep media changes out of research while invalidating downstream artifacts", () => {
  const base = job();
  const makeOutput = (
    stage: Exclude<StageOutput["stage"], "ready_for_owner">,
    outputHash: string,
  ): StageOutput => ({
    stage,
    artifactRef: `${stage}:artifact`,
    inputHash: "input-v1",
    outputHash,
    agentVersion: "agent-v1",
    model: "test-model",
    promptVersion: "prompt-v1",
    warnings: [],
    completedAt: now,
  });
  const before = {
    ...base,
    stage: "draft" as const,
    outputs: [makeOutput("research", "research-v1"), makeOutput("media_discovery", "media-v1")],
  };
  const afterMediaChange = {
    ...before,
    outputs: [makeOutput("research", "research-v1"), makeOutput("media_discovery", "media-v2")],
  };
  assert.equal(stageInputHash(before, "research"), stageInputHash(afterMediaChange, "research"));
  assert.notEqual(stageInputHash(before, "draft"), stageInputHash(afterMediaChange, "draft"));
  assert.ok(downstreamStagesFor("media_discovery").includes("draft"));
});

test("each declared stage dependency invalidates only stages that consume it", () => {
  const artifactStages: StageOutput["stage"][] = [
    "evidence",
    "research",
    "media_discovery",
    "visual_creation",
    "draft",
    "citation",
    "editorial_review",
  ];
  const artifacts = [...new Set(Object.values(stageArtifactDependencies).flat())];
  const makeOutput = (stage: StageOutput["stage"], outputHash: string): StageOutput => ({
    stage,
    artifactRef: `${stage}:reference`,
    inputHash: `${stage}:input`,
    outputHash,
    agentVersion: "dependency-test-v1",
    warnings: [],
    completedAt: now,
  });

  for (const artifact of artifacts) {
    const beforeOutputs = artifactStages.map((stage) => makeOutput(stage, `${stage}:v1`));
    const afterOutputs = beforeOutputs.map((item) =>
      item.stage === artifact ? { ...item, outputHash: `${item.stage}:v2` } : item,
    );
    for (const stage of Object.keys(stageArtifactDependencies) as ProductionJob["stage"][]) {
      const dependsOnArtifact = stageArtifactDependencies[stage].includes(artifact);
      const before = {
        ...job(),
        stage,
        outputs: beforeOutputs,
        storyBinding: { storyId, revision: 3 },
      };
      const after = {
        ...before,
        outputs: afterOutputs,
        storyBinding:
          artifact === "story_revision" ? { storyId, revision: 4 } : before.storyBinding,
      };
      assert.equal(
        stageInputHash(before, stage) !== stageInputHash(after, stage),
        dependsOnArtifact,
        `${stage} should ${dependsOnArtifact ? "invalidate" : "preserve"} when ${artifact} changes`,
      );
    }
  }
});

test("failure, human attention, retry and source refresh retain a recoverable record", () => {
  const running = advanceProductionJob(job(), { type: "start" }, now);
  const failed = advanceProductionJob(
    running,
    { type: "fail", code: "PROVIDER_TIMEOUT", detail: "Provider timed out", retryable: true },
    now,
  );
  assert.equal(failed.state, "failed");
  assert.throws(
    () => advanceProductionJob(failed, { type: "retry", actorId, note: "" }, now),
    /RETRY_NOTE_REQUIRED/,
  );
  const queued = advanceProductionJob(
    failed,
    { type: "retry", actorId, note: "Provider restored" },
    now,
  );
  const restarted = advanceProductionJob(queued, { type: "start" }, now);
  assert.equal(restarted.attempts.evidence, 2);
  const attention = advanceProductionJob(
    restarted,
    { type: "attention", code: "SOURCE_CHANGED", detail: "Source changed" },
    now,
  );
  assert.equal(attention.state, "needs_attention");
  const refreshed = advanceProductionJob(
    attention,
    {
      type: "refresh_sources",
      actorId,
      sources: [{ ...source, contentHash: "v2" }],
      note: "Checked current official source",
    },
    now,
  );
  assert.equal(refreshed.stage, "evidence");
  assert.equal(refreshed.state, "queued");
  assert.equal(refreshed.outputs.length, 0);
  assert.equal(refreshed.storyBinding, undefined);
  assert.notEqual(refreshed.sourceFingerprint, attention.sourceFingerprint);
});

test("non-retryable failure cannot restart without new evidence", () => {
  const running = advanceProductionJob(job(), { type: "start" }, now);
  const failed = advanceProductionJob(
    running,
    { type: "fail", code: "NO_EVIDENCE", detail: "No usable evidence", retryable: false },
    now,
  );
  assert.throws(
    () => advanceProductionJob(failed, { type: "retry", actorId, note: "Try again" }, now),
    /JOB_NOT_RETRYABLE/,
  );
});

test("draft needs a bound story; owner handoff needs editor sign-off on that revision", () => {
  let current = job();
  for (const stage of ["evidence", "research", "media_discovery", "visual_creation"])
    current = finish(current);
  assert.equal(current.stage, "draft");
  const drafting = advanceProductionJob(current, { type: "start" }, now);
  assert.throws(
    () => advanceProductionJob(drafting, { type: "complete", output: output(drafting) }, now),
    /STORY_BINDING_REQUIRED/,
  );
  current = advanceProductionJob(
    drafting,
    { type: "complete", output: output(drafting), storyBinding: { storyId, revision: 3 } },
    now,
  );
  assert.equal(current.stage, "citation");
  current = finish(current);
  assert.equal(current.stage, "editorial_review");
  const reviewing = advanceProductionJob(current, { type: "start" }, now);
  assert.throws(
    () => advanceProductionJob(reviewing, { type: "complete", output: output(reviewing) }, now),
    /EDITOR_SIGNOFF_REQUIRED/,
  );
  const ready = advanceProductionJob(
    reviewing,
    { type: "complete", output: output(reviewing), editorId: actorId },
    now,
  );
  assert.equal(ready.stage, "ready_for_owner");
  assert.equal(ready.state, "ready_for_owner");
  assert.equal(ready.editorSignoff?.storyRevision, 3);
  assert.equal(ready.ownerNotification.status, "not_queued");
  assert.throws(() => productionJobSchema.parse({ ...ready, editorSignoff: undefined }));
  assert.throws(() => advanceProductionJob(ready, { type: "start" }, now), /JOB_TERMINAL/);
});

test("story revision rebind returns editorial review to citation checks", () => {
  let current = job();
  for (let i = 0; i < 6; i++) current = finish(current);
  const before = stageInputHash(current);
  const rebound = advanceProductionJob(
    current,
    {
      type: "bind_story_revision",
      actorId,
      storyBinding: { storyId, revision: 4 },
      note: "Editor revised copy",
    },
    now,
  );
  assert.equal(rebound.storyBinding?.revision, 4);
  assert.equal(rebound.stage, "citation");
  assert.equal(
    rebound.outputs.some((item) => item.stage === "citation"),
    false,
  );
  assert.notEqual(stageInputHash(rebound), before);
});

test("citation handoff requires a current audit with no blocking findings", () => {
  let current = job();
  for (let i = 0; i < 5; i++) current = finish(current);
  assert.equal(current.stage, "citation");
  const report = {
    id: "55555555-5555-4555-8555-555555555555",
    storyId,
    revision: 3,
    status: "advisory_unverified" as const,
    createdAt: now,
    actorId,
    findings: [],
    blocks: [],
    proposedClaims: [],
    sources: [],
  };
  assert.deepEqual(citationHandoffIssues(current, null), ["CURRENT_AUDIT_REQUIRED"]);
  assert.deepEqual(citationHandoffIssues(current, { ...report, revision: 2 }), [
    "CURRENT_AUDIT_REQUIRED",
  ]);
  assert.deepEqual(
    citationHandoffIssues(current, {
      ...report,
      findings: [{ kind: "uncited_block", severity: "blocking", message: "Uncited" }],
    }),
    ["CITATION_FINDINGS_BLOCKING"],
  );
  assert.deepEqual(citationHandoffIssues(current, report), []);
  assert.deepEqual(
    citationHandoffIssues(advanceProductionJob(current, { type: "start" }, now), report),
    ["CITATION_STAGE_UNAVAILABLE"],
  );
});

test("cancelled job cannot be restarted or changed", () => {
  const cancelled = advanceProductionJob(
    job(),
    { type: "cancel", actorId, note: "Event withdrawn" },
    now,
  );
  assert.equal(cancelled.state, "cancelled");
  assert.throws(() => advanceProductionJob(cancelled, { type: "start" }, now), /JOB_TERMINAL/);
});

test("cancellation requests are persisted before safe acknowledgement", () => {
  const requested = advanceProductionJob(
    job(),
    { type: "request_cancel", actorId, note: "Source was withdrawn by the publisher." },
    now,
  );
  assert.equal(requested.state, "queued");
  assert.equal(requested.cancellationRequest?.status, "requested");
  const cancelled = advanceProductionJob(
    requested,
    { type: "acknowledge_cancel", note: "No provider work had started." },
    now,
  );
  assert.equal(cancelled.state, "cancelled");
  assert.equal(cancelled.cancellationRequest?.status, "acknowledged");
});
