import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import type { CandidateRecord, SourceRecord } from "../src/modules/collector/store";
import type { StaffActor } from "../src/modules/newsroom/policy";
import {
  getProductionJobForLead,
  listProductionEvents,
  selectProductionJob,
} from "../src/modules/production/store";

loadEnvConfig(process.cwd());

async function main(): Promise<void> {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
  const databaseName = `tdag_a3_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const uri = new URL(process.env.MONGODB_URI);
  if (!["mongodb:", "mongodb+srv:"].includes(uri.protocol))
    throw new Error("MONGODB_URI must use a MongoDB protocol");
  uri.pathname = `/${databaseName}`;
  process.env.MONGODB_URI = uri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== databaseName)
    throw new Error("A3 probe database isolation failed");
  try {
    const actor: StaffActor = {
      id: randomUUID(),
      name: "A3 staging editor",
      role: "editor",
      active: true,
    };
    const now = new Date().toISOString();
    const source: SourceRecord = {
      id: randomUUID(),
      name: "A3 staging official source",
      url: "https://example.org/a3/feed.xml",
      homepage: "https://example.org",
      type: "rss",
      region: "Global",
      topics: ["technology"],
      authority: "primary",
      intervalMinutes: 120,
      accessNotes: "Disposable A3 fixture",
      status: "active",
      approvedBy: actor.id,
      createdAt: now,
      updatedAt: now,
      failureCount: 0,
    };
    await db.collection<SourceRecord>("sources").insertOne(source);
    const makeCandidate = (status: CandidateRecord["status"]): CandidateRecord => {
      const id = randomUUID();
      return {
        id,
        sourceId: source.id,
        externalId: id,
        canonicalUrl: `https://example.org/a3/${id}`,
        title: `A3 staging ${status} lead`,
        summary: "Synthetic selection fixture; never publish",
        contentHash: `a3-${id}`,
        detectedAt: now,
        status,
        sourceName: source.name,
        sourceAuthority: source.authority,
        region: source.region,
        topics: source.topics,
        verificationState: "unverified",
        mediaState: "unknown",
      };
    };
    const selected = makeCandidate("new");
    const ignored = makeCandidate("ignored");
    const rejected = makeCandidate("rejected");
    await db
      .collection<CandidateRecord>("storyCandidates")
      .insertMany([selected, ignored, rejected]);
    const [first, repeated] = await Promise.all([
      selectProductionJob({ candidateId: selected.id }, actor),
      selectProductionJob({ candidateId: selected.id }, actor),
    ]);
    assert.equal(first.id, repeated.id);
    assert.equal(first.selectedBy, actor.id);
    assert.equal(first.stage, "evidence");
    assert.equal((await getProductionJobForLead({ candidateId: selected.id }))?.id, first.id);
    assert.deepEqual(
      (await listProductionEvents(first.id)).map((event) => event.action),
      ["selected"],
    );
    await assert.rejects(
      selectProductionJob({ candidateId: ignored.id }, actor),
      /CANDIDATE_UNAVAILABLE/,
    );
    await assert.rejects(
      selectProductionJob({ candidateId: rejected.id }, actor),
      /CANDIDATE_UNAVAILABLE/,
    );
    await db
      .collection("storyCandidates")
      .updateOne({ id: selected.id }, { $set: { status: "rejected" } });
    await assert.rejects(
      selectProductionJob({ candidateId: selected.id }, actor),
      /CANDIDATE_UNAVAILABLE/,
    );
    assert.equal(await db.collection("storyProductionJobs").countDocuments({}), 1);
    assert.equal(await db.collection("articles").countDocuments({}), 0);
    process.stdout.write(
      "A3 staging probe passed: one durable editor selection, one audit event, duplicate replay, and ignored/rejected gates.\n",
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
    `A3 staging probe failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
