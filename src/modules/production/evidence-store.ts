import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import type { CandidateRecord } from "@/modules/collector/store";
import type { StaffActor } from "@/modules/newsroom/policy";
import {
  applyEvidenceAction,
  evidenceHash,
  evidencePackSchema,
  evidenceReadiness,
  newEvidencePack,
  type EvidenceAction,
  type EvidencePack,
} from "./evidence";
import { getProductionJob, transitionProductionJob } from "./store";
import { stageInputHash } from "./workflow";

type EvidenceEvent = {
  id: string;
  packId: string;
  jobId: string;
  version: number;
  action: EvidenceAction["type"] | "created" | "completed";
  actorId: string;
  at: string;
  note?: string;
};

async function collections() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  return {
    packs: db.collection<EvidencePack>("storyEvidencePacks"),
    events: db.collection<EvidenceEvent>("storyEvidenceEvents"),
    candidates: db.collection<CandidateRecord>("storyCandidates"),
  };
}

let indexes: Promise<void> | undefined;
async function ensureIndexes(): Promise<void> {
  if (!indexes)
    indexes = (async () => {
      const c = await collections();
      await Promise.all([
        c.packs.createIndex({ jobId: 1, sourceFingerprint: 1 }, { unique: true }),
        c.events.createIndex({ packId: 1, version: 1 }, { unique: true }),
      ]);
    })().catch((error: unknown) => {
      indexes = undefined;
      throw error;
    });
  return indexes;
}

function mayEdit(actor: StaffActor): boolean {
  return actor.active && ["super_admin", "editor", "researcher"].includes(actor.role);
}

export async function getEvidencePack(jobId: string): Promise<EvidencePack | null> {
  const job = await getProductionJob(jobId);
  if (!job) return null;
  const record = await (
    await collections()
  ).packs.findOne({
    jobId,
    sourceFingerprint: job.sourceFingerprint,
  });
  return record ? evidencePackSchema.parse(record) : null;
}

export async function beginEvidencePack(jobId: string, actor: StaffActor): Promise<EvidencePack> {
  if (!mayEdit(actor)) throw new Error("FORBIDDEN");
  await ensureIndexes();
  let job = await getProductionJob(jobId);
  if (!job) throw new Error("NOT_FOUND");
  if (job.stage !== "evidence" || !["queued", "running"].includes(job.state))
    throw new Error("EVIDENCE_STAGE_UNAVAILABLE");
  const existing = await getEvidencePack(jobId);
  if (existing) return existing;
  if (job.state === "queued") {
    job = await transitionProductionJob({
      id: job.id,
      expectedVersion: job.version,
      command: { type: "start" },
    });
    if (job.state !== "running") throw new Error("SOURCE_CHANGED");
  }
  const c = await collections();
  const candidates = await c.candidates
    .find({ id: { $in: job.sourceSnapshots.map((source) => source.candidateId) } })
    .toArray();
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const pack = newEvidencePack({
    jobId,
    sourceFingerprint: job.sourceFingerprint,
    sources: job.sourceSnapshots.map((snapshot) => ({
      snapshot,
      summary: byId.get(snapshot.candidateId)?.summary ?? "",
    })),
    actorId: actor.id,
    at: new Date().toISOString(),
  });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const result = await c.packs.updateOne(
        { jobId, sourceFingerprint: job.sourceFingerprint },
        { $setOnInsert: pack },
        { upsert: true, session, ignoreUndefined: true },
      );
      if (result.upsertedCount)
        await c.events.insertOne(
          {
            id: randomUUID(),
            packId: pack.id,
            jobId,
            version: 1,
            action: "created",
            actorId: actor.id,
            at: pack.createdAt,
          },
          { session },
        );
    });
  } finally {
    await session.endSession();
  }
  const saved = await getEvidencePack(jobId);
  if (!saved) throw new Error("EVIDENCE_CREATE_FAILED");
  return saved;
}

