export function automationWindow(now: Date, hours: number, maxRuns = 24) {
  if (!Number.isInteger(hours) || hours < 1 || hours > 24) throw new Error("INVALID_SCHEDULE");
  // Nairobi is UTC+3 throughout the year.
  const offset = 3 * 60 * 60_000;
  const dayMs = 24 * 60 * 60_000;
  const local = now.getTime() + offset;
  const dayStart = Math.floor(local / dayMs) * dayMs;
  const slot = Math.floor((local - dayStart) / (hours * 60 * 60_000));
  return {
    slot,
    key: `${new Date(dayStart).toISOString().slice(0, 10)}-${hours}-${slot}`,
    nextAt: new Date(
      (slot + 1 >= maxRuns
        ? dayStart + dayMs
        : Math.min(dayStart + dayMs, dayStart + (slot + 1) * hours * 3600000)) - offset,
    ).toISOString(),
  };
}
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";

export async function claimAutomationWindow(key: string): Promise<boolean> {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const result = await db
    .collection("automationScheduleClaims")
    .updateOne(
      { _id: key as unknown as import("mongodb").ObjectId },
      { $setOnInsert: { claimedAt: new Date().toISOString() } },
      { upsert: true },
    );
  return result.upsertedCount === 1;
}

export async function releaseAutomationWindow(key: string): Promise<void> {
  await connectMongoDB();
  await mongoose.connection.db
    ?.collection("automationScheduleClaims")
    .deleteOne({ _id: key as unknown as import("mongodb").ObjectId });
}
