import type { StaffActor } from "@/modules/newsroom/policy";
import { getNewsroomStory, saveStory, transitionStory } from "@/modules/newsroom/store";
import type { StoryRecord } from "@/modules/newsroom/story";
import { getMediaAsset, reviewMediaAsset } from "@/modules/media/store";
import type { DailyItem } from "./contracts";
import { copySourcePicture } from "./pictures";
import { withSourcePicture } from "./story-picture";
import { getDailyRun, queueDailyEmail, setDailyApproval, updateDailyItem } from "./store";

async function approvePictures(story: StoryRecord, actor: StaffActor): Promise<void> {
  const ids = [
    story.hero?.mediaAssetId,
    ...story.document.content.map((block) =>
      block.type === "image" ? block.attrs.mediaAssetId : undefined,
    ),
  ].filter((id): id is string => Boolean(id));
  for (const id of new Set(ids)) {
    const asset = await getMediaAsset(id);
    if (asset && asset.approvalStatus !== "approved")
      await reviewMediaAsset(id, {
        approved: true,
        note: "Approved by the owner together with the story.",
        reviewedBy: actor.id,
      });
  }
}

async function publishOne(
  item: DailyItem,
  request: { revision: number; useSourcePicture: boolean },
  actor: StaffActor,
): Promise<StoryRecord> {
  let story = await getNewsroomStory(item.storyId!);
  if (!story) throw new Error("NOT_FOUND");
  // The owner approves exactly the version on their screen.
  if (story.revision !== request.revision) throw new Error("REVISION_CONFLICT");
  if (request.useSourcePicture && item.sourcePicture && story.status === "ready_for_review") {
    const asset = await copySourcePicture(item.sourcePicture, {
      actorId: actor.id,
      storyId: story.id,
      headline: story.headline,
    });
    story = await saveStory(story.id, story.revision, withSourcePicture(story, asset), actor);
  }
  await approvePictures(story, actor);
  // Each step goes through the newsroom's own rules and audit log.
  for (const [from, to] of [
    ["ready_for_review", "owner_review"],
    ["owner_review", "approved"],
    ["approved", "published"],
  ] as const)
    if (story.status === from) story = await transitionStory(story.id, story.revision, to, actor);
  if (!["published", "updated"].includes(story.status)) throw new Error("STATUS_LOCKED");
  return story;
}

export type PublishResult = {
  published: string[];
  problems: { itemId: string; code: string }[];
  emailQueued: boolean;
};

export async function publishDaily(
  input: {
    runId: string;
    stories: { itemId: string; revision: number; useSourcePicture: boolean }[];
    sendEmail: boolean;
  },
  actor: StaffActor,
): Promise<PublishResult> {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
  if (process.env.PUBLICATION_LIVE !== "true") throw new Error("PUBLICATION_NOT_LIVE");
  const run = await getDailyRun(input.runId);
  if (!run) throw new Error("NOT_FOUND");
  const result: PublishResult = { published: [], problems: [], emailQueued: false };
  for (const request of input.stories) {
    const item = run.items.find((entry) => entry.id === request.itemId);
    if (!item?.storyId || item.status !== "ready") {
      result.problems.push({ itemId: request.itemId, code: "NOT_READY" });
      continue;
    }
    try {
      await publishOne(item, request, actor);
      await updateDailyItem(run.id, item.id, { status: "published" });
      result.published.push(item.id);
    } catch (error) {
      result.problems.push({
        itemId: item.id,
        code: error instanceof Error ? error.message.slice(0, 100) : "UNKNOWN",
      });
    }
  }
  // A problem with one story must not send an email the owner did not expect.
  if (input.sendEmail && !result.problems.length)
    result.emailQueued = await queueDailyEmail(run.id, actor);
  return result;
}

/** Records the owner's yes, or takes it back. Publishing stays a separate step. */
export async function approveDailyStory(
  input: { runId: string; itemId: string; revision: number; approved: boolean },
  actor: StaffActor,
): Promise<void> {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
  const run = await getDailyRun(input.runId);
  const item = run?.items.find((entry) => entry.id === input.itemId);
  if (!item?.storyId || item.status !== "ready") throw new Error("NOT_FOUND");
  const story = await getNewsroomStory(item.storyId);
  if (!story) throw new Error("NOT_FOUND");
  if (input.approved && story.revision !== input.revision) throw new Error("REVISION_CONFLICT");
  await setDailyApproval(
    input.runId,
    input.itemId,
    input.approved
      ? { revision: story.revision, at: new Date().toISOString(), by: actor.id }
      : undefined,
  );
}

export async function skipDailyStory(
  runId: string,
  itemId: string,
  actor: StaffActor,
): Promise<void> {
  if (!actor.active || actor.role !== "super_admin") throw new Error("FORBIDDEN");
  const run = await getDailyRun(runId);
  const item = run?.items.find((entry) => entry.id === itemId);
  if (!item || item.status !== "ready") throw new Error("NOT_FOUND");
  const story = item.storyId && (await getNewsroomStory(item.storyId));
  if (story && ["ready_for_review", "owner_review"].includes(story.status))
    await transitionStory(story.id, story.revision, "rejected", actor, "Skipped by the owner");
  await updateDailyItem(runId, itemId, { status: "skipped" });
}
