import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import { readConfig } from "@/lib/config";

export type TrialStage = "productionResearch" | "productionDraft" | "productionVisual";

// Standard GPT-6 Luna pricing is $0.10/M input and $0.50/M output.
// Bound text requests by UTF-8 bytes (a conservative token upper bound).
export function validateTrialTextBound(request: unknown, maxOutputTokens: number): void {
  if (
    Buffer.byteLength(JSON.stringify(request), "utf8") > 100_000 ||
    !Number.isSafeInteger(maxOutputTokens) ||
    maxOutputTokens > 4000
  )
    throw new Error("TRIAL_REQUEST_BOUND_EXCEEDED");
}

/** A trial must be explicitly scoped to one production. Unknown prices fail closed. */
export async function reserveTrialRequest(subjectId: string, stage: TrialStage): Promise<boolean> {
  const id = process.env.TSD_TRIAL_PRODUCTION_ID;
  if (!id) return false;
  if (subjectId !== id) throw new Error("TRIAL_SUBJECT_MISMATCH");
  const config = readConfig();
  const model = stage === "productionVisual" ? config.AI_IMAGE_MODEL_QUALITY : config.AI_MODEL_FAST;
  if (stage === "productionVisual" || model !== "gpt-6-luna")
    throw new Error("TRIAL_UNPRICED_MODEL");
  const configured = process.env.TSD_TRIAL_COST_CEILINGS;
  let ceilings: Record<string, { model: string; cents: number }>;
  try {
    ceilings = JSON.parse(configured ?? "{}");
  } catch {
    throw new Error("TRIAL_COST_CONFIGURATION_REQUIRED");
  }
  const ceiling = ceilings[stage];
  if (
    !ceiling ||
    ceiling.model !== model ||
    !Number.isSafeInteger(ceiling.cents) ||
    ceiling.cents < 2 ||
    ceiling.cents > 100
  )
    throw new Error("TRIAL_COST_CONFIGURATION_REQUIRED");
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const ledger = db.collection<{
    id: string;
    subjectId: string;
    limitCents: number;
    reservedCents: number;
    stages: string[];
  }>("aiTrialBudgets");
  const trialId = process.env.TSD_TRIAL_ID;
  if (!trialId) throw new Error("TRIAL_ID_REQUIRED");
  const attempt = process.env.TSD_TRIAL_ATTEMPT ?? "1";
  if (!["1", "2", "3"].includes(attempt)) throw new Error("TRIAL_ATTEMPT_LIMIT");
  const stageKey = attempt === "1" ? stage : `${stage}:${attempt}`;
  await ledger.createIndex({ id: 1 }, { unique: true });
  try {
    await ledger.updateOne(
      { id: trialId },
      {
        $setOnInsert: {
          id: trialId,
          subjectId,
          limitCents: 100,
          reservedCents: 0,
          stages: [],
        },
      },
      { upsert: true },
    );
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === 11000)) throw error;
  }
  const result = await ledger.updateOne(
    {
      id: trialId,
      subjectId,
      limitCents: 100,
      reservedCents: { $lte: 100 - ceiling.cents },
      stages: { $ne: stageKey },
    },
    { $inc: { reservedCents: ceiling.cents }, $addToSet: { stages: stageKey } },
  );
  if (!result.matchedCount) throw new Error("TRIAL_BUDGET_OR_STAGE_EXCEEDED");
  return true;
}
