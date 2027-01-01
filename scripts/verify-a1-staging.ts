import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import type { CandidateRecord, SourceRecord } from "../src/modules/collector/store";
import type { StaffActor } from "../src/modules/newsroom/policy";
import {
  listProductionEvents,
  selectProductionJob,
  transitionProductionJob,
} from "../src/modules/production/store";

loadEnvConfig(process.cwd());

async function main(): Promise<void> {
  const configuredUri = process.env.MONGODB_URI;
  if (!configuredUri) throw new Error("MONGODB_URI is required");
  const databaseName = `tdag_a1_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const probeUri = new URL(configuredUri);
  if (!["mongodb:", "mongodb+srv:"].includes(probeUri.protocol))
    throw new Error("MONGODB_URI must use a MongoDB protocol");
  probeUri.pathname = `/${databaseName}`;
  process.env.MONGODB_URI = probeUri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  if (db.databaseName !== databaseName) throw new Error("A1 probe database isolation failed");

  const sourceId = randomUUID();
  const candidateId = randomUUID();
  const actor: StaffActor = {
    id: randomUUID(),
    name: "A1 staging probe",
    role: "editor",
    active: true,
  };
  const now = new Date().toISOString();
  const source: SourceRecord = {
    id: sourceId,
    name: "A1 staging probe source",
    url: `https://example.org/a1/${sourceId}.xml`,
    homepage: "https://example.org",
    type: "rss",
    region: "Kenya",
    topics: ["technology"],
    authority: "primary",
    intervalMinutes: 60,
    accessNotes: "Disposable A1 integration fixture",
    status: "active",
    createdAt: now,
    updatedAt: now,
    approvedBy: actor.id,
    failureCount: 0,
  };
  const candidate: CandidateRecord = {
    id: candidateId,
    sourceId,
    externalId: candidateId,
    canonicalUrl: `https://example.org/a1/${candidateId}`,
    title: "A1 staging transaction probe",
    summary: "Synthetic fixture, never publish",
    contentHash: "fixture-v1",
    detectedAt: now,
    status: "new",
    sourceName: source.name,
    sourceAuthority: source.authority,
    region: source.region,
    topics: source.topics,
    verificationState: "unverified",
    mediaState: "unknown",
  };
  try {
    await db.collection<SourceRecord>("sources").insertOne(source);
    await db.collection<CandidateRecord>("storyCandidates").insertOne(candidate);

    const [first, repeated] = await Promise.all([
      selectProductionJob({ candidateId }, actor),
      selectProductionJob({ candidateId }, actor),
    ]);
    assert.equal(repeated.id, first.id, "Selection should be idempotent");
    await assert.rejects(
      selectProductionJob({ candidateId }, { ...actor, role: "writer" }),
      /FORBIDDEN/,
    );

    const running = await transitionProductionJob({
      id: first.id,
      expectedVersion: first.version,
      command: { type: "start" },
    });
    await assert.rejects(
      transitionProductionJob({
        id: first.id,
        expectedVersion: first.version,
        command: {
          type: "fail",
          code: "PROVIDER_TIMEOUT",
          detail: "Fixture timeout",
          retryable: true,
        },
      }),
      /VERSION_CONFLICT/,
    );
    const failed = await transitionProductionJob({
      id: first.id,
      expectedVersion: running.version,
      command: {
        type: "fail",
        code: "PROVIDER_TIMEOUT",
        detail: "Fixture timeout",
        retryable: true,
      },
    });
    const retried = await transitionProductionJob({
      id: first.id,
      expectedVersion: failed.version,
      command: { type: "retry", actorId: actor.id, note: "Staging retry proof" },
      actor,
    });
    await db
      .collection<CandidateRecord>("storyCandidates")
      .updateOne({ id: candidateId }, { $set: { contentHash: "fixture-v2" } });
    const attention = await transitionProductionJob({
      id: first.id,
      expectedVersion: retried.version,
      command: { type: "start" },
    });
    assert.equal(attention.state, "needs_attention", "Changed source must stop work");
    const refreshed = await transitionProductionJob({
      id: first.id,
      expectedVersion: attention.version,
      command: { type: "refresh_sources", actorId: actor.id, note: "Rechecked fixture source" },
      actor,
    });
    assert.equal(refreshed.state, "queued");
    assert.equal(refreshed.sourceSnapshots[0].contentHash, "fixture-v2");
    const events = await listProductionEvents(first.id);
    assert.deepEqual(
      events.map((event) => event.version),
      [1, 2, 3, 4, 5, 6],
    );
    assert.deepEqual(
      events.map((event) => event.action),
      ["selected", "started", "failed", "retried", "needs_attention", "sources_refreshed"],
    );
    process.stdout.write(
      "A1 staging probe passed: idempotency, role gate, version conflict, transaction events, stale-source pause, and refresh.\n",
    );
  } finally {
    try {
      if (db.databaseName !== databaseName) throw new Error("Refusing to clean another database");
      await db.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `A1 staging probe failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
