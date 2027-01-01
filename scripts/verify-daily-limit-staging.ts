import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { MongoClient } from "mongodb";
import { Queue } from "bullmq";
import { connectMongoDB } from "../src/lib/mongodb";
import { getRedis } from "../src/lib/redis";
import { getAutomationSettings, updateAutomationSettings } from "../src/modules/automation/store";
import { getAutomationSummary } from "../src/modules/automation/handoff";
import {
  selectProductionJobAutomatically,
  transitionProductionJob,
} from "../src/modules/production/store";
import type { CandidateRecord, SourceRecord } from "../src/modules/collector/store";
import type { StaffActor } from "../src/modules/newsroom/policy";

loadEnvConfig(process.cwd());
async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI_REQUIRED");
  const name = `tsd_daily_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const uri = new URL(process.env.MONGODB_URI);
  if (!["mongodb:", "mongodb+srv:"].includes(uri.protocol)) throw new Error("INVALID_URI");
  uri.pathname = "/" + name;
  process.env.MONGODB_URI = uri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== name) throw new Error("ISOLATION_FAILED");
  const queue = new Queue(name, { connection: getRedis() });
  const RealDate = Date;
  let clock = RealDate.parse("2026-12-26T20:59:59.000Z");
  class TestDate extends RealDate {
    constructor(value?: string | number) {
      super(value === undefined ? clock : value);
    }
    static now() {
      // Keep driver heartbeat and timeout clocks on real elapsed time.
      return RealDate.now();
    }
  }
  const actor: StaffActor = {
    id: randomUUID(),
    name: "Daily limit fixture",
    role: "super_admin",
    active: true,
  };
  try {
    await queue.waitUntilReady();
    const initial = await getAutomationSettings();
    const settings = await updateAutomationSettings(
      {
        expectedVersion: initial.version,
        reason: "Isolated daily limit verification",
        values: {
          ...initial,
          automationEnabled: true,
          globalPaused: false,
          automaticCandidateSelectionEnabled: true,
          automaticProductionJobCreationEnabled: true,
          maxAutomaticallySelectedPerDay: 10,
          maxActiveProductionJobs: 100,
          maxProductionConcurrency: 10,
        },
      },
      actor,
    );
    const at = new RealDate().toISOString();
    const source: SourceRecord = {
      id: randomUUID(),
      name: "Synthetic source",
      url: "https://example.org/feed",
      homepage: "https://example.org",
      type: "rss",
      region: "Kenya",
      topics: ["fintech"],
      authority: "primary",
      intervalMinutes: 60,
      accessNotes: "Isolated fixture",
      status: "active",
      approvedBy: actor.id,
      createdAt: at,
      updatedAt: at,
      failureCount: 0,
    };
    await db.collection<SourceRecord>("sources").insertOne(source);
    const candidates: CandidateRecord[] = Array.from({ length: 15 }, (_, i) => {
      const id = randomUUID();
      return {
        id,
        sourceId: source.id,
        externalId: id,
        canonicalUrl: `https://example.org/${id}`,
        title: `Synthetic Kenyan technology story ${i}`,
        summary: "Isolated test only",
        contentHash: id,
        detectedAt: at,
        publishedAt: at,
        status: "new",
        sourceName: source.name,
        sourceAuthority: "primary",
        region: "Kenya",
        topics: ["fintech"],
        verificationState: "unverified",
        mediaState: "unknown",
      };
    });
    await db.collection<CandidateRecord>("storyCandidates").insertMany(candidates);
    globalThis.Date = TestDate as DateConstructor;
    const attempts = await Promise.allSettled(
      candidates
        .slice(0, 12)
        .map((c) => selectProductionJobAutomatically({ candidateId: c.id }, settings.version)),
    );
    const accepted = attempts.flatMap((r) =>
      r.status === "fulfilled" && r.value.created ? [r.value.job] : [],
    );
    assert.equal(accepted.length, 10);
    assert.ok(
      attempts
        .filter((r) => r.status === "rejected")
        .every((r) => /DAILY_SELECTION_LIMIT|PRODUCTION_CONCURRENCY_FULL/.test(String(r.reason))),
    );
    const duplicate = await selectProductionJobAutomatically(
      { candidateId: accepted[0]!.selectedCandidateId },
      settings.version,
    );
    assert.equal(duplicate.created, false);
    const summary = await getAutomationSummary();
    assert.equal(summary.selectedToday, 10);
    assert.equal(summary.dailyRemaining, 0);
    // A fresh connection represents a restarted application/worker reading the ledger.
    const restarted = new MongoClient(uri.toString());
    await restarted.connect();
    try {
      const dayBefore = await restarted
        .db(name)
        .collection("automationSelectionDaily")
        .find()
        .toArray();
      assert.equal(
        dayBefore.reduce((sum, row) => sum + Number(row.selected), 0),
        10,
      );
    } finally {
      await restarted.close();
    }
    for (const job of accepted.slice(0, 3)) {
      const repeated = await selectProductionJobAutomatically(
        { candidateId: job.selectedCandidateId },
        settings.version,
      );
      assert.equal(repeated.created, false);
    }
    assert.equal((await getAutomationSummary()).selectedToday, 10);
    for (const job of accepted)
      await transitionProductionJob({
        id: job.id,
        expectedVersion: job.version,
        command: { type: "cancel", actorId: actor.id, note: "Isolated fixture capacity release" },
        actor,
      });
    const unused = candidates.find((c) => !accepted.some((j) => j.selectedCandidateId === c.id))!;
    await assert.rejects(
      selectProductionJobAutomatically({ candidateId: unused.id }, settings.version),
      /DAILY_SELECTION_LIMIT/,
    );
    clock += 2000;
    assert.equal((await getAutomationSummary()).selectedToday, 0);
    const next = await selectProductionJobAutomatically(
      { candidateId: unused.id },
      settings.version,
    );
    assert.equal(next.created, true);
    const lower = await updateAutomationSettings(
      {
        expectedVersion: settings.version,
        reason: "Verify lower daily capacity",
        values: { ...settings, maxAutomaticallySelectedPerDay: 1 },
      },
      actor,
    );
    await assert.rejects(
      selectProductionJobAutomatically(
        {
          candidateId: candidates.find(
            (c) => !accepted.some((j) => j.selectedCandidateId === c.id) && c.id !== unused.id,
          )!.id,
        },
        lower.version,
      ),
      /DAILY_SELECTION_LIMIT/,
    );
    const rows = await db.collection("automationSelectionDaily").find().toArray();
    assert.deepEqual(
      rows.map((r) => r.selected).sort((a, b) => a - b),
      [1, 10],
    );
    assert.equal(lower.paidAiExecutionEnabled, false);
    console.log(
      "Daily limit: concurrent ten, duplicate, eleventh, Nairobi midnight, lower limit, persisted summary passed.",
    );
  } finally {
    globalThis.Date = RealDate;
    await queue.obliterate({ force: true });
    await queue.close();
    if (db.databaseName === name) await db.dropDatabase();
    await mongoose.disconnect();
  }
}
main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(
      "Daily limit verifier failed",
      error instanceof Error
        ? error.name +
            ": " +
            (error.message.match(/^[A-Z_]+$/)
              ? error.message
              : "assertion or infrastructure error") +
            "\n" +
            error.stack
              ?.split("\n")
              .filter((line) => line.includes("verify-daily-limit-staging.ts"))
              .join("\n")
        : "unknown",
    );
    process.exit(1);
  });
