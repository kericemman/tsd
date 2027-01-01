import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import type { CandidateRecord, SourceRecord } from "../src/modules/collector/store";
import type { StaffActor } from "../src/modules/newsroom/policy";
import {
  beginEvidencePack,
  completeEvidencePack,
  getEvidencePack,
  updateEvidencePack,
} from "../src/modules/production/evidence-store";
import { evidenceReadiness } from "../src/modules/production/evidence";
import { getProductionJob, selectProductionJob } from "../src/modules/production/store";

loadEnvConfig(process.cwd());

async function main(): Promise<void> {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
  const databaseName = `tdag_a4_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const uri = new URL(process.env.MONGODB_URI);
  if (!["mongodb:", "mongodb+srv:"].includes(uri.protocol))
    throw new Error("MONGODB_URI must use a MongoDB protocol");
  uri.pathname = `/${databaseName}`;
  process.env.MONGODB_URI = uri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== databaseName)
    throw new Error("A4 probe database isolation failed");
  try {
    const editor: StaffActor = {
      id: randomUUID(),
      name: "A4 staging editor",
      role: "editor",
      active: true,
    };
    const researcher: StaffActor = { ...editor, id: randomUUID(), role: "researcher" };
    const now = new Date().toISOString();
    const source: SourceRecord = {
      id: randomUUID(),
      name: "A4 staging official source",
      url: "https://example.org/a4/feed.xml",
      homepage: "https://example.org",
      type: "rss",
      region: "Kenya",
      topics: ["technology"],
      authority: "primary",
      intervalMinutes: 120,
      accessNotes: "Disposable evidence fixture",
      status: "active",
      approvedBy: editor.id,
      createdAt: now,
      updatedAt: now,
      failureCount: 0,
    };
    const candidate: CandidateRecord = {
      id: randomUUID(),
      sourceId: source.id,
      externalId: randomUUID(),
      canonicalUrl: "https://example.org/a4/announcement",
      title: "Official service announcement",
      summary: "The agency launched a new service in Kenya on 9 October.",
      contentHash: "a4-fixture-v1",
      detectedAt: now,
      status: "new",
      sourceName: source.name,
      sourceAuthority: source.authority,
      region: source.region,
      topics: source.topics,
      verificationState: "unverified",
      mediaState: "unknown",
    };
    await db.collection<SourceRecord>("sources").insertOne(source);
    await db.collection<CandidateRecord>("storyCandidates").insertOne(candidate);
    const job = await selectProductionJob({ candidateId: candidate.id }, editor);
    let pack = await beginEvidencePack(job.id, researcher);
    assert.equal(pack.documents.length, 1);
    assert.equal(pack.documents[0].kind, "feed_excerpt");
    assert.equal((await getProductionJob(job.id))?.state, "running");
    assert.equal((await beginEvidencePack(job.id, researcher)).id, pack.id);

    const feedId = pack.documents[0].id;
    pack = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor: researcher,
      action: {
        type: "add_document",
        url: candidate.canonicalUrl,
        title: candidate.title,
        publisher: source.name,
        authority: "primary",
        excerpt: candidate.summary,
        locator: "Official announcement paragraph 1",
      },
    });
    pack = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor: researcher,
      action: { type: "remove_document", documentId: feedId },
    });

    pack = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor: researcher,
      action: {
        type: "add_claim",
        text: "The agency launched a new service in Kenya.",
        important: true,
      },
    });
    await assert.rejects(
      updateEvidencePack({
        jobId: job.id,
        expectedVersion: 1,
        actor: researcher,
        action: { type: "add_claim", text: "Stale edit", important: false },
      }),
      /VERSION_CONFLICT/,
    );
    pack = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor: researcher,
      action: {
        type: "link_claim",
        claimId: pack.claims[0].id,
        documentId: pack.documents[0].id,
        relation: "supports",
        passage: "launched a new service in Kenya",
        locator: "Collector feed summary",
      },
    });
    pack = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor: researcher,
      action: {
        type: "add_timeline",
        at: now,
        precision: "day",
        description: "The announcement was published.",
        documentIds: [pack.documents[0].id],
      },
    });
    assert.deepEqual(evidenceReadiness(pack), []);
    await assert.rejects(
      completeEvidencePack({ jobId: job.id, expectedVersion: pack.version, actor: researcher }),
      /FORBIDDEN/,
    );
    const ready = await completeEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor: editor,
    });
    assert.equal(ready.status, "ready");
    assert.equal((await getEvidencePack(job.id))?.status, "ready");
    const advanced = await getProductionJob(job.id);
    assert.equal(advanced?.stage, "research");
    assert.equal(advanced?.state, "queued");
    assert.equal(advanced?.outputs[0].stage, "evidence");
    assert.equal(await db.collection("storyEvidenceEvents").countDocuments({}), 7);
    assert.equal(await db.collection("articles").countDocuments({}), 0);
    process.stdout.write(
      "A4 staging probe passed: source extract, claim passage, timeline, role gate, version conflict, audit, and research handoff.\n",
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
    `A4 staging probe failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
