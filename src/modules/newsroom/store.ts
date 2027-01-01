import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import type { ClientSession } from "mongodb";
import { connectMongoDB } from "@/lib/mongodb";
import type { EditorialStatus } from "@/modules/editorial/contracts";
import { checkStoryQuality } from "./quality";
import {
  canEdit,
  canTransition,
  isApprovingOwner,
  requiresQualityGate,
  type StaffActor,
  type StaffRole,
} from "./policy";
import {
  newDraft,
  storyInputSchema,
  storyRecordSchema,
  type StoryInput,
  type StoryRecord,
} from "./story";
import { tokenDigest } from "./security";
import { reopenForRevision, productionJobSchema } from "@/modules/production/workflow";
import {
  classifyRevisionFeedback,
  type RevisionCategory,
} from "@/modules/production/revision-routing";
import { evidenceHash, evidencePackSchema } from "@/modules/production/evidence";
import { stageInputHash } from "@/modules/production/workflow";

async function synchronizeOwnerDecision(
  story: StoryRecord,
  actor: StaffActor,
  reason: string | undefined,
  session: ClientSession,
  categories: RevisionCategory[],
) {
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const jobs = db.collection("storyProductionJobs");
  const record = await jobs.findOne({ "storyBinding.storyId": story.id }, { session });
  if (!record) return;
  const job = productionJobSchema.parse(record);
  if (job.state !== "ready_for_owner") throw new Error("PRODUCTION_STATE_CHANGED");
  const now = story.updatedAt;
  const id = randomUUID();
  let next =
    story.status === "rejected"
      ? productionJobSchema.parse({
          ...job,
          version: job.version + 1,
          state: "cancelled",
          stage: "editorial_review",
          editorSignoff: undefined,
          ownerNotification: { status: "not_queued" },
          issue: {
            code: "OWNER_REJECTED",
            detail: reason ?? "Rejected by owner",
            retryable: false,
            at: now,
          },
          updatedAt: now,
        })
      : reopenForRevision(job, {
          actorId: actor.id,
          revision: story.revision,
          note: reason ?? "",
          categories,
          at: now,
          id,
        });
  if (
    next.stage === "evidence" &&
    story.status !== "rejected" &&
    !categories.includes("unsupported_claim")
  ) {
    const packs = db.collection("storyEvidencePacks");
    const record = await packs.findOne(
      { jobId: job.id, sourceFingerprint: job.sourceFingerprint },
      { session },
    );
    if (record) {
      const previous = evidencePackSchema.parse(record);
      const updated = evidencePackSchema.parse({
        ...previous,
        revisionRequestId: id,
        version: previous.version + 1,
        updatedAt: now,
        updatedBy: actor.id,
      });
      // Preserve the earlier reviewed evidence and its exact relationships.
      await db
        .collection("storyEvidenceRevisionHistory")
        .insertOne(
          { jobId: job.id, revisionRequestId: id, snapshot: previous, at: now },
          { session },
        );
      await packs.replaceOne({ _id: record._id, version: previous.version }, updated, { session });
      if (updated.status === "ready") {
        next = productionJobSchema.parse({
          ...next,
          stage: "research",
          state: "queued",
          issue: undefined,
          outputs: [
            {
              stage: "evidence",
              artifactRef: `evidence-pack:${updated.id}:v${updated.version}`,
              inputHash: stageInputHash(next, "evidence"),
              outputHash: evidenceHash(updated),
              agentVersion: "reused-reviewed-evidence-v1",
              warnings: [],
              completedAt: now,
            },
          ],
        });
      }
    }
  }
  if (next.stage === "evidence" && story.status !== "rejected") {
    next = productionJobSchema.parse({
      ...next,
      state: "needs_attention",
      issue: {
        code: "EVIDENCE_REVIEW_REQUIRED",
        detail:
          "The requested factual correction needs verified supporting evidence before research can resume.",
        retryable: false,
        at: now,
      },
    });
  }
  if (next.stage === "media_discovery" && story.status !== "rejected") {
    const packs = db.collection("storyMediaPacks");
    const record = await packs.findOne({ jobId: job.id }, { session });
    if (record) {
      await db
        .collection("storyMediaRevisionHistory")
        .insertOne(
          { jobId: job.id, revisionRequestId: id, snapshot: record, at: now },
          { session },
        );
      const { _id, ...previous } = record;
      await packs.replaceOne(
        { _id },
        {
          ...previous,
          status: "collecting",
          decision: undefined,
          selectedCandidateId: undefined,
          decisionNote: undefined,
          version: Number(previous.version) + 1,
          updatedAt: now,
          candidates: Array.isArray(previous.candidates)
            ? previous.candidates.map((candidate: Record<string, unknown>) =>
                candidate.id === previous.selectedCandidateId
                  ? {
                      ...candidate,
                      rightsStatus: "pending",
                      reviewedBy: undefined,
                      reviewedAt: undefined,
                    }
                  : candidate,
              )
            : [],
        },
        { session, ignoreUndefined: true },
      );
    }
  }
  const result = await jobs.replaceOne({ id: job.id, version: job.version }, next, {
    session,
    ignoreUndefined: true,
  });
  if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
  await db.collection("storyProductionEvents").insertOne(
    {
      id,
      jobId: job.id,
      version: next.version,
      action:
        story.status === "rejected"
          ? "cancelled"
          : next.state === "queued"
            ? "revision_requested"
            : "needs_attention",
      stage: next.stage,
      nextStage: next.stage,
      actorId: actor.id,
      code: story.status === "rejected" ? "OWNER_REJECTED" : "REVISION_REQUIRES_WORK",
      note: reason,
      at: now,
    },
    { session },
  );
}

