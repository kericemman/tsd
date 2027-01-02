import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import type { CandidateRecord } from "@/modules/collector/store";
import type { StaffActor } from "@/modules/newsroom/policy";
import {
  dailyRunDue,
  dailySettingsSchema,
  defaultDailySettings,
  maxRunAttempts,
  nairobiClock,
  staleRunMs,
  type DailyItem,
  type DailyRun,
  type DailySettings,
} from "./contracts";

export type DailySettingsRecord = DailySettings & {
  id: "daily";
  updatedAt?: string;
  updatedBy?: string;
};

async function collections() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  return {
    settings: db.collection<DailySettingsRecord>("dailySettings"),
    runs: db.collection<DailyRun>("dailyRuns"),
    budgets: db.collection<{ day: string; reservedCents: number }>("dailyAiBudgets"),
    candidates: db.collection<CandidateRecord>("storyCandidates"),
    sources: db.collection<{ status: string; type: string }>("sources"),
    staff: db.collection<{ id: string; email: string; role: string; active: boolean }>(
      "staffUsers",
    ),
    audit: db.collection("dailySettingsAudit"),
  };
}

let indexes: Promise<void> | undefined;
function ensureIndexes(): Promise<void> {
  indexes ??= (async () => {
    const c = await collections();
    await Promise.all([
      c.settings.createIndex({ id: 1 }, { unique: true }),
      c.runs.createIndex({ day: 1 }, { unique: true }),
      c.budgets.createIndex({ day: 1 }, { unique: true }),
    ]);
  })().catch((error: unknown) => {
    indexes = undefined;
    throw error;
  });
  return indexes;
}

export async function getDailySettings(): Promise<DailySettingsRecord> {
  const record = await (await collections()).settings.findOne({ id: "daily" });
  const values = dailySettingsSchema.safeParse({ ...defaultDailySettings, ...record });
  return {
    id: "daily",
    ...(values.success ? values.data : defaultDailySettings),
    updatedAt: record?.updatedAt,
    updatedBy: record?.updatedBy,
  };
}

function requireOwner(actor: StaffActor) {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
}

export async function saveDailySettings(raw: unknown, actor: StaffActor) {
  requireOwner(actor);
  const values = dailySettingsSchema.parse(raw);
  if (values.enabled && !values.dailyBudgetCents) throw new Error("DAILY_BUDGET_REQUIRED");
  await ensureIndexes();
  const c = await collections();
  const updatedAt = new Date().toISOString();
  const previous = await getDailySettings();
  await c.settings.updateOne(
    { id: "daily" },
    { $set: { id: "daily", ...values, updatedAt, updatedBy: actor.id } },
    { upsert: true },
  );
  await c.audit.insertOne({
    id: randomUUID(),
    actorId: actor.id,
    at: updatedAt,
    previous: dailySettingsSchema.parse(previous),
    next: values,
  });
  return getDailySettings();
}

/** Stops paid work at once when the owner switches the daily flow off. */
export async function assertDailyEnabled(): Promise<void> {
  if (!(await getDailySettings()).enabled) throw new Error("DAILY_SWITCHED_OFF");
}

export async function reserveDailyBudget(cents: number): Promise<void> {
  await ensureIndexes();
  const { dailyBudgetCents } = await getDailySettings();
  const { budgets } = await collections();
  const { day } = nairobiClock(new Date());
  await budgets
    .updateOne({ day }, { $setOnInsert: { day, reservedCents: 0 } }, { upsert: true })
    .catch((error: unknown) => {
      if (!(error instanceof Error && "code" in error && error.code === 11000)) throw error;
    });
  const result = await budgets.updateOne(
    { day, reservedCents: { $lte: dailyBudgetCents - cents } },
    { $inc: { reservedCents: cents } },
  );
  if (!result.matchedCount) throw new Error("DAILY_BUDGET_USED");
}

/** Corrects what was set aside to the real cost, up or down, so the total stays true. */
export async function addDailySpend(cents: number): Promise<void> {
  const { budgets } = await collections();
  await budgets.updateOne(
    { day: nairobiClock(new Date()).day },
    { $inc: { reservedCents: cents } },
  );
}

export async function dailySpend(): Promise<number> {
  const { budgets } = await collections();
  return (await budgets.findOne({ day: nairobiClock(new Date()).day }))?.reservedCents ?? 0;
}

export async function listDailyRuns(limit = 7): Promise<DailyRun[]> {
  return (await collections()).runs
    .find({}, { projection: { _id: 0 } })
    .sort({ day: -1 })
    .limit(limit)
    .toArray() as Promise<DailyRun[]>;
}

