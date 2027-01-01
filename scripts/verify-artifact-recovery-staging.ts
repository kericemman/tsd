import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import { reconcileProductionQueues } from "../src/modules/production/research-agent";
import { createStageExecution } from "../src/modules/production/execution";
import { newProductionJob, stageInputHash } from "../src/modules/production/workflow";
import { newEvidencePack, evidenceHash } from "../src/modules/production/evidence";
import {
  productionResearchSchema,
  researchHash,
} from "../src/modules/production/research-contract";
import { draftPackSchema, draftPackHash } from "../src/modules/production/draft-contract";
import { newVisualPack, visualPackHash, visualPackSchema } from "../src/modules/production/visual";

loadEnvConfig(process.cwd());
async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI_REQUIRED");
  const name = "tsd_artifact_" + randomUUID().replaceAll("-", "").slice(0, 16);
  const uri = new URL(process.env.MONGODB_URI);
  uri.pathname = "/" + name;
  process.env.MONGODB_URI = uri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== name) throw new Error("ISOLATION_FAILED");
  try {
    const now = new Date().toISOString();
    for (const stage of ["research", "draft", "visual_creation", "citation"] as const) {
      for (const scenario of ["valid", "missing", "stale"] as const) {
        const candidateId = randomUUID(),
          actorId = randomUUID();
        const base = newProductionJob({
          candidateId,
          actorId,
          at: now,
          sources: [
            {
              candidateId,
              sourceId: randomUUID(),
              url: "https://example.org/fixture",
              title: "Fixture",
              publisher: "Fixture",
              authority: "primary",
              contentHash: "fixture",
              detectedAt: now,
            },
          ],
        });
        const running = { ...base, stage, state: "running" as const };
        const execution = createStageExecution({
          job: running,
          attempt: 1,
          status: "running",
          at: now,
        });
        let artifactRef: string, hash: string;
        const id = randomUUID(),
          ref = randomUUID();
        if (stage === "research") {
          const evidence = newEvidencePack({
            jobId: base.id,
            sourceFingerprint: base.sourceFingerprint,
            sources: [{ snapshot: base.sourceSnapshots[0]!, summary: "Fixture" }],
            actorId,
            at: now,
          });
          await db
            .collection("storyEvidencePacks")
            .insertOne({ ...evidence }, { ignoreUndefined: true });
          const bound = { text: "Fixture fact", claimIds: [ref], documentIds: [ref] };
          const pack = productionResearchSchema.parse({
            id,
            jobId: base.id,
            evidencePackId: evidence.id,
            evidenceHash: evidenceHash(evidence),
            status: "advisory_unverified",
            agentVersion: "fixture",
            model: "mock",
            promptVersion: "fixture",
            usage: { inputTokens: 0, outputTokens: 0 },
            createdAt: now,
            event: bound,
            timeline: [{ eventId: ref, significance: "Fixture" }],
            supportedFacts: [bound],
            contestedFacts: [],
            context: [],
            kenyaAfricaImpact: {
              status: "not_established",
              text: "Unknown",
              claimIds: [],
              documentIds: [],
            },
            previousCoverage: [],
            openQuestions: [],
            editorialAngle: bound,
            risks: [],
          });
          if (scenario !== "missing")
            await db.collection("storyResearchPacks").insertOne({ ...pack });
          artifactRef = "research-pack:" + id;
          hash = researchHash(pack);
        } else if (stage === "draft") {
          const pack = draftPackSchema.parse({
            id,
            jobId: base.id,
            storyId: ref,
            sourceFingerprint: base.sourceFingerprint,
            stageInputHash: stageInputHash(running),
            output: {
              headline: "Fixture",
              standfirst: "Fixture",
              type: "news",
              category: "kenya",
              sections: [{ text: "Fixture", factIndexes: [0] }],
            },
            model: "mock",
            promptVersion: "fixture",
            factMappings: [],
            warnings: [],
            createdAt: now,
          });
          if (scenario !== "missing") await db.collection("storyDraftPacks").insertOne({ ...pack });
          artifactRef = "draftPack:" + id;
          hash = draftPackHash(pack);
        } else if (stage === "citation") {
          running.storyBinding = { storyId: ref, revision: 1 } as never;
          await db.collection("articles").insertOne({ id: ref, revision: 1 });
          if (scenario !== "missing")
            await db.collection("storyCitationAudits").insertOne({
              id,
              storyId: ref,
              revision: 1,
              findings: [],
            });
          artifactRef = "citationAudit:" + id;
          hash = "fixture-hash";
        } else {
          running.outputs = [
            {
              stage: "media_discovery",
              artifactRef: "mediaPack:fixture",
              inputHash: "fixture",
              outputHash: "a".repeat(64),
              agentVersion: "fixture",
              warnings: [],
              completedAt: now,
            },
          ] as never[];
          const pack = visualPackSchema.parse({
            ...newVisualPack(base.id, base.sourceFingerprint, "a".repeat(64)),
            status: "ready" as const,
            decision: "not_needed" as const,
          });
          if (scenario !== "missing")
            await db.collection("storyVisualPacks").insertOne({ ...pack });
          artifactRef = "visualPack:" + pack.id;
          hash = visualPackHash(pack);
        }
        const inputHash = scenario === "stale" ? "stale" : stageInputHash(running);
        const output = {
          ...(stage === "citation"
            ? { reviewedBy: actorId, reviewNote: "Fixture review completed" }
            : {}),
          stage,
          artifactRef,
          inputHash,
          outputHash: hash,
          agentVersion: "fixture",
          warnings: [],
          completedAt: now,
        };
        await db
          .collection("storyProductionJobs")
          .insertOne(
            { ...running, outputs: [...running.outputs, output] },
            { ignoreUndefined: true },
          );
        await db
          .collection<{
            status: string;
            executionId: string;
            inputHash?: string;
            leaseExpiresAt?: string;
          }>("storyProductionExecutions")
          .insertOne({ ...execution, inputHash, leaseExpiresAt: now }, { ignoreUndefined: true });
        await reconcileProductionQueues();
        const saved: { status?: string } | null = await db
          .collection<{
            status: string;
            executionId: string;
            inputHash?: string;
            leaseExpiresAt?: string;
          }>("storyProductionExecutions")
          .findOne({ executionId: execution.executionId });
        console.log(JSON.stringify({ stage, scenario, status: saved?.status }));
        assert.equal(saved?.status === "completed", scenario === "valid", stage + ":" + scenario);
        console.log(stage, scenario, "passed");
        await db
          .collection<{
            status: string;
            executionId: string;
            inputHash?: string;
            leaseExpiresAt?: string;
          }>("storyProductionExecutions")
          .deleteOne({ executionId: execution.executionId });
        await db.collection("storyProductionJobs").deleteOne({ id: base.id });
      }
    }
  } finally {
    if (db.databaseName === name) await db.dropDatabase();
    await mongoose.disconnect();
  }
}
main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error("Artifact verifier failed:", error instanceof Error ? error.name : "unknown");
    process.exit(1);
  });