type StaffUser = StaffActor & { email: string; passwordHash: string; createdAt: string };
type StaffSession = { tokenHash: string; userId: string; createdAt: string; expiresAt: Date };
type AuditRecord = {
  id: string;
  actorId: string;
  storyId: string;
  action: string;
  at: string;
  fromRevision?: number;
  toRevision?: number;
  reason?: string;
};
type RevisionRecord = {
  storyId: string;
  revision: number;
  snapshot: StoryRecord;
  actorId: string;
  at: string;
};

async function validateMediaReferences(
  story: StoryRecord,
  session?: ClientSession,
  requireApproval = false,
): Promise<void> {
  const ids = [
    ...(story.hero?.mediaAssetId ? [story.hero.mediaAssetId] : []),
    ...story.document.content.flatMap((node) =>
      node.type === "image" ? [node.attrs.mediaAssetId] : [],
    ),
  ];
  const uniqueIds = [...new Set(ids)];
  if (!uniqueIds.length) return;
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const filter: Record<string, unknown> = {
    id: { $in: uniqueIds },
    archivedAt: { $exists: false },
    uploadStatus: "uploaded",
    processingStatus: "ready",
  };
  if (requireApproval) filter.approvalStatus = "approved";
  const valid = await db
    .collection<{ id: string }>("mediaAssets")
    .find(filter, { session })
    .project({ id: 1 })
    .toArray();
  if (new Set(valid.map((asset) => asset.id)).size !== uniqueIds.length)
    throw new Error(requireApproval ? "MEDIA_ASSET_NOT_APPROVED" : "MEDIA_ASSET_NOT_READY");
}

async function associateStoryMedia(story: StoryRecord): Promise<void> {
  const ids = [
    ...(story.hero?.mediaAssetId ? [story.hero.mediaAssetId] : []),
    ...story.document.content.flatMap((node) =>
      node.type === "image" ? [node.attrs.mediaAssetId] : [],
    ),
  ];
  if (!ids.length) return;
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  await db
    .collection("mediaAssets")
    .updateMany(
      { id: { $in: [...new Set(ids)] }, archivedAt: { $exists: false } },
      { $set: { storyId: story.id, updatedAt: new Date().toISOString() }, $inc: { version: 1 } },
    );
}

async function collections() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  return {
    users: db.collection<StaffUser>("staffUsers"),
    sessions: db.collection<StaffSession>("staffSessions"),
    stories: db.collection<StoryRecord>("articles"),
    revisions: db.collection<RevisionRecord>("articleRevisions"),
    audit: db.collection<AuditRecord>("auditLogs"),
    attempts: db.collection<{ key: string; count: number; expiresAt: Date }>("staffLoginAttempts"),
    security: db.collection<{
      id: string;
      email: string;
      event: "login_success" | "login_failure" | "logout";
      userId?: string;
      at: string;
    }>("staffSecurityEvents"),
  };
}

