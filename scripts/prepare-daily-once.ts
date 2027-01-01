/**
 * Prepares one real story for the owner to approve, without Redis or the worker.
 * It uses the paid AI service within the daily limit. It never publishes or emails subscribers.
 */
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";

loadEnvConfig(process.cwd());
// The person running this is watching, so the "stories are ready" email is not needed.
delete process.env.RESEND_API_KEY;

async function main() {
  const { connectMongoDB } = await import("../src/lib/mongodb");
  const { getStaffById } = await import("../src/modules/newsroom/store");
  const { listSources } = await import("../src/modules/collector/store");
  const { fetchSource } = await import("../src/modules/collector/fetch");
  const { addStarterSources } = await import("../src/modules/daily/starter-sources");
  const { dailySettingsSchema } = await import("../src/modules/daily/contracts");
  const { runDailyStories } = await import("../src/modules/daily/pipeline");
  const store = await import("../src/modules/daily/store");

  await connectMongoDB();
  const record = await mongoose.connection
    .db!.collection<{ id: string }>("staffUsers")
    .findOne({ role: "super_admin", active: true });
  const owner = record && (await getStaffById(record.id));
  if (!owner) throw new Error("No active owner account was found");

  console.log(`Feeds added: ${await addStarterSources(owner)}`);
  const feeds = (await listSources()).filter(
    (source) => source.status === "active" && source.type !== "manual",
  );
  await Promise.all(
    feeds.map(async (feed) => {
      try {
        const { found, inserted } = await fetchSource(feed.id);
        console.log(`${feed.name}: ${found} headlines, ${inserted} new`);
      } catch (error) {
        console.log(`${feed.name}: failed, ${error instanceof Error ? error.message : "unknown"}`);
      }
    }),
  );

  const before = dailySettingsSchema.parse(await store.getDailySettings());
  const now = new Date();
  try {
    await store.saveDailySettings({ ...before, enabled: true, storiesPerDay: 1 }, owner);
    await store.requestDailyRun(owner, now);
    await runDailyStories(now);
  } finally {
    await store.saveDailySettings(before, owner);
  }
  const [run] = await store.listDailyRuns(1);
  console.log(`Run ${run.day}: ${run.status}${run.error ? `, ${run.error}` : ""}`);
  for (const item of run.items)
    console.log(
      JSON.stringify({
        status: item.status,
        title: item.title,
        why: item.reason,
        sources: item.sourceNames,
        storyId: item.storyId,
        notes: item.notes,
        removedParagraphs: item.removedParagraphs,
        error: item.error,
      }),
    );
  console.log(`Set aside for AI today: ${await store.dailySpend()} US cents`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Failed");
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
