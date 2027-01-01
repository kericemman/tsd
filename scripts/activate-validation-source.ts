import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import { fetchSource } from "../src/modules/collector/fetch";
import {
  addSource,
  listSources,
  setSourceStatus,
  type CandidateRecord,
} from "../src/modules/collector/store";
import { getStaffByEmail } from "../src/modules/newsroom/store";

loadEnvConfig(process.cwd());

async function main() {
  const owner = await getStaffByEmail("admin@news.thedigitalagame.com");
  if (!owner?.active || owner.role !== "super_admin")
    throw new Error("Active owner account not found");
  const actor = { id: owner.id, name: owner.name, role: owner.role, active: owner.active };
  const feedUrl = "https://github.blog/changelog/feed/";
  let source = (await listSources()).find((item) => item.url === feedUrl);
  if (!source) {
    source = await addSource(
      {
        name: "GitHub Changelog (official)",
        url: feedUrl,
        homepage: "https://github.blog/changelog/",
        type: "rss",
        region: "Global",
        topics: ["developer tools", "software"],
        authority: "primary",
        intervalMinutes: 120,
        accessNotes: `Official primary-source feed activated for the first controlled newsroom journey on ${new Date().toISOString().slice(0, 10)}. Verify full source documents and Kenya/Africa relevance before publication.`,
      },
      actor,
    );
  }
  if (source.status !== "active") await setSourceStatus(source.id, "active", actor);
  const fetchResult = await fetchSource(source.id);
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const leads = await db
    .collection<CandidateRecord>("storyCandidates")
    .find({ sourceId: source.id, status: { $in: ["new", "triaged"] } })
    .sort({ publishedAt: -1, detectedAt: -1 })
    .limit(10)
    .project<{ id: string; title: string; canonicalUrl: string; publishedAt?: string }>({
      id: 1,
      title: 1,
      canonicalUrl: 1,
      publishedAt: 1,
      _id: 0,
    })
    .toArray();
  process.stdout.write(
    JSON.stringify(
      { sourceId: source.id, found: fetchResult.found, inserted: fetchResult.inserted, leads },
      null,
      2,
    ) + "\n",
  );
  await mongoose.disconnect();
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Validation source setup failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
