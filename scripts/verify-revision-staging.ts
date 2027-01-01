import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import { transitionStory } from "../src/modules/newsroom/store";
import type { StaffActor } from "../src/modules/newsroom/policy";
import {
  advanceProductionJob,
  newProductionJob,
  stageInputHash,
  sourceFingerprint,
} from "../src/modules/production/workflow";
import { newDraft } from "../src/modules/newsroom/story";
import { classifyRevisionFeedback, revisionPlan } from "../src/modules/production/revision-routing";

loadEnvConfig(process.cwd());
async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI_REQUIRED");
  const name = "tsd_revision_" + randomUUID().replaceAll("-", "").slice(0, 16);
  const uri = new URL(process.env.MONGODB_URI);
  uri.pathname = "/" + name;
  process.env.MONGODB_URI = uri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== name) throw new Error("ISOLATION_FAILED");
  const actor: StaffActor = {
    id: randomUUID(),
    role: "super_admin",
    active: true,
    name: "Revision fixture owner",
  };
  try {
    const now = new Date().toISOString();
    const candidateId = randomUUID();
    let job = newProductionJob({
      candidateId,
      actorId: actor.id,
      at: now,
      sources: [
        {
          candidateId,
          sourceId: randomUUID(),
          url: "https://example.org/fixture",
          title: "Fixture source",
          publisher: "Fixture",
          authority: "primary",
          contentHash: "fixture",
          detectedAt: now,
        },
      ],
    });
    const storyId = randomUUID();
    for (let i = 0; i < 7; i++) {
      job = advanceProductionJob(job, { type: "start" }, now);
      if (job.stage === "ready_for_owner") throw new Error("INVALID_FIXTURE");
      job = advanceProductionJob(
        job,
        {
          type: "complete",
          output: {
            stage: job.stage,
            artifactRef: job.stage + ":fixture",
            inputHash: stageInputHash(job),
            outputHash: job.stage + "-hash",
            agentVersion: "mock",
            warnings: [],
            completedAt: now,
          },
          ...(job.stage === "draft" ? { storyBinding: { storyId, revision: 3 } } : {}),
          ...(job.stage === "editorial_review" ? { editorId: actor.id } : {}),
        },
        now,
      );
    }
    assert.equal(job.state, "ready_for_owner");
    assert.deepEqual(classifyRevisionFeedback("Simplify the language"), ["clarity"]);
    assert.equal(revisionPlan(job, ["headline"]).stage, "draft");
    assert.ok(revisionPlan(job, ["headline"]).retained.some((o) => o.stage === "research"));
    assert.ok(revisionPlan(job, ["cover"]).retained.some((o) => o.stage === "draft"));
    assert.equal(revisionPlan(job, ["unsupported_claim", "headline"]).stage, "evidence");
    await db.collection("storyProductionJobs").insertOne(job, { ignoreUndefined: true });
    const story = {
      ...newDraft({
        slug: "fixture-headline",
        authorName: "Tech Stories Daily Team",
        document: { type: "doc", content: [] },
        sources: [],
        citations: [],
        claims: [],
        headline: "Fixture headline",
        standfirst: "Fixture standfirst",
        category: "kenya",
        type: "news",
      }),
      id: storyId,
      revision: 3,
      status: "ready_for_review",
    };
    await db.collection("articles").insertOne({ ...story });
    const returned = await transitionStory(
      storyId,
      3,
      "editorial_review",
      actor,
      "Clarify writing, add context and replace the cover.",
    );
    assert.equal(returned.status, "editorial_review");
    const audit = await db
      .collection("auditLogs")
      .findOne({ storyId, toRevision: returned.revision });
    const production = await db.collection("storyProductionJobs").findOne({ id: job.id });
    console.log(
      JSON.stringify({
        returnedRevision: returned.revision,
        productionStage: production?.stage,
        productionState: production?.state,
        signoffStillPresent: !!production?.editorSignoff,
        auditRecorded: !!audit,
      }),
    );
    assert.notEqual(
      production?.state,
      "ready_for_owner",
      "Returned story must leave owner-ready production and route revision feedback",
    );
    assert.equal(production?.stage, "research");
    assert.equal(production?.editorSignoff, undefined);
    assert.equal(production?.storyBinding?.revision, returned.revision);
    assert.equal(production?.revisionRequests?.length, 1);
    await assert.rejects(() =>
      transitionStory(storyId, 3, "editorial_review", actor, "Simplify the language"),
    );
    const rejectedStory = { ...story, _id: undefined, id: randomUUID(), slug: "rejection-fixture" };
    const otherCandidate = randomUUID();
    const otherSources = job.sourceSnapshots.map((source) => ({
      ...source,
      candidateId: otherCandidate,
    }));
    const rejectedJob = {
      ...job,
      _id: undefined,
      id: randomUUID(),
      selectedCandidateId: otherCandidate,
      sourceSnapshots: otherSources,
      sourceFingerprint: sourceFingerprint(otherSources),
      subjectKey: `candidate:${otherCandidate}`,
      storyBinding: { storyId: rejectedStory.id, revision: 3 },
    };
    await db.collection("articles").insertOne(rejectedStory);
    await db.collection("storyProductionJobs").insertOne(rejectedJob, { ignoreUndefined: true });
    const rejected = await transitionStory(
      rejectedStory.id,
      3,
      "rejected",
      actor,
      "Permanently rejected by owner.",
    );
    const cancelled = await db.collection("storyProductionJobs").findOne({ id: rejectedJob.id });
    assert.equal(rejected.status, "rejected");
    assert.equal(cancelled?.state, "cancelled");
    assert.equal(cancelled?.editorSignoff, undefined);
  } finally {
    if (db.databaseName === name) await db.dropDatabase();
    await mongoose.disconnect();
  }
}
main().catch((error: unknown) => {
  if (error && typeof error === "object" && "code" in error)
    console.error("Database error code:", error.code);
  if (error && typeof error === "object" && "issues" in error) {
    console.error(
      JSON.stringify(
        (error as { issues: { path: unknown; code: string; message: string }[] }).issues.map(
          ({ path, code, message }) => ({ path, code, message }),
        ),
      ),
    );
  }
  console.error(
    "Revision acceptance failed:",
    error instanceof Error
      ? error.name +
          "\n" +
          error.stack
            ?.split("\n")
            .filter((l) => l.includes("verify-revision-staging.ts"))
            .join("\n")
      : "unknown",
  );
  process.exitCode = 1;
});
