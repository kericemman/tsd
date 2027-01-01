import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import { fetchSource } from "../src/modules/collector/fetch";
import {
  addSource,
  dueSources,
  getSource,
  listCandidates,
  listFetches,
  setSourceStatus,
} from "../src/modules/collector/store";
import type { StaffActor } from "../src/modules/newsroom/policy";

loadEnvConfig(process.cwd());

async function main(): Promise<void> {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
  const databaseName = `tdag_a2_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const uri = new URL(process.env.MONGODB_URI);
  if (!["mongodb:", "mongodb+srv:"].includes(uri.protocol))
    throw new Error("MONGODB_URI must use a MongoDB protocol");
  uri.pathname = `/${databaseName}`;
  process.env.MONGODB_URI = uri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== databaseName)
    throw new Error("A2 probe database isolation failed");
  try {
    const actor: StaffActor = {
      id: randomUUID(),
      name: "A2 staging source approver",
      role: "editor",
      active: true,
    };
    const source = await addSource(
      {
        name: "GitHub Changelog — A2 feed proof",
        url: "https://github.blog/changelog/feed/",
        homepage: "https://github.blog/changelog/",
        type: "rss",
        region: "Global",
        topics: ["developers", "products"],
        authority: "primary",
        intervalMinutes: 120,
        accessNotes: "Official feed; isolated staging verification only.",
      },
      actor,
    );
    await setSourceStatus(source.id, "active", actor);
    assert.ok((await dueSources()).some((item) => item.id === source.id));
    const first = await fetchSource(source.id);
    assert.ok(first.found > 0 && first.inserted > 0);
    const candidates = (await listCandidates("new", 100)).filter(
      (item) => item.sourceId === source.id,
    );
    assert.ok(candidates.length > 0);
    assert.equal(candidates[0].sourceAuthority, "primary");
    assert.equal(candidates[0].verificationState, "unverified");
    const replay = await fetchSource(source.id);
    assert.equal(replay.inserted, 0);
    await db.collection("sources").updateOne(
      { id: source.id },
      {
        $set: { url: "https://invalid.invalid/a2-feed" },
        $unset: { etag: "", lastModified: "" },
      },
    );
    await assert.rejects(fetchSource(source.id));
    assert.equal((await getSource(source.id))?.failureCount, 1);
    await db.collection("sources").updateOne({ id: source.id }, { $set: { url: source.url } });
    await fetchSource(source.id);
    assert.equal((await getSource(source.id))?.failureCount, 0);
    await setSourceStatus(source.id, "paused", actor);
    assert.ok(!(await dueSources()).some((item) => item.id === source.id));
    await assert.rejects(fetchSource(source.id), /SOURCE_NOT_ACTIVE/);
    assert.equal(await db.collection("articles").countDocuments({}), 0);
    const fetches = await listFetches(source.id);
    process.stdout.write(
      JSON.stringify({
        result: "A2 direct collector proof passed; Redis worker proof pending",
        found: first.found,
        inserted: first.inserted,
        replayInserted: replay.inserted,
        candidate: {
          title: candidates[0].title,
          url: candidates[0].canonicalUrl,
          authority: candidates[0].sourceAuthority,
        },
        fetchStatuses: fetches.map((item) => item.status),
        finalSourceStatus: (await getSource(source.id))?.status,
      }) + "\n",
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
    `A2 direct collector proof failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