let indexesPromise: Promise<void> | undefined;
export function ensureNewsroomIndexes(): Promise<void> {
  if (!indexesPromise)
    indexesPromise = (async () => {
      const c = await collections();
      await Promise.all([
        c.users.createIndex({ email: 1 }, { unique: true }),
        c.sessions.createIndex({ tokenHash: 1 }, { unique: true }),
        c.users.createIndex(
          { role: 1 },
          { unique: true, partialFilterExpression: { role: "super_admin" } },
        ),
        c.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        c.stories.createIndex({ slug: 1 }, { unique: true }),
        c.stories.createIndex({ status: 1, publishedAt: -1 }),
        c.stories.createIndex({ category: 1, publishedAt: -1 }),
        c.stories.createIndex({ headline: "text", standfirst: "text" }),
        c.revisions.createIndex({ storyId: 1, revision: 1 }, { unique: true }),
        c.audit.createIndex({ storyId: 1, at: -1 }),
        c.attempts.createIndex({ key: 1 }, { unique: true }),
        c.attempts.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        c.security.createIndex({ email: 1, at: -1 }),
      ]);
    })().catch((error: unknown) => {
      indexesPromise = undefined;
      throw error;
    });
  return indexesPromise;
}

export async function getStaffByEmail(email: string): Promise<StaffUser | null> {
  const c = await collections();
  return c.users.findOne({ email: email.toLowerCase().trim() });
}

export async function getStaffById(id: string): Promise<StaffActor | null> {
  const user = await (
    await collections()
  ).users.findOne({ id, active: true }, { projection: { id: 1, name: 1, role: 1, active: 1 } });
  return user ? { id: user.id, name: user.name, role: user.role, active: user.active } : null;
}

export async function createStaffUser(input: {
  name: string;
  email: string;
  passwordHash: string;
  role: StaffRole;
}): Promise<StaffActor> {
  await ensureNewsroomIndexes();
  const c = await collections();
  const user: StaffUser = {
    id: randomUUID(),
    name: input.name.trim(),
    email: input.email.toLowerCase().trim(),
    passwordHash: input.passwordHash,
    role: input.role,
    active: true,
    createdAt: new Date().toISOString(),
  };
  await c.users.insertOne(user);
  return { id: user.id, name: user.name, role: user.role, active: user.active };
}

export async function countOwners(): Promise<number> {
  const c = await collections();
  return c.users.countDocuments({ role: "super_admin" });
}

export async function resetSuperAdminPassword(passwordHash: string): Promise<string> {
  const c = await collections();
  const ownerCount = await c.users.countDocuments({ role: "super_admin" });
  if (ownerCount !== 1)
    throw new Error(
      ownerCount === 0
        ? "No super-admin account was found"
        : "More than one super-admin account was found",
    );
  const owner = await c.users.findOne({ role: "super_admin" }, { projection: { id: 1, email: 1 } });
  if (!owner) throw new Error("No super-admin account was found");
  const result = await c.users.updateOne(
    { id: owner.id, role: "super_admin" },
    { $set: { passwordHash } },
  );
  if (!result.matchedCount) throw new Error("Super-admin account changed during recovery");
  await c.sessions.deleteMany({ userId: owner.id });
  return owner.email;
}

export async function consumeLoginAttempt(key: string, limit = 10): Promise<boolean> {
  await ensureNewsroomIndexes();
  const c = await collections();
  const now = new Date();
  const expiry = new Date(now.getTime() + 15 * 60_000);
  const active = { $gt: ["$expiresAt", now] };
  const attempt = await c.attempts.findOneAndUpdate(
    { key },
    [
      {
        $set: {
          count: { $cond: [active, { $add: ["$count", 1] }, 1] },
          expiresAt: { $cond: [active, "$expiresAt", expiry] },
        },
      },
    ],
    { upsert: true, returnDocument: "after" },
  );
  return (attempt?.count ?? limit + 1) <= limit;
}

export async function clearLoginAttempts(key: string): Promise<void> {
  const c = await collections();
  await c.attempts.deleteOne({ key });
}

export async function recordSecurityEvent(
  email: string,
  event: "login_success" | "login_failure" | "logout",
  userId?: string,
): Promise<void> {
  const c = await collections();
  await c.security.insertOne({
    id: randomUUID(),
    email: email.toLowerCase().trim(),
    event,
    userId,
    at: new Date().toISOString(),
  });
}

