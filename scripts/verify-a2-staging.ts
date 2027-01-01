import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createConnection } from "node:net";
import { loadEnvConfig } from "@next/env";
import { Queue, QueueEvents, Worker } from "bullmq";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import { getRedis } from "../src/lib/redis";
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

async function assertRedisReachable(value: string): Promise<void> {
  const url = new URL(value);
  const port = Number(url.port || 6379);
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection({ host: url.hostname, port });
    socket.setTimeout(2000);
    socket.once("connect", () => {
      socket.destroy();
      resolve();
    });
    socket.once("error", () => reject(new Error("REDIS_UNAVAILABLE")));
    socket.once("timeout", () => {
      socket.destroy();
      reject(new Error("REDIS_UNAVAILABLE"));
    });
  });
}

async function main(): Promise<void> {
  const configuredUri = process.env.MONGODB_URI;
  if (!configuredUri || !process.env.REDIS_URL)
    throw new Error("MONGODB_URI and REDIS_URL are required");
  await assertRedisReachable(process.env.REDIS_URL);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  const databaseName = `tdag_a2_${suffix}`;
  const probeUri = new URL(configuredUri);
  if (!["mongodb:", "mongodb+srv:"].includes(probeUri.protocol))
    throw new Error("MONGODB_URI must use a MongoDB protocol");
  probeUri.pathname = `/${databaseName}`;
  process.env.MONGODB_URI = probeUri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== databaseName)
    throw new Error("A2 probe database isolation failed");

  const redis = getRedis();
  const queueName = `a2-source-fetch-${suffix}`;
  const eventsRedis = redis.duplicate();
  const workerRedis = redis.duplicate();
  const queue = new Queue(queueName, { connection: redis });
  const events = new QueueEvents(queueName, { connection: eventsRedis });
  const worker = new Worker(queueName, async (job) => fetchSource(String(job.data.sourceId)), {
    connection: workerRedis,
    concurrency: 1,
  });
  let report: string | undefined;
  try {
    await events.waitUntilReady();
    await worker.waitUntilReady();
    const actor: StaffActor = {
      id: randomUUID(),
      name: "A2 staging source approver",
      role: "editor",
      active: true,
    };
    const source = await addSource(
      {
        name: "GitHub Changelog — A2 proof",
        url: "https://github.blog/changelog/feed/",
        homepage: "https://github.blog/changelog/",
        type: "rss",
        region: "Global",
        topics: ["developers", "products"],
        authority: "primary",
        intervalMinutes: 120,
        accessNotes: "Official GitHub feed; isolated staging verification only.",
      },
      actor,
    );
    await setSourceStatus(source.id, "active", actor);
    assert.ok((await dueSources()).some((item) => item.id === source.id));

    const firstJob = await queue.add("fetch-source", { sourceId: source.id });
    const first = (await firstJob.waitUntilFinished(events, 60_000)) as {
      found: number;
      inserted: number;
    };
    assert.ok(first.found > 0 && first.inserted > 0, "Real feed should create candidates");
    const candidates = (await listCandidates("new", 100)).filter(
      (item) => item.sourceId === source.id,
    );
    assert.ok(candidates.length > 0, "Candidate provenance should be stored");
    assert.equal(candidates[0].sourceName, source.name);
    assert.equal(candidates[0].sourceAuthority, "primary");
    assert.ok(candidates[0].canonicalUrl.startsWith("https://"));
    assert.equal(candidates[0].verificationState, "unverified");

    const replayJob = await queue.add("fetch-source", { sourceId: source.id });
    const replay = (await replayJob.waitUntilFinished(events, 60_000)) as {
      found: number;
      inserted: number;
    };
    assert.equal(replay.inserted, 0, "Duplicate replay should insert no candidates");

    await db.collection("sources").updateOne(
      { id: source.id },
      {
        $set: { url: "https://invalid.invalid/a2-feed" },
        $unset: { etag: "", lastModified: "" },
      },
    );
    const failureJob = await queue.add("fetch-source", { sourceId: source.id });
    await assert.rejects(failureJob.waitUntilFinished(events, 60_000));
    assert.equal(await failureJob.getState(), "failed");
    assert.equal((await getSource(source.id))?.failureCount, 1);
    await db.collection("sources").updateOne({ id: source.id }, { $set: { url: source.url } });
    await failureJob.retry();
    await failureJob.waitUntilFinished(events, 60_000);
    assert.equal((await getSource(source.id))?.failureCount, 0);

    await setSourceStatus(source.id, "paused", actor);
    assert.ok(!(await dueSources()).some((item) => item.id === source.id));
    const pausedJob = await queue.add("fetch-source", { sourceId: source.id });
    await assert.rejects(pausedJob.waitUntilFinished(events, 60_000), /SOURCE_NOT_ACTIVE/);
    const fetches = await listFetches(source.id);
    assert.ok(fetches.some((item) => item.status === "success" && item.inserted > 0));
    assert.ok(fetches.some((item) => item.status === "failure"));
    assert.equal(await db.collection("articles").countDocuments({}), 0);
    report = JSON.stringify({
      result: "A2 staging probe passed",
      source: source.name,
      fetched: first.found,
      inserted: first.inserted,
      replayInserted: replay.inserted,
      candidate: {
        title: candidates[0].title,
        url: candidates[0].canonicalUrl,
        authority: candidates[0].sourceAuthority,
      },
      fetchStatuses: fetches.map((item) => item.status),
      finalSourceStatus: (await getSource(source.id))?.status,
    });
  } finally {
    try {
      await worker.close();
      await events.close();
      await queue.obliterate({ force: true });
      await queue.close();
      if (db.databaseName !== databaseName) throw new Error("Refusing to clean another database");
      await db.dropDatabase();
    } finally {
      workerRedis.disconnect();
      eventsRedis.disconnect();
      await redis.quit();
      await mongoose.disconnect();
    }
  }
  if (report) process.stdout.write(report + "\n");
}

main().catch((error: unknown) => {
  process.stderr.write(
    `A2 staging probe failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