export async function getDailyRun(id: string): Promise<DailyRun | null> {
  return (await collections()).runs.findOne({ id });
}

/** Takes today's run for this worker, or returns null when there is nothing to do. */
export async function claimDailyRun(now = new Date()): Promise<DailyRun | null> {
  const settings = await getDailySettings();
  if (!settings.enabled) return null;
  await ensureIndexes();
  const { runs } = await collections();
  const { day } = nairobiClock(now);
  const current = await runs.findOne({ day });
  if (!dailyRunDue(settings, current, now)) return null;
  const at = now.toISOString();
  if (!current) {
    const run: DailyRun = {
      id: randomUUID(),
      day,
      status: "running",
      attempts: 1,
      createdAt: at,
      updatedAt: at,
      items: [],
    };
    try {
      await runs.insertOne(run);
      return run;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === 11000) return null;
      throw error;
    }
  }
  if (current.status === "running" && current.attempts >= maxRunAttempts) {
    await finishDailyRun(current.id, { status: "failed", error: "WORKER_STOPPED" });
    return null;
  }
  return runs.findOneAndUpdate(
    { id: current.id, status: current.status, updatedAt: current.updatedAt },
    {
      $set: { status: "running", updatedAt: at },
      $inc: { attempts: 1 },
      $unset: { error: "", nextAttemptAt: "" },
    },
    { returnDocument: "after" },
  );
}

/** Owner's "Prepare today's stories now" button. The worker picks the request up. */
export async function requestDailyRun(actor: StaffActor, now = new Date()): Promise<void> {
  requireOwner(actor);
  await assertDailyEnabled();
  await ensureIndexes();
  const { runs } = await collections();
  const { day } = nairobiClock(now);
  const at = now.toISOString();
  const current = await runs.findOne({ day });
  if (!current) {
    await runs.insertOne({
      id: randomUUID(),
      day,
      status: "requested",
      attempts: 0,
      createdAt: at,
      updatedAt: at,
      items: [],
    });
    return;
  }
  const stale = now.getTime() - Date.parse(current.updatedAt) > staleRunMs;
  if (current.status === "requested" || (current.status === "running" && !stale))
    throw new Error("DAILY_ALREADY_RUNNING");
  if (current.items.some((item) => ["ready", "published"].includes(item.status)))
    throw new Error("DAILY_ALREADY_READY");
  await runs.updateOne(
    { id: current.id, updatedAt: current.updatedAt },
    {
      $set: {
        status: "requested",
        updatedAt: at,
        attempts: 0,
        // Failed stories get another try. Held stories stay held.
        items: current.items.map((item) =>
          item.status === "failed" ? { ...item, status: "waiting" as const } : item,
        ),
      },
      $unset: { error: "", nextAttemptAt: "" },
    },
  );
}

export async function setDailyItems(runId: string, items: DailyItem[]): Promise<void> {
  const { runs } = await collections();
  await runs.updateOne({ id: runId }, { $set: { items, updatedAt: new Date().toISOString() } });
}

/** Removes only the unused stories, so an approval made at the same moment is kept. */
export async function dropWaitingItems(runId: string): Promise<void> {
  const { runs } = await collections();
  await runs.updateOne(
    { id: runId },
    { $pull: { items: { status: "waiting" } }, $set: { updatedAt: new Date().toISOString() } },
  );
}

/** Adds stories to today's page without touching the ones already there. */
export async function addDailyItems(now: Date, items: DailyItem[]): Promise<DailyRun> {
  await ensureIndexes();
  const { runs } = await collections();
  const at = now.toISOString();
  const { day } = nairobiClock(now);
  // A new try replaces the unsuccessful one, so the page does not list the same story twice.
  for (const { title } of items)
    for (const status of ["failed", "held"] as const)
      await runs.updateOne({ day }, { $pull: { items: { status, title } } });
  const run = await runs.findOneAndUpdate(
    { day },
    {
      $push: { items: { $each: items } },
      $set: { updatedAt: at },
      $setOnInsert: { id: randomUUID(), day, status: "ready", attempts: 1, createdAt: at },
    },
    { upsert: true, returnDocument: "after" },
  );
  if (!run) throw new Error("DAILY_RUN_UNAVAILABLE");
  return run;
}

export async function updateDailyItem(
  runId: string,
  itemId: string,
  values: Partial<DailyItem>,
): Promise<void> {
  const { runs } = await collections();
  const set = Object.fromEntries(
    Object.entries(values)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [`items.$.${key}`, value]),
  );
  await runs.updateOne(
    { id: runId, "items.id": itemId },
    { $set: { ...set, updatedAt: new Date().toISOString() } },
  );
}