export async function createStaffSession(userId: string, token: string): Promise<void> {
  const c = await collections();
  await c.sessions.insertOne({
    tokenHash: tokenDigest(token),
    userId,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 12 * 60 * 60_000),
  });
}

export async function revokeStaffSession(token: string): Promise<void> {
  const c = await collections();
  await c.sessions.deleteOne({ tokenHash: tokenDigest(token) });
}

export async function staffForSession(token: string | undefined): Promise<StaffActor | null> {
  if (!token) return null;
  const c = await collections();
  const session = await c.sessions.findOne({
    tokenHash: tokenDigest(token),
    expiresAt: { $gt: new Date() },
  });
  if (!session) return null;
  const user = await c.users.findOne({ id: session.userId, active: true });
  return user ? { id: user.id, name: user.name, role: user.role, active: user.active } : null;
}

export async function listNewsroomStories(
  limit = 50,
  statuses: readonly EditorialStatus[] = [],
): Promise<StoryRecord[]> {
  const c = await collections();
  const records = await c.stories
    .find(statuses.length ? { status: { $in: [...statuses] } } : {})
    .sort({ updatedAt: -1 })
    .limit(Math.min(limit, 100))
    .toArray();
  return records.map((record) => storyRecordSchema.parse(record));
}

export async function newsroomStoryCounts(): Promise<Partial<Record<EditorialStatus, number>>> {
  const c = await collections();
  const groups = await c.stories
    .aggregate<{ _id: EditorialStatus; count: number }>([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ])
    .toArray();
  return Object.fromEntries(groups.map((group) => [group._id, group.count]));
}

