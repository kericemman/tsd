import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";

loadEnvConfig(process.cwd());

async function main() {
  const name = "tsd_budget_" + randomUUID().replaceAll("-", "").slice(0, 16);
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI_REQUIRED");
  const uri = new URL(process.env.MONGODB_URI);
  uri.pathname = "/" + name;
  process.env.MONGODB_URI = uri.toString();
  process.env.AI_DAILY_BUDGET_USD_CENTS = "300";
  process.env.AI_MAX_REQUEST_COST_USD_CENTS = "100";
  const { connectMongoDB } = await import("../src/lib/mongodb");
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== name) throw new Error("ISOLATION_FAILED");
  try {
    const { reserveMonetaryBudget, aiBudgetDayKey } = await import("../src/modules/ai/gateway");
    assert.equal(aiBudgetDayKey(new Date("2026-01-01T21:00:00Z")), "2026-01-02");
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () => reserveMonetaryBudget()),
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
    for (const result of results)
      if (result.status === "rejected")
        assert.match(String(result.reason), /AI_MONETARY_BUDGET_EXCEEDED/);
    const ledger = await db.collection("aiMonetaryBudgets").findOne({});
    assert.equal(ledger?.reservedCents, 300);
    process.env.AI_DAILY_BUDGET_USD_CENTS = "0";
    await assert.rejects(reserveMonetaryBudget(), /AI_MONETARY_BUDGET_REQUIRED/);
    console.log("Budget concurrency, persisted ceiling, Nairobi date and zero budget passed.");
  } finally {
    if (db.databaseName === name) await db.dropDatabase();
    await mongoose.disconnect();
  }
}
main().catch((error: unknown) => {
  console.error(
    "Isolated budget verification failed.",
    error instanceof Error ? error.name : "unknown",
    error && typeof error === "object" && "code" in error ? error.code : "",
  );
  process.exitCode = 1;
});
