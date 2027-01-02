import type { StaffActor } from "@/modules/newsroom/policy";
import { getNewsroomStory, saveStory } from "@/modules/newsroom/store";
import type { StoryInput } from "@/modules/newsroom/story";
import { createCover, createSourceCover } from "./pictures";
import { makeAiCover } from "./pipeline";
import { getDailyRun, updateDailyItem } from "./store";

/** Swaps a waiting story's cover for the source's picture or for a new AI illustration. */
export async function replaceDailyCover(
  input: { runId: string; itemId: string; revision: number; from: "source" | "ai" },
  actor: StaffActor,
  tools = { cover: createCover, sourceCover: createSourceCover },
): Promise<void> {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
  const run = await getDailyRun(input.runId);
  const item = run?.items.find((entry) => entry.id === input.itemId);
  const story = item?.storyId ? await getNewsroomStory(item.storyId) : null;
  if (!item || item.status !== "ready" || !story) throw new Error("NOT_FOUND");
  // Checked before anything is paid for.
  if (story.status !== "ready_for_review") throw new Error("STATUS_LOCKED");
  if (story.revision !== input.revision) throw new Error("REVISION_CONFLICT");
  const idea =
    item.coverIdea ??
    (story.hero?.generated ? story.hero.alt.replace(/^Illustration: /, "") : story.headline);
  const target = { actorId: actor.id, storyId: story.id };
  let hero: StoryInput["hero"];
  if (input.from === "ai")
    hero = await makeAiCover({ ...target, idea, authorize: async () => undefined }, tools.cover);
  else {
    if (!item.sourcePicture) throw new Error("NOT_FOUND");
    hero = await tools
      .sourceCover(item.sourcePicture, { ...target, headline: story.headline })
      .catch((error: unknown) => {
        console.error("Source cover failed", error instanceof Error ? error.message : "UNKNOWN");
        throw new Error("PICTURE_UNSUITABLE");
      });
  }
  await saveStory(story.id, story.revision, { ...story, hero }, actor);
  await updateDailyItem(input.runId, item.id, { coverIdea: idea });
}
