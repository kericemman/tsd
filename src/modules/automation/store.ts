import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import type { StaffActor } from "@/modules/newsroom/policy";
import {
  automationSettingsRecordSchema,
  automationSettingsSchema,
  automationSettingsUpdateSchema,
  defaultAutomationSettings,
  type AutomationSettingsAudit,
  type AutomationSettingsRecord,
} from "./settings";

async function database() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  return db;
}

let indexes: Promise<void> | undefined;
async function ensureIndexes() {
  if (!indexes)
    indexes = (async () => {
      const db = await database();
      await Promise.all([
        db
          .collection<AutomationSettingsRecord>("newsroomAutomationSettings")
          .createIndex({ id: 1 }, { unique: true }),
        db.collection<AutomationSettingsAudit>("newsroomAutomationAudit").createIndex({
          at: -1,
        }),
        db
          .collection<AutomationSettingsAudit>("newsroomAutomationAudit")
          .createIndex({ id: 1 }, { unique: true }),
      ]);
    })().catch((error: unknown) => {
      indexes = undefined;
      throw error;
    });
  return indexes;
}

export async function getAutomationSettings(): Promise<AutomationSettingsRecord> {
  await ensureIndexes();
  const db = await database();
  const now = new Date().toISOString();
  await db.collection<AutomationSettingsRecord>("newsroomAutomationSettings").updateOne(
    { id: "global" },
    {
      $setOnInsert: {
        id: "global",
        ...defaultAutomationSettings,
        version: 1,
        updatedAt: now,
        updatedBy: "system:defaults",
      },
    },
    { upsert: true },
  );
  const record = await db
    .collection<AutomationSettingsRecord>("newsroomAutomationSettings")
    .findOne({ id: "global" });
  if (!record) throw new Error("AUTOMATION_SETTINGS_UNAVAILABLE");
  return automationSettingsRecordSchema.parse(record);
}

export async function ensureAutomationNotPaused(): Promise<void> {
  const settings = await getAutomationSettings();
  if (settings.globalPaused) throw new Error("AUTOMATION_PAUSED");
}

export async function updateAutomationSettings(
  raw: unknown,
  actor: StaffActor,
): Promise<AutomationSettingsRecord> {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
  const input = automationSettingsUpdateSchema.parse(raw);
  if (
    input.values.automaticEvidencePreparationEnabled ||
    (input.values.paidAiExecutionEnabled && input.values.dailyAiBudgetCents < 1) ||
    !input.values.manualReviewRequired ||
    !input.values.exceptionEscalationRequired
  )
    throw new Error("AUTOMATION_POLICY_NOT_ALLOWED");
  await ensureIndexes();
  const db = await database();
  const current = await getAutomationSettings();
  if (current.version !== input.expectedVersion) throw new Error("VERSION_CONFLICT");
  const nextValues = automationSettingsSchema.parse(input.values);
  const keys = Object.keys(defaultAutomationSettings) as (keyof typeof defaultAutomationSettings)[];
  const changedFields = keys.filter(
    (key) => JSON.stringify(current[key]) !== JSON.stringify(nextValues[key]),
  );
  if (!changedFields.length) return current;
  const now = new Date().toISOString();
  const next = automationSettingsRecordSchema.parse({
    id: "global",
    ...nextValues,
    version: current.version + 1,
    updatedAt: now,
    updatedBy: actor.id,
  });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const update = await db
        .collection<AutomationSettingsRecord>("newsroomAutomationSettings")
        .replaceOne({ id: "global", version: input.expectedVersion }, next, { session });
      if (!update.modifiedCount) throw new Error("VERSION_CONFLICT");
      await db.collection<AutomationSettingsAudit>("newsroomAutomationAudit").insertOne(
        {
          id: randomUUID(),
          actorId: actor.id,
          at: now,
          reason: input.reason,
          previous: Object.fromEntries(keys.map((key) => [key, current[key]])) as typeof nextValues,
          next: nextValues,
          changedFields,
          version: next.version,
        },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
  return next;
}

export async function listAutomationChanges(limit = 20): Promise<AutomationSettingsAudit[]> {
  const db = await database();
  return db
    .collection<AutomationSettingsAudit>("newsroomAutomationAudit")
    .find({})
    .sort({ at: -1 })
    .limit(Math.max(1, Math.min(limit, 50)))
    .toArray();
}
