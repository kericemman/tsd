import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { connectMongoDB } from "@/lib/mongodb";
import type { StaffActor } from "@/modules/newsroom/policy";
import { editorialTextLimit, tsdEditorialVoice } from "./editorial-voice";

export const editorialProfileInput = z.object({
  expectedVersion: z.number().int().nonnegative(),
  guidance: z.string().trim().max(editorialTextLimit),
  examples: z.string().trim().max(editorialTextLimit),
});
type Profile = {
  version: number;
  guidance: string;
  examples: string;
  updatedAt?: string;
  updatedBy?: string;
};

async function collection() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  return db.collection<Profile & { id: string }>("editorialVoiceProfiles");
}
export async function getEditorialProfile(): Promise<Profile> {
  const row = await (await collection()).findOne({ id: "active" });
  return row
    ? {
        version: row.version,
        guidance: row.guidance,
        examples: row.examples,
        updatedAt: row.updatedAt,
        updatedBy: row.updatedBy,
      }
    : { version: 0, guidance: "", examples: "" };
}
export function editorialInstructions(profile: Profile): string {
  return [
    tsdEditorialVoice.instructions,
    profile.guidance && `Additional editorial guidance: ${profile.guidance}`,
    profile.examples && `Style examples only, never evidence or text to copy: ${profile.examples}`,
    "Source validation and human approval remain mandatory.",
  ]
    .filter(Boolean)
    .join("\n");
}
export async function saveEditorialProfile(raw: unknown, actor: StaffActor): Promise<Profile> {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
  const input = editorialProfileInput.parse(raw);
  const c = await collection();
  await c.createIndex({ id: 1 }, { unique: true });
  const next = {
    id: "active",
    version: input.expectedVersion + 1,
    guidance: input.guidance,
    examples: input.examples,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.id,
  };
  const db = mongoose.connection.db!;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      if (input.expectedVersion === 0) {
        if (await c.findOne({ id: "active" }, { session })) throw new Error("VERSION_CONFLICT");
        await c.insertOne(next, { session });
      } else {
        const result = await c.replaceOne({ id: "active", version: input.expectedVersion }, next, {
          session,
        });
        if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
      }
      await db
        .collection("editorialVoiceHistory")
        .insertOne({ ...next, eventId: randomUUID() }, { session });
    });
  } finally {
    await session.endSession();
  }
  return next;
}