export async function searchNewsroomStories(input: {
  statuses: readonly EditorialStatus[];
  query?: string;
  category?: string;
  page?: number;
  limit?: number;
}): Promise<{ stories: StoryRecord[]; total: number }> {
  const c = await collections();
  const filter: Record<string, unknown> = {};
  if (input.statuses.length) filter.status = { $in: [...input.statuses] };
  const query = input.query?.trim().slice(0, 80);
  if (query)
    filter.headline = { $regex: query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
  if (input.category) filter.category = input.category;
  const limit = Math.max(1, Math.min(input.limit ?? 12, 30));
  const page = Math.max(1, Math.min(input.page ?? 1, 1000));
  const [records, total] = await Promise.all([
    c.stories
      .find(filter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    c.stories.countDocuments(filter),
  ]);
  return { stories: records.map((record) => storyRecordSchema.parse(record)), total };
}

export async function getNewsroomStory(id: string): Promise<StoryRecord | null> {
  const c = await collections();
  const record = await c.stories.findOne({ id });
  return record ? storyRecordSchema.parse(record) : null;
}

export async function listStoryHistory(
  id: string,
): Promise<{ revisions: RevisionRecord[]; audit: AuditRecord[] }> {
  const c = await collections();
  const [revisions, audit] = await Promise.all([
    c.revisions.find({ storyId: id }).sort({ revision: -1 }).limit(50).toArray(),
    c.audit.find({ storyId: id }).sort({ at: -1 }).limit(100).toArray(),
  ]);
  return { revisions, audit };
}

export async function createStory(input: StoryInput, actor: StaffActor): Promise<StoryRecord> {
  if (!actor.active || !canEdit(actor.role)) throw new Error("FORBIDDEN");
  if (input.hero?.rightsStatus === "approved" && !["super_admin", "editor"].includes(actor.role))
    throw new Error("FORBIDDEN");
  await ensureNewsroomIndexes();
  const c = await collections();
  const story = newDraft(storyInputSchema.parse(input));
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await validateMediaReferences(story, session);
      await c.stories.insertOne(story, { session });
      await c.revisions.insertOne(
        { storyId: story.id, revision: 1, snapshot: story, actorId: actor.id, at: story.createdAt },
        { session },
      );
      await c.audit.insertOne(
        {
          id: randomUUID(),
          actorId: actor.id,
          storyId: story.id,
          action: "created",
          at: story.createdAt,
          toRevision: 1,
        },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
  await associateStoryMedia(story);
  return story;
}

export async function insertProductionDraft(
  story: StoryRecord,
  actorId: string,
  session: ClientSession,
): Promise<void> {
  const c = await collections();
  await c.stories.insertOne(story, { session });
  await c.revisions.insertOne(
    { storyId: story.id, revision: 1, snapshot: story, actorId, at: story.createdAt },
    { session },
  );
  await c.audit.insertOne(
    {
      id: randomUUID(),
      actorId,
      storyId: story.id,
      action: "production_draft_created",
      at: story.createdAt,
      toRevision: 1,
    },
    { session },
  );
}

export async function saveStory(
  id: string,
  expectedRevision: number,
  input: StoryInput,
  actor: StaffActor,
  assistance?: { kind: "citation_assistance" },
): Promise<StoryRecord> {
  if (!actor.active || !canEdit(actor.role)) throw new Error("FORBIDDEN");
  const c = await collections();
  const session = await mongoose.startSession();
  let saved: StoryRecord | null = null;
  try {
    await session.withTransaction(async () => {
      const current = await c.stories.findOne({ id }, { session });
      if (!current) throw new Error("NOT_FOUND");
      if (current.revision !== expectedRevision) throw new Error("REVISION_CONFLICT");
      if (
        !["draft", "researching", "editorial_review", "ready_for_review"].includes(current.status)
      )
        throw new Error("STATUS_LOCKED");
      const parsed = storyInputSchema.parse(input);
      if (
        parsed.hero?.rightsStatus === "approved" &&
        current.hero?.rightsStatus !== "approved" &&
        !["super_admin", "editor"].includes(actor.role)
      )
        throw new Error("FORBIDDEN");
      saved = storyRecordSchema.parse({
        ...current,
        ...parsed,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
      });
      await validateMediaReferences(saved, session);
      const result = await c.stories.replaceOne({ id, revision: expectedRevision }, saved, {
        session,
      });
      if (!result.matchedCount) throw new Error("REVISION_CONFLICT");
      await c.revisions.insertOne(
        {
          storyId: id,
          revision: saved.revision,
          snapshot: saved,
          actorId: assistance ? "system:citation-assistance" : actor.id,
          at: saved.updatedAt,
        },
        { session },
      );
      await c.audit.insertOne(
        {
          id: randomUUID(),
          actorId: assistance ? "system:citation-assistance" : actor.id,
          storyId: id,
          action: assistance ? "citation_assistance_saved" : "saved",
          ...(assistance ? { reason: `Authorized by staff account ${actor.id}` } : {}),
          at: saved.updatedAt,
          fromRevision: expectedRevision,
          toRevision: saved.revision,
        },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
  if (!saved) throw new Error("SAVE_FAILED");
  await associateStoryMedia(saved);
  return saved;
}

/** Persist a generated revision within the production transition transaction. */
export async function writeProductionRevision(
  id: string,
  expectedRevision: number,
  input: StoryInput,
  session: ClientSession,
): Promise<StoryRecord> {
  const c = await collections();
  const current = await c.stories.findOne({ id }, { session });
  if (!current || current.revision !== expectedRevision || current.status !== "editorial_review")
    throw new Error("STORY_REVISION_CHANGED");
  const saved = storyRecordSchema.parse({
    ...current,
    ...storyInputSchema.parse(input),
    revision: expectedRevision + 1,
    updatedAt: new Date().toISOString(),
  });
  await validateMediaReferences(saved, session);
  const result = await c.stories.replaceOne({ id, revision: expectedRevision }, saved, {
    session,
    ignoreUndefined: true,
  });
  if (!result.matchedCount) throw new Error("REVISION_CONFLICT");
  await c.revisions.insertOne(
    {
      storyId: id,
      revision: saved.revision,
      snapshot: saved,
      actorId: "system:revision",
      at: saved.updatedAt,
    },
    { session },
  );
  await c.audit.insertOne(
    {
      id: randomUUID(),
      storyId: id,
      actorId: "system:revision",
      action: "automated_revision",
      fromRevision: expectedRevision,
      toRevision: saved.revision,
      at: saved.updatedAt,
    },
    { session },
  );
  return saved;
}

export async function transitionStory(
  id: string,
  expectedRevision: number,
  to: EditorialStatus,
  actor: StaffActor,
  reason?: string,
  feedbackCategories?: RevisionCategory[],
): Promise<StoryRecord> {
  if (!actor.active) throw new Error("FORBIDDEN");
  const c = await collections();
  const session = await mongoose.startSession();
  let saved: StoryRecord | null = null;
  try {
    await session.withTransaction(async () => {
      const current = await c.stories.findOne({ id }, { session });
      if (!current) throw new Error("NOT_FOUND");
      if (current.revision !== expectedRevision) throw new Error("REVISION_CONFLICT");
      if (
        !canTransition(actor.role, current.status, to) ||
        to === "scheduled" ||
        to === "updated" ||
        (current.status === "updated" && to === "published") ||
        (["published", "updated"].includes(current.status) && to === "archived")
      )
        throw new Error("FORBIDDEN");
      if (to === "published" && !isApprovingOwner(current.approvedBy, actor))
        throw new Error("FORBIDDEN");
      if (to === "published" && current.slug.startsWith("tsd-dev-fixture-"))
        throw new Error("FIXTURE_PUBLICATION_FORBIDDEN");
      if (to === "published" && process.env.PUBLICATION_LIVE !== "true")
        throw new Error("PUBLICATION_NOT_LIVE");
      if (requiresQualityGate(to) && checkStoryQuality(current).some((issue) => issue.blocking))
        throw new Error("QUALITY_GATE");
      if (to === "published") await validateMediaReferences(current, session, true);
      if (["hold", "rejected", "archived", "researching"].includes(to) && !reason?.trim())
        throw new Error("REASON_REQUIRED");
      if (
        to === "published" &&
        current.status === "scheduled" &&
        current.scheduledAt &&
        Date.parse(current.scheduledAt) > Date.now()
      )
        throw new Error("EMBARGO_ACTIVE");
      const now = new Date().toISOString();
      const ownerDecision =
        actor.role === "super_admin" &&
        ["ready_for_review", "owner_review"].includes(current.status) &&
        ["editorial_review", "rejected"].includes(to);
      if (ownerDecision && !reason?.trim()) throw new Error("REASON_REQUIRED");
      saved = storyRecordSchema.parse({
        ...current,
        status: to,
        revision: current.revision + 1,
        updatedAt: now,
        ...(to === "approved" ? { approvedBy: actor.id, approvedAt: now } : {}),
        ...(to === "published" ? { publishedAt: current.publishedAt ?? now } : {}),
        ...(ownerDecision
          ? { approvedBy: undefined, approvedAt: undefined, scheduledAt: undefined }
          : {}),
      });
      const result = await c.stories.replaceOne({ id, revision: expectedRevision }, saved, {
        session,
      });
      if (!result.matchedCount) throw new Error("REVISION_CONFLICT");
      if (ownerDecision)
        await synchronizeOwnerDecision(
          saved,
          actor,
          reason,
          session,
          feedbackCategories?.length ? feedbackCategories : classifyRevisionFeedback(reason ?? ""),
        );
      await c.revisions.insertOne(
        { storyId: id, revision: saved.revision, snapshot: saved, actorId: actor.id, at: now },
        { session },
      );
      await c.audit.insertOne(
        {
          id: randomUUID(),
          actorId: actor.id,
          storyId: id,
          action: `status:${current.status}->${to}`,
          at: now,
          fromRevision: expectedRevision,
          toRevision: saved.revision,
          reason,
        },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
  if (!saved) throw new Error("TRANSITION_FAILED");
  return saved;
}

export async function scheduleStory(
  id: string,
  expectedRevision: number,
  scheduledAt: string,
  actor: StaffActor,
): Promise<StoryRecord> {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
  if (!Number.isFinite(Date.parse(scheduledAt)) || Date.parse(scheduledAt) <= Date.now())
    throw new Error("INVALID_SCHEDULE");
  const c = await collections();
  const session = await mongoose.startSession();
  let saved: StoryRecord | null = null;
  try {
    await session.withTransaction(async () => {
      const current = await c.stories.findOne({ id }, { session });
      if (!current) throw new Error("NOT_FOUND");
      if (current.revision !== expectedRevision) throw new Error("REVISION_CONFLICT");
      if (current.status !== "approved" || current.approvedBy !== actor.id)
        throw new Error("FORBIDDEN");
      if (checkStoryQuality(current).some((issue) => issue.blocking))
        throw new Error("QUALITY_GATE");
      await validateMediaReferences(current, session, true);
      const now = new Date().toISOString();
      saved = storyRecordSchema.parse({
        ...current,
        status: "scheduled",
        scheduledAt: new Date(scheduledAt).toISOString(),
        revision: current.revision + 1,
        updatedAt: now,
      });
      const result = await c.stories.replaceOne({ id, revision: expectedRevision }, saved, {
        session,
      });
      if (!result.matchedCount) throw new Error("REVISION_CONFLICT");
      await c.revisions.insertOne(
        { storyId: id, revision: saved.revision, snapshot: saved, actorId: actor.id, at: now },
        { session },
      );
      await c.audit.insertOne(
        {
          id: randomUUID(),
          actorId: actor.id,
          storyId: id,
          action: "scheduled",
          at: now,
          fromRevision: expectedRevision,
          toRevision: saved.revision,
          reason: scheduledAt,
        },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
  if (!saved) throw new Error("SCHEDULE_FAILED");
  return saved;
}

export async function correctStory(
  id: string,
  expectedRevision: number,
  input: StoryInput,
  note: string,
  actor: StaffActor,
): Promise<StoryRecord> {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
  if (note.trim().length < 10) throw new Error("REASON_REQUIRED");
  const c = await collections();
  const session = await mongoose.startSession();
  let saved: StoryRecord | null = null;
  try {
    await session.withTransaction(async () => {
      const current = await c.stories.findOne({ id }, { session });
      if (!current) throw new Error("NOT_FOUND");
      if (current.revision !== expectedRevision) throw new Error("REVISION_CONFLICT");
      if (current.status !== "published" && current.status !== "updated")
        throw new Error("STATUS_LOCKED");
      const parsed = storyInputSchema.parse(input);
      if (parsed.slug !== current.slug) throw new Error("SLUG_LOCKED");
      const now = new Date().toISOString();
      saved = storyRecordSchema.parse({
        ...current,
        ...parsed,
        status: "updated",
        revision: current.revision + 1,
        updatedAt: now,
        correction: { publishedAt: now, note: note.trim() },
      });
      if (checkStoryQuality(saved).some((issue) => issue.blocking)) throw new Error("QUALITY_GATE");
      await validateMediaReferences(saved, session, true);
      const result = await c.stories.replaceOne({ id, revision: expectedRevision }, saved, {
        session,
      });
      if (!result.matchedCount) throw new Error("REVISION_CONFLICT");
      await c.revisions.insertOne(
        { storyId: id, revision: saved.revision, snapshot: saved, actorId: actor.id, at: now },
        { session },
      );
      await c.audit.insertOne(
        {
          id: randomUUID(),
          actorId: actor.id,
          storyId: id,
          action: "correction_published",
          at: now,
          fromRevision: expectedRevision,
          toRevision: saved.revision,
          reason: note.trim(),
        },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
  if (!saved) throw new Error("CORRECTION_FAILED");
  await associateStoryMedia(saved);
  return saved;
}

export async function listPublicStories(
  input: { category?: string; limit?: number; query?: string } = {},
): Promise<StoryRecord[]> {
  if (process.env.PUBLICATION_LIVE !== "true") return [];
  const c = await collections();
  const now = new Date().toISOString();
  const filter: Record<string, unknown> = {
    status: { $in: ["published", "updated"] },
    publishedAt: { $lte: now },
  };
  if (input.category && input.category !== "latest") filter.category = input.category;
  if (input.query) filter.$text = { $search: input.query.slice(0, 100) };
  const records = await c.stories
    .find(filter)
    .sort({ publishedAt: -1 })
    .limit(Math.min(input.limit ?? 30, 1000))
    .toArray();
  return records.map((record) => storyRecordSchema.parse(record));
}

/** Published stories carrying a correction notice, newest correction first. */
export async function listCorrectedStories(limit = 100): Promise<StoryRecord[]> {
  if (process.env.PUBLICATION_LIVE !== "true") return [];
  const c = await collections();
  const records = await c.stories
    .find({
      status: { $in: ["published", "updated"] },
      publishedAt: { $lte: new Date().toISOString() },
      "correction.note": { $type: "string" },
    })
    .sort({ "correction.publishedAt": -1 })
    .limit(limit)
    .toArray();
  return records.map((record) => storyRecordSchema.parse(record));
}

export async function getPublicStory(slug: string): Promise<StoryRecord | null> {
  if (process.env.PUBLICATION_LIVE !== "true") return null;
  const c = await collections();
  const record = await c.stories.findOne({
    slug,
    status: { $in: ["published", "updated"] },
    publishedAt: { $lte: new Date().toISOString() },
  });
  return record ? storyRecordSchema.parse(record) : null;
}