export async function setDailyApproval(
  runId: string,
  itemId: string,
  approval: DailyItem["approval"],
): Promise<void> {
  const { runs } = await collections();
  const changed = await runs.updateOne(
    { id: runId, items: { $elemMatch: { id: itemId, status: "ready" } } },
    approval ? { $set: { "items.$.approval": approval } } : { $unset: { "items.$.approval": "" } },
  );
  if (!changed.matchedCount) throw new Error("NOT_FOUND");
}

export async function finishDailyRun(
  runId: string,
  values: Pick<DailyRun, "status"> & Partial<Pick<DailyRun, "error" | "nextAttemptAt" | "readyAt">>,
): Promise<void> {
  const { runs } = await collections();
  await runs.updateOne(
    { id: runId },
    { $set: { ...values, updatedAt: new Date().toISOString() } },
    { ignoreUndefined: true },
  );
}

/** Marks the owner's notification as sent before sending, so it can never repeat. */
export async function claimOwnerNotice(runId: string): Promise<string | null> {
  const c = await collections();
  const claimed = await c.runs.updateOne(
    { id: runId, notifiedAt: { $exists: false } },
    { $set: { notifiedAt: new Date().toISOString() } },
  );
  if (!claimed.modifiedCount) return null;
  return (await c.staff.findOne({ role: "super_admin", active: true }))?.email ?? null;
}

export async function recentCandidates(now: Date, hours = 48): Promise<CandidateRecord[]> {
  const { candidates } = await collections();
  const since = new Date(now.getTime() - hours * 60 * 60_000).toISOString();
  return candidates
    .find({
      detectedAt: { $gte: since },
      status: { $nin: ["rejected", "ignored", "merged"] },
    })
    .sort({ detectedAt: -1 })
    .limit(1500)
    .toArray();
}

/** Headlines already handled in the last week, so a story is not written twice. */
export async function recentlyCovered(
  now: Date,
  /** The everyday run leaves held stories alone. A request for a section may try them again. */
  retryHeld = false,
): Promise<string[]> {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const since = new Date(now.getTime() - 7 * 24 * 60 * 60_000).toISOString();
  const [runs, stories] = await Promise.all([
    (await collections()).runs.find({ createdAt: { $gte: since } }).toArray(),
    db
      .collection<{ headline: string }>("articles")
      .find({ publishedAt: { $gte: since } }, { projection: { headline: 1 } })
      .toArray(),
  ]);
  return [
    // A story that failed was never written, so it may be tried again.
    ...runs.flatMap((run) =>
      run.items
        .filter((item) => item.status !== "failed" && !(retryHeld && item.status === "held"))
        .map((item) => item.title),
    ),
    ...stories.map((story) => story.headline),
  ];
}

export async function activeFeedCount(): Promise<number> {
  return (await collections()).sources.countDocuments({
    status: "active",
    type: { $in: ["rss", "atom"] },
  });
}

/** Queues the daily email once. Later calls for the same run change nothing. */
export async function queueDailyEmail(runId: string, actor: StaffActor): Promise<boolean> {
  requireOwner(actor);
  const { runs } = await collections();
  const result = await runs.updateOne(
    { id: runId, email: { $exists: false }, "items.status": "published" },
    {
      $set: {
        email: {
          status: "queued",
          queuedAt: new Date().toISOString(),
          queuedBy: actor.id,
          sent: 0,
          failed: 0,
          rounds: 0,
        },
      },
    },
  );
  return result.modifiedCount === 1;
}

export async function claimDailyEmail(now = new Date()): Promise<DailyRun | null> {
  const { runs } = await collections();
  const at = now.toISOString();
  return runs.findOneAndUpdate(
    {
      "email.status": { $in: ["queued", "sending"] },
      $or: [{ "email.nextAttemptAt": { $exists: false } }, { "email.nextAttemptAt": { $lte: at } }],
    },
    {
      // Holds the email for this worker. Each recipient also has its own delivery record.
      $set: {
        "email.status": "sending",
        "email.nextAttemptAt": new Date(now.getTime() + staleRunMs).toISOString(),
      },
      $inc: { "email.rounds": 1 },
    },
    { returnDocument: "after" },
  );
}

export async function updateDailyEmail(
  runId: string,
  values: Partial<NonNullable<DailyRun["email"]>>,
): Promise<void> {
  const { runs } = await collections();
  await runs.updateOne(
    { id: runId },
    { $set: Object.fromEntries(Object.entries(values).map(([k, v]) => [`email.${k}`, v])) },
    { ignoreUndefined: true },
  );
}
