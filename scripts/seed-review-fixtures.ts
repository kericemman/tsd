import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import { newDraft } from "../src/modules/newsroom/story";
import {
  advanceProductionJob,
  newProductionJob,
  reopenForRevision,
  stageInputHash,
} from "../src/modules/production/workflow";

loadEnvConfig(process.cwd());
const cleanup = process.argv.includes("--cleanup");
const fixtures = ["completed", "revising", "revised", "media", "rejected"] as const;

async function main() {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.PUBLICATION_LIVE === "true" ||
    !process.env.TSD_FIXTURE_DATABASE ||
    !/^tsd_dev(?:_[a-z0-9_]+)?$/.test(process.env.TSD_FIXTURE_DATABASE)
  )
    throw new Error(
      "Set TSD_FIXTURE_DATABASE to the exact development database name; publication must be disabled.",
    );
  // This command always targets the explicitly named, isolated development DB.
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI_REQUIRED");
  const uri = new URL(process.env.MONGODB_URI);
  uri.pathname = "/" + process.env.TSD_FIXTURE_DATABASE;
  process.env.MONGODB_URI = uri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== process.env.TSD_FIXTURE_DATABASE)
    throw new Error("DEVELOPMENT_DATABASE_MISMATCH");
  const markers = fixtures.map((name) => "tsd-dev-fixture-" + name);
  const stories = db.collection("articles"),
    jobs = db.collection("storyProductionJobs");
  if (cleanup) {
    const records = await stories
      .find({ slug: { $in: markers }, fixtureMarker: "tsd-review-v1" })
      .toArray();
    const ids = records.map((record) => record.id);
    await jobs.deleteMany({ "storyBinding.storyId": { $in: ids }, fixtureMarker: "tsd-review-v1" });
    await stories.deleteMany({ id: { $in: ids }, fixtureMarker: "tsd-review-v1" });
    console.log("Removed labelled review fixtures:", ids.length);
    return;
  }
  for (const name of fixtures) {
    const slug = "tsd-dev-fixture-" + name;
    const existing = await stories.findOne({ slug });
    if (existing) {
      if (existing.fixtureMarker !== "tsd-review-v1") throw new Error("FIXTURE_COLLISION");
      console.log(name, "/newsroom/story/" + existing.id + "/review");
      continue;
    }
    const now = new Date().toISOString();
    const story = {
      ...newDraft({
        slug,
        headline: "Development fixture · " + name,
        standfirst: "Synthetic editorial review demonstration. Never publish.",
        authorName: "Tech Stories Daily Team",
        category: "kenya",
        type: "news",
        document: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Synthetic demonstration text for interface review." },
              ],
            },
          ],
        },
        sources: [],
        citations: [],
        claims: [],
      }),
      revision: 3,
      status:
        name === "rejected"
          ? "rejected"
          : name === "revising" || name === "media"
            ? "editorial_review"
            : "ready_for_review",
      fixtureMarker: "tsd-review-v1",
    };
    const candidateId = crypto.randomUUID(),
      actorId = crypto.randomUUID();
    let job = newProductionJob({
      candidateId,
      actorId,
      at: now,
      sources: [
        {
          candidateId,
          sourceId: crypto.randomUUID(),
          url: "https://example.org/fixture",
          title: "Synthetic fixture",
          publisher: "Fixture",
          authority: "primary",
          contentHash: "fixture",
          detectedAt: now,
        },
      ],
    });
    for (let i = 0; i < 7; i++) {
      job = advanceProductionJob(job, { type: "start" }, now);
      if (job.stage === "ready_for_owner") throw new Error("INVALID_FIXTURE");
      job = advanceProductionJob(
        job,
        {
          type: "complete",
          output: {
            stage: job.stage,
            artifactRef: job.stage + ":fixture",
            inputHash: stageInputHash(job),
            outputHash: job.stage + "-fixture",
            agentVersion: "fixture",
            warnings: [],
            completedAt: now,
          },
          ...(job.stage === "draft" ? { storyBinding: { storyId: story.id, revision: 3 } } : {}),
          ...(job.stage === "editorial_review" ? { editorId: actorId } : {}),
        },
        now,
      );
    }
    if (name === "revising" || name === "revised" || name === "media")
      job = reopenForRevision(job, {
        id: crypto.randomUUID(),
        actorId,
        revision: 4,
        note: name === "media" ? "Replace the cover image." : "Simplify the language.",
        categories: name === "media" ? ["cover"] : ["clarity"],
        at: now,
      });
    if (name === "revising" || name === "media") story.revision = 4;
    if (name === "revised") {
      story.revision = 5;
      job = {
        ...job,
        stage: "ready_for_owner",
        state: "ready_for_owner",
        storyBinding: { storyId: story.id, revision: 5 },
        editorSignoff: { actorId, storyRevision: 5, at: now },
      };
    }
    if (name === "rejected")
      job = { ...job, stage: "editorial_review", state: "cancelled", editorSignoff: undefined };
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await stories.insertOne(story, { session, ignoreUndefined: true });
        await jobs.insertOne(
          { ...job, fixtureMarker: "tsd-review-v1" },
          { session, ignoreUndefined: true },
        );
      });
    } finally {
      await session.endSession();
    }
    console.log(name, "/newsroom/story/" + story.id + "/review", "/newsroom/production/" + job.id);
  }
}
main()
  .catch((error: unknown) => {
    console.error(
      error instanceof Error && /^[A-Z_]+$/.test(error.message)
        ? error.message
        : "Fixture setup refused or failed. Check development database configuration.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