export async function updateEvidencePack(input: {
  jobId: string;
  expectedVersion: number;
  action: EvidenceAction;
  actor: StaffActor;
}): Promise<EvidencePack> {
  if (!mayEdit(input.actor)) throw new Error("FORBIDDEN");
  await ensureIndexes();
  const job = await getProductionJob(input.jobId);
  if (!job) throw new Error("NOT_FOUND");
  if (job.stage !== "evidence" || job.state !== "running")
    throw new Error("EVIDENCE_STAGE_UNAVAILABLE");
  const c = await collections();
  const session = await mongoose.startSession();
  let saved: EvidencePack | undefined;
  try {
    await session.withTransaction(async () => {
      const currentRecord = await c.packs.findOne(
        { jobId: input.jobId, sourceFingerprint: job.sourceFingerprint },
        { session },
      );
      if (!currentRecord) throw new Error("EVIDENCE_NOT_FOUND");
      const current = evidencePackSchema.parse(currentRecord);
      if (current.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
      const next = applyEvidenceAction(
        current,
        input.action,
        input.actor.id,
        new Date().toISOString(),
      );
      const result = await c.packs.replaceOne({ id: current.id, version: current.version }, next, {
        session,
        ignoreUndefined: true,
      });
      if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
      await c.events.insertOne(
        {
          id: randomUUID(),
          packId: next.id,
          jobId: next.jobId,
          version: next.version,
          action: input.action.type,
          actorId: input.actor.id,
          at: next.updatedAt,
        },
        { session },
      );
      saved = next;
    });
  } finally {
    await session.endSession();
  }
  if (!saved) throw new Error("EVIDENCE_UPDATE_FAILED");
  return saved;
}

export async function completeEvidencePack(input: {
  jobId: string;
  expectedVersion: number;
  actor: StaffActor;
  approvalNote?: string;
}): Promise<EvidencePack> {
  if (!input.actor.active || !["super_admin", "editor"].includes(input.actor.role))
    throw new Error("FORBIDDEN");
  const job = await getProductionJob(input.jobId);
  if (!job) throw new Error("NOT_FOUND");
  if (job.stage !== "evidence" || job.state !== "running")
    throw new Error("EVIDENCE_STAGE_UNAVAILABLE");
  const pack = await getEvidencePack(job.id);
  if (!pack) throw new Error("EVIDENCE_NOT_FOUND");
  if (pack.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
  if (pack.status !== "collecting") throw new Error("EVIDENCE_LOCKED");
  const issues = evidenceReadiness(pack);
  if (issues.length) throw new Error("EVIDENCE_NOT_READY");
  const c = await collections();
  const at = new Date().toISOString();
  const ready = evidencePackSchema.parse({
    ...pack,
    status: "ready",
    version: pack.version + 1,
    updatedAt: at,
    updatedBy: input.actor.id,
  });
  await transitionProductionJob(
    {
      id: job.id,
      expectedVersion: job.version,
      command: {
        type: "complete",
        output: {
          stage: "evidence",
          artifactRef: `evidence-pack:${pack.id}:v${pack.version}`,
          inputHash: stageInputHash(job),
          outputHash: evidenceHash(pack),
          agentVersion: "editor-evidence-v1",
          warnings: [],
          completedAt: at,
        },
      },
    },
    {
      onTransition: async ({ session }) => {
        const result = await c.packs.replaceOne(
          { id: pack.id, version: pack.version, sourceFingerprint: job.sourceFingerprint },
          ready,
          { session, ignoreUndefined: true },
        );
        if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
        await c.events.insertOne(
          {
            id: randomUUID(),
            packId: ready.id,
            jobId: ready.jobId,
            version: ready.version,
            action: "completed",
            actorId: input.actor.id,
            at,
            ...(input.approvalNote ? { note: input.approvalNote.slice(0, 500) } : {}),
          },
          { session },
        );
      },
    },
  );
  return ready;
}
