import assert from "node:assert/strict";
import { loadEnvConfig } from "@next/env";
import { Worker } from "bullmq";
import mongoose from "mongoose";
import { getRedis } from "../src/lib/redis";
import { completeEvidencePack, getEvidencePack } from "../src/modules/production/evidence-store";
import {
  enqueueProductionResearch,
  getProductionResearch,
  runProductionResearch,
} from "../src/modules/production/research-agent";
import { getStaffByEmail } from "../src/modules/newsroom/store";
import { getProductionJob } from "../src/modules/production/store";

loadEnvConfig(process.cwd());

const jobId = "f3df79f1-aa1b-493a-a115-21cf24bf21e3";

async function main() {
  const owner = await getStaffByEmail("admin@news.thedigitalagame.com");
  if (!owner?.active || owner.role !== "super_admin")
    throw new Error("Active owner account not found");
  const actor = { id: owner.id, name: owner.name, role: owner.role, active: owner.active };
  let job = await getProductionJob(jobId);
  let evidence = await getEvidencePack(jobId);
  if (!job || !evidence) throw new Error("Validation job or evidence pack not found");
  if (job.stage === "evidence" && evidence.status === "collecting") {
    const document = evidence.documents.find(
      (item) => item.kind === "document_extract" && item.publisher === "GitHub Changelog",
    );
    const claim = evidence.claims.find((item) => item.important);
    assert.ok(document && claim, "Approved validation evidence changed");
    assert.ok(
      claim.evidence.some(
        (link) => link.documentId === document.id && link.relation === "supports",
      ),
      "Approved claim link changed",
    );
    evidence = await completeEvidencePack({
      jobId,
      expectedVersion: evidence.version,
      actor,
      approvalNote:
        "Owner explicitly approved this GitHub source extract and A4 sign-off in the Codex conversation on 2026-10-10. This is not article or publication approval.",
    });
  }
  job = await getProductionJob(jobId);
  if (!job || job.stage !== "research" || job.state !== "queued")
    throw new Error(
      `Research stage unavailable: ${job?.stage ?? "missing"}/${job?.state ?? "missing"}`,
    );
  const redis = getRedis();
  const worker = new Worker(
    "production-research",
    async (queued) => runProductionResearch(String(queued.data.jobId), String(queued.data.actorId)),
    { connection: redis, concurrency: 1 },
  );
  worker.on("error", (error) => process.stderr.write(`Research worker error: ${error.message}\n`));
  worker.on("failed", (_queued, error) =>
    process.stderr.write(`Research worker failed: ${error.message}\n`),
  );
  try {
    await worker.waitUntilReady();
    await enqueueProductionResearch(jobId, actor);
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const current = await getProductionJob(jobId);
      if (current?.stage !== "research" || !["queued", "running"].includes(current.state)) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    job = await getProductionJob(jobId);
    const research = await getProductionResearch(jobId);
    process.stdout.write(
      JSON.stringify(
        {
          jobId,
          stage: job?.stage,
          state: job?.state,
          issue: job?.issue?.code ?? null,
          researchPackId: research?.id ?? null,
          model: research?.model ?? null,
          openQuestions: research?.openQuestions ?? [],
          risks: research?.risks ?? [],
          kenyaAfricaImpact: research?.kenyaAfricaImpact.status ?? null,
          articleCreated: Boolean(job?.storyBinding),
        },
        null,
        2,
      ) + "\n",
    );
    if (job?.stage !== "media_discovery" || !research)
      throw new Error("Research did not complete with a saved pack");
  } finally {
    await worker.close();
    await redis.quit();
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Validation research failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
