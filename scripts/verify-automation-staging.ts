import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import type { CandidateRecord, SourceRecord } from "../src/modules/collector/store";
import type { StaffActor } from "../src/modules/newsroom/policy";
import {
  evaluateAndHandoffCandidates,
  listCandidateAutomationDecisions,
} from "../src/modules/automation/handoff";
import {
  ensureAutomationNotPaused,
  getAutomationSettings,
  listAutomationChanges,
  updateAutomationSettings,
} from "../src/modules/automation/store";
import {
  selectProductionJob,
  selectProductionJobAutomatically,
} from "../src/modules/production/store";

loadEnvConfig(process.cwd());

let stage = "configuration";

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI_REQUIRED");
  const configuredUri = process.env.MONGODB_URI;
  const databaseName = `tsd_automation_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const probeUri = new URL(configuredUri);
  if (!["mongodb:", "mongodb+srv:"].includes(probeUri.protocol))
    throw new Error("INVALID_MONGODB_URI_PROTOCOL");
  probeUri.pathname = `/${databaseName}`;
  process.env.MONGODB_URI = probeUri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== databaseName) throw new Error("AUTOMATION_DB_ISOLATION_FAILED");

  const owner: StaffActor = {
    id: randomUUID(),
    name: "Automation staging owner",
    role: "super_admin",
    active: true,
  };
  const editor: StaffActor = { ...owner, id: randomUUID(), role: "editor" };
  const writer: StaffActor = { ...owner, id: randomUUID(), role: "writer" };
  const output: string[] = [];
  try {
    stage = "persistent-safe-defaults";
    const initial = await getAutomationSettings();
    assert.equal(initial.globalPaused, true);
    assert.equal(initial.automaticCandidateSelectionEnabled, false);
    assert.equal(initial.paidAiExecutionEnabled, false);
    output.push("persistent safe defaults: passed");

    stage = "concurrent-settings-update";
    const enabledForProbe = {
      ...initial,
      automationEnabled: true,
      globalPaused: false,
      automaticCandidateSelectionEnabled: true,
      automaticProductionJobCreationEnabled: true,
      maxAutomaticallySelectedPerDay: 5,
      maxActiveProductionJobs: 3,
      maxProductionConcurrency: 1,
    };
    const attempt = () =>
      updateAutomationSettings(
        {
          expectedVersion: initial.version,
          reason: "Isolated staging concurrency check",
          values: enabledForProbe,
        },
        owner,
      );
    const concurrentUpdates = await Promise.allSettled([attempt(), attempt()]);
    assert.equal(concurrentUpdates.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(concurrentUpdates.filter((item) => item.status === "rejected").length, 1);
    const enabled = await getAutomationSettings();
    assert.equal(enabled.automaticProductionJobCreationEnabled, true);
    assert.equal(enabled.paidAiExecutionEnabled, false);
    await assert.rejects(
      updateAutomationSettings(
        {
          expectedVersion: enabled.version,
          reason: "Writer must be denied",
          values: enabled,
        },
        writer,
      ),
      /FORBIDDEN/,
    );
    await assert.rejects(
      updateAutomationSettings(
        {
          expectedVersion: initial.version,
          reason: "Stale update should fail",
          values: enabled,
        },
        owner,
      ),
      /VERSION_CONFLICT/,
    );
    const audits = await listAutomationChanges();
    assert.equal(audits.length, 1);
    assert.equal(audits[0]?.actorId, owner.id);
    output.push("audited settings update, role denial and stale-version conflict: passed");

    stage = "isolated-candidate-setup";
    const now = new Date().toISOString();
    const sourceId = randomUUID();
    const candidateId = randomUUID();
    const source: SourceRecord = {
      id: sourceId,
      name: "Automation synthetic primary source",
      url: `https://example.org/${randomUUID()}/feed.xml`,
      homepage: "https://example.org",
      type: "rss",
      region: "Kenya",
      topics: ["fintech"],
      authority: "primary",
      intervalMinutes: 60,
      accessNotes: "Synthetic isolated staging record",
      status: "active",
      approvedBy: owner.id,
      createdAt: now,
      updatedAt: now,
      failureCount: 0,
    };
    const candidate: CandidateRecord = {
      id: candidateId,
      sourceId,
      externalId: candidateId,
      canonicalUrl: `https://example.org/${candidateId}`,
      title: "Kenyan fintech provider announces a payment service",
      summary: "Synthetic staging lead, never publish.",
      contentHash: "automation-staging-v1",
      detectedAt: now,
      publishedAt: now,
      status: "new",
      sourceName: source.name,
      sourceAuthority: "primary",
      region: "Kenya",
      topics: ["fintech"],
      verificationState: "unverified",
      mediaState: "unknown",
    };
    await db.collection<SourceRecord>("sources").insertOne(source);
    await db.collection<CandidateRecord>("storyCandidates").insertOne(candidate);

    stage = "concurrent-candidate-handoff";
    const concurrentRuns = await Promise.all([
      evaluateAndHandoffCandidates(),
      evaluateAndHandoffCandidates(),
    ]);
    const jobs = await db
      .collection("storyProductionJobs")
      .find({ selectedCandidateId: candidateId })
      .toArray();
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]?.stage, "evidence");
    assert.equal(jobs[0]?.state, "queued");
    assert.equal(jobs[0]?.selectionMode, "automatic");
    assert.equal(jobs[0]?.outputs?.length ?? 0, 0);
    const daily = await db.collection("automationSelectionDaily").findOne({
      day: new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Nairobi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date()),
    });
    assert.equal(daily?.selected, 1);
    assert.equal(
      concurrentRuns.reduce((sum, run) => sum + run.selected, 0),
      1,
    );
    const decisions = await listCandidateAutomationDecisions([candidateId]);
    assert.ok(["selected", "duplicate"].includes(decisions.get(candidateId)?.state ?? ""));
    const manualDuplicate = await selectProductionJob({ candidateId }, editor);
    assert.equal(manualDuplicate.id, jobs[0]?.id);
    output.push(
      "concurrent candidate handoff created one evidence-stage record with one daily reservation: passed",
    );
    output.push("repeated manual selection reused the same production record: passed");

    stage = "concurrent-production-capacity-reservation";
    const expanded = await updateAutomationSettings(
      {
        expectedVersion: enabled.version,
        reason: "Verify atomic production concurrency reservation",
        values: { ...enabled, maxProductionConcurrency: 2 },
      },
      owner,
    );
    const { _id: _candidateObjectId, ...candidateTemplate } = candidate as CandidateRecord & {
      _id?: unknown;
    };
    const concurrentCandidates = [randomUUID(), randomUUID()];
    for (const id of concurrentCandidates)
      await db.collection<CandidateRecord>("storyCandidates").insertOne({
        ...candidateTemplate,
        id,
        externalId: id,
        canonicalUrl: `https://example.org/${id}`,
        title: `Concurrent capacity staging lead ${id.slice(0, 8)}`,
      });
    const capacityAttempts = await Promise.allSettled(
      concurrentCandidates.map((id) =>
        selectProductionJobAutomatically({ candidateId: id }, expanded.version),
      ),
    );
    assert.equal(capacityAttempts.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(capacityAttempts.filter((item) => item.status === "rejected").length, 1);
    assert.ok(
      capacityAttempts.some(
        (item) =>
          item.status === "rejected" && /PRODUCTION_CONCURRENCY_FULL/.test(String(item.reason)),
      ),
    );
    output.push(
      "concurrent distinct candidates reserve only available production capacity: passed",
    );

    stage = "production-capacity-limit";
    const capacityCandidate: CandidateRecord = {
      ...candidateTemplate,
      id: randomUUID(),
      externalId: randomUUID(),
      canonicalUrl: `https://example.org/${randomUUID()}`,
      title: "Another Kenyan fintech service announcement",
    };
    await db.collection<CandidateRecord>("storyCandidates").insertOne(capacityCandidate);
    const capacityRun = await evaluateAndHandoffCandidates();
    const capacityDecision = (await listCandidateAutomationDecisions([capacityCandidate.id])).get(
      capacityCandidate.id,
    );
    assert.equal(capacityRun.selected, 0);
    assert.equal(capacityDecision?.state, "capacity_wait");
    assert.ok(
      capacityDecision?.decision.blockers.includes("Automatic production concurrency is full."),
    );
    output.push("concurrency cap blocks additional automatic production: passed");

    stage = "global-pause-and-manual-compatibility";
    const paused = await updateAutomationSettings(
      {
        expectedVersion: expanded.version,
        reason: "Verify global pause blocks new automated selection",
        values: { ...enabled, globalPaused: true },
      },
      owner,
    );
    const pausedRun = await evaluateAndHandoffCandidates();
    assert.equal(paused.globalPaused, true);
    assert.equal(pausedRun.evaluated, 0);
    await assert.rejects(ensureAutomationNotPaused(), /AUTOMATION_PAUSED/);
    output.push("global pause blocks new automatic evaluation and preserves created work: passed");

    const manualCandidate: CandidateRecord = {
      ...candidateTemplate,
      id: randomUUID(),
      externalId: randomUUID(),
      canonicalUrl: `https://example.org/${randomUUID()}`,
      title: "Manual editor selection while automation is paused",
    };
    await db.collection<CandidateRecord>("storyCandidates").insertOne(manualCandidate);
    const manualJob = await selectProductionJob({ candidateId: manualCandidate.id }, editor);
    assert.equal(manualJob.selectionMode, "manual");
    assert.equal(manualJob.stage, "evidence");
    output.push("manual production selection remains available while automation is paused: passed");

    for (const item of output) console.log(item);
    output.length = 0;

    stage = "isolated-bullmq-runtime";
    const queueName = `phase41-probe-${randomUUID().replaceAll("-", "")}`;
    if (!process.env.REDIS_URL) throw new Error("REDIS_URL_REQUIRED");
    const redis = new IORedis(process.env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: null,
      retryStrategy: () => null,
      connectTimeout: 3000,
    });
    redis.on("error", () => undefined);
    try {
      await redis.connect();
    } catch {
      redis.disconnect();
      throw new Error("REDIS_UNAVAILABLE");
    }
    const queue = new Queue(queueName, { connection: redis });
    const worker = new Worker(queueName, async (job) => ({ verified: job.data.probe === true }), {
      connection: redis,
      concurrency: 1,
    });
    try {
      const completion = new Promise<{ verified: boolean }>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("REDIS_PROBE_TIMEOUT")), 15_000);
        worker.once("completed", (job, result) => {
          clearTimeout(timeout);
          if (job.name !== "phase41-probe") reject(new Error("REDIS_PROBE_JOB_MISMATCH"));
          else resolve(result as { verified: boolean });
        });
        worker.once("failed", (_job, error) => {
          clearTimeout(timeout);
          reject(error);
        });
      });
      await queue.add("phase41-probe", { probe: true }, { jobId: randomUUID() });
      assert.deepEqual(await completion, { verified: true });
      output.push("isolated Redis/BullMQ job completed: passed");
    } finally {
      await worker.close();
      await queue.obliterate({ force: true });
      await queue.close();
      await redis.quit();
    }

    for (const item of output) console.log(item);
    console.log(`Isolated temporary database verified: ${databaseName}`);
  } finally {
    await db.dropDatabase();
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "AUTOMATION_STAGING_FAILED";
  const safeCode = /^[A-Z0-9_]+$/.test(message) ? message : "AUTOMATION_STAGING_FAILED";
  const name = error instanceof Error ? error.name : "UnknownError";
  const mongoCode =
    error instanceof Error && "code" in error && typeof error.code === "number"
      ? error.code
      : undefined;
  const keyPattern =
    error instanceof Error &&
    "keyPattern" in error &&
    typeof error.keyPattern === "object" &&
    error.keyPattern !== null
      ? Object.keys(error.keyPattern).join(",")
      : undefined;
  console.error(
    `Automation staging verification failed at ${stage}: ${name}/${safeCode}${mongoCode ? ` mongoCode=${mongoCode}` : ""}${keyPattern ? ` keyPattern=${keyPattern}` : ""}`,
  );
  process.exitCode = 1;
});
