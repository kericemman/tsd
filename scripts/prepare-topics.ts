/**
 * Prepares one real story for each section named, for the owner to approve on the Today page.
 *   npm run daily:topics -- ai fintech opportunities
 * It uses the paid AI service within the daily limit. It never publishes or emails subscribers,
 * and it leaves the daily settings as they are, apart from switching the flow on while it runs.
 */
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";

loadEnvConfig(process.cwd());

async function main() {
  const { connectMongoDB } = await import("../src/lib/mongodb");
  const { getNewsroomStory, getStaffById } = await import("../src/modules/newsroom/store");
  const { listSources } = await import("../src/modules/collector/store");
  const { fetchSource } = await import("../src/modules/collector/fetch");
  const { addStarterSources } = await import("../src/modules/daily/starter-sources");
  const { dailySettingsSchema } = await import("../src/modules/daily/contracts");
  const { prepareTopicStory } = await import("../src/modules/daily/pipeline");
  const { rankTopic, storyTopics } = await import("../src/modules/daily/topics");
  const store = await import("../src/modules/daily/store");

  const asked = process.argv.slice(2).filter((value) => value !== "--list");
  const topics = storyTopics.filter((topic) => asked.includes(topic));
  const unknown = asked.filter((value) => !(storyTopics as string[]).includes(value));
  if (unknown.length || (!topics.length && asked.length))
    throw new Error(`Unknown sections: ${unknown.join(", ")}. Use: ${storyTopics.join(", ")}`);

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

  if (process.argv.includes("--list")) {
    // Shows what would be picked, without any AI.
    const now = new Date();
    const candidates = await store.recentCandidates(now, 72);
    const covered = await store.recentlyCovered(now, true);
    for (const topic of storyTopics) {
      console.log(`\n${topic}`);
      for (const story of rankTopic(candidates, topic, { now, limit: 4, covered }))
        console.log(`  ${story.lead.title} (${story.reason})`);
    }
    return;
  }

  const before = dailySettingsSchema.parse(await store.getDailySettings());
  if (!before.enabled) await store.saveDailySettings({ ...before, enabled: true }, owner);
  try {
    for (const topic of topics) {
      console.log(`\n=== ${topic}`);
      const items = await prepareTopicStory(topic);
      if (!items.length) console.log("No fresh story was found for this section.");
      for (const item of items) {
        const { status, title, reason, sourceNames, notes, removedParagraphs, error } = item;
        console.log(JSON.stringify({ status, title, reason, sourceNames, error }));
        const story = item.storyId ? await getNewsroomStory(item.storyId) : null;
        if (!story) continue;
        console.log(`Section: ${story.category}. Cover: ${story.hero ? "yes" : "no"}`);
        console.log(`${story.headline}\n${story.standfirst}`);
        for (const block of story.document.content)
          if (block.type === "paragraph" || block.type === "heading")
            console.log(
              `${block.type === "heading" ? "## " : ""}${block.content.map((part) => part.text).join("")}`,
            );
          else console.log(`[${block.type}]`);
        console.log(`Sources: ${story.sources.map((source) => source.url).join(" ")}`);
        console.log(`Notes: ${JSON.stringify(notes)}. Paragraphs removed: ${removedParagraphs}`);
      }
      console.log(`Set aside for AI today: ${await store.dailySpend()} US cents`);
    }
  } finally {
    if (!before.enabled) await store.saveDailySettings(before, owner);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Failed");
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
