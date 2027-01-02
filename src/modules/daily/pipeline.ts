import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { appUrl } from "@/lib/public-urls";
import type { StructuredTaskRuntime } from "@/modules/ai/gateway";
import { readConfig } from "@/lib/config";
import type { CandidateRecord } from "@/modules/collector/store";
import { emailProvider } from "@/modules/email/provider";
import { insertProductionDraft } from "@/modules/newsroom/store";
import { newDraft, storyRecordSchema } from "@/modules/newsroom/story";
import { getEditorialProfile } from "@/modules/production/editorial-profile";
import { applyVerification, researchStory, verifyStory, type SourceReport } from "./agents";
import type { DailyItem, DailyRun, SourcePicture } from "./contracts";
import { createCover, createSourceCover, pictureStorageReady } from "./pictures";
import { fetchSourcePage, fetchVideo, type SourcePage, type SourceVideo } from "./source-page";
import {
  addDailyItems,
  addDailySpend,
  assertDailyEnabled,
  claimDailyRun,
  claimOwnerNotice,
  dropWaitingItems,
  finishDailyRun,
  getDailyRun,
  getDailySettings,
  recentCandidates,
  recentlyCovered,
  reserveDailyBudget,
  setDailyItems,
  updateDailyItem,
} from "./store";
import { newsOnly, rankTopic, type StoryTopic } from "./topics";
import { rankTrending, type TrendingStory } from "./trending";

/** Recorded as the author of automated changes in the audit log. */
export const dailyActorId = "system:daily";

/** Upper bound for one researcher or verifier request at GPT-6 Luna prices. */
const textCents = 1;
/** Set aside for one medium cover, then corrected to the real token cost. */
const coverCents = 10;
const imageOutputCentsPerMillion = 3000;
/** Extra stories to fall back on when the verifier holds one back. */
const reserveStories = 3;

export type DailyTools = {
  page: (url: string) => Promise<SourcePage>;
  video: (id: string) => Promise<SourceVideo | null>;
  cover: typeof createCover;
  sourceCover: typeof createSourceCover;
  coversReady: () => boolean;
  runtime?: StructuredTaskRuntime;
};
const liveTools: DailyTools = {
  page: fetchSourcePage,
  video: fetchVideo,
  cover: createCover,
  sourceCover: createSourceCover,
  coversReady: pictureStorageReady,
};

async function reserveText(): Promise<void> {
  // The price above is only known for this model.
  if (readConfig().AI_MODEL_FAST !== "gpt-6-luna") throw new Error("AI_MODEL_PRICE_UNVERIFIED");
  await reserveDailyBudget(textCents);
}

/** Problems that will stop every remaining story too, so the run ends early. */
const blocking = new Set([
  "DAILY_SWITCHED_OFF",
  "DAILY_BUDGET_USED",
  "AI_BUDGET_EXCEEDED",
  "AI_MODEL_PRICE_UNVERIFIED",
  "Missing required configuration: OPENAI_API_KEY",
]);

async function gather(candidates: CandidateRecord[], tools: DailyTools) {
  const reports: SourceReport[] = [];
  const videoIds: string[] = [];
  const pictures: SourcePicture[] = [];
  let applyUrl: string | undefined;
  for (const candidate of candidates.slice(0, 3)) {
    const page = await tools.page(candidate.canonicalUrl).catch(() => null);
    const text =
      page && page.text.length > candidate.summary.length ? page.text : candidate.summary;
    if (page?.picture)
      pictures.push({
        ...page.picture,
        publisher: candidate.sourceName,
        pageUrl: candidate.canonicalUrl,
      });
    applyUrl ??= page?.applyUrl;
    videoIds.push(...(page?.videoIds ?? []));
    if (text.trim())
      reports.push({
        id: randomUUID(),
        publisher: candidate.sourceName,
        title: candidate.title,
        url: candidate.canonicalUrl,
        authority: candidate.sourceAuthority,
        publishedAt: candidate.publishedAt,
        retrievedAt: new Date().toISOString(),
        text,
      });
  }
  const videos = (
    await Promise.all([...new Set(videoIds)].slice(0, 3).map((id) => tools.video(id)))
  ).filter((video): video is SourceVideo => Boolean(video));
  return { reports, videos, pictures, applyUrl };
}

/** Makes an AI cover within the daily limit and settles its real cost. */
export function makeAiCover(
  input: { actorId: string; storyId: string; idea: string; authorize: () => Promise<void> },
  cover: typeof createCover = createCover,
) {
  return cover({
    ...input,
    reserveBudget: () => reserveDailyBudget(coverCents),
    recordUsage: async (tokens) => {
      // One more cent covers the prompt. Without a token count the full amount stays set aside.
      if (tokens)
        await addDailySpend(
          Math.ceil((tokens * imageOutputCentsPerMillion) / 1_000_000) + 1 - coverCents,
        );
    },
  });
}

async function writeStory(
  run: DailyRun,
  item: DailyItem,
  candidates: CandidateRecord[],
  covers: boolean,
  tools: DailyTools,
): Promise<boolean> {
  const { reports, videos, pictures, applyUrl } = await gather(candidates, tools);
  // A headline alone is not enough to write from without inventing the rest.
  if (reports.reduce((total, report) => total + report.text.length, 0) < 300) {
    await updateDailyItem(run.id, item.id, {
      status: "held",
      error: "The sources did not give enough detail to write a story.",
    });
    return false;
  }
  const context = {
    actorId: dailyActorId,
    subjectId: item.id,
    authorize: assertDailyEnabled,
    reserveBudget: reserveText,
    runtime: tools.runtime,
  };
  const { guidance, examples } = await getEditorialProfile();
  const rules = [
    guidance,
    examples && `Examples of the style, never a source of facts or sentences to copy:\n${examples}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const written = await researchStory(reports, videos, context, { topic: item.topic, rules });
  const verification = await verifyStory(written, reports, context);
  const checked = applyVerification(written, verification, reports, videos, item.id.slice(0, 6), {
    now: new Date(),
    url: applyUrl,
  });
  if (checked.outcome === "held") {
    await updateDailyItem(run.id, item.id, { status: "held", error: checked.reason });
    return false;
  }
  const draft = newDraft(checked.input);
  const notes = [...checked.notes];
  let hero: typeof draft.hero;
  // Readers can only follow a picture to a source that the story lists.
  const listed = pictures.filter((picture) =>
    draft.sources.some((source) => source.url === picture.pageUrl),
  );
  let sourcePicture = listed[0];
  if (covers && tools.coversReady()) {
    for (const picture of listed) {
      hero = await tools
        .sourceCover(picture, {
          actorId: dailyActorId,
          storyId: draft.id,
          headline: draft.headline,
        })
        .catch(() => undefined);
      if (!hero) continue;
      sourcePicture = picture;
      break;
    }
    // Only a story whose sources have no usable picture costs an AI cover.
    if (!hero)
      try {
        hero = await makeAiCover(
          {
            actorId: dailyActorId,
            storyId: draft.id,
            idea: checked.coverIdea,
            authorize: assertDailyEnabled,
          },
          tools.cover,
        );
      } catch (error) {
        // A missing picture never holds a story back.
        notes.push(
          error instanceof Error && error.message === "DAILY_BUDGET_USED"
            ? "No cover picture: today's AI budget is used up."
            : "No cover picture: it could not be created this time.",
        );
      }
  }
  const story = storyRecordSchema.parse({
    ...draft,
    ...(hero ? { hero } : {}),
    status: "ready_for_review",
  });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(() => insertProductionDraft(story, dailyActorId, session));
  } finally {
    await session.endSession();
  }
  await updateDailyItem(run.id, item.id, {
    status: "ready",
    title: story.headline,
    storyId: story.id,
    emailSummary: checked.emailSummary,
    notes,
    removedParagraphs: checked.removedParagraphs,
    sourcePicture,
    coverIdea: checked.coverIdea,
  });
  return true;
}

const toItem = (story: TrendingStory<CandidateRecord>, topic?: StoryTopic): DailyItem => ({
  id: randomUUID(),
  title: story.lead.title,
  ...(topic && { topic }),
  candidateIds: story.candidates.map((candidate) => candidate.id),
  sourceNames: story.candidates.map((candidate) => candidate.sourceName),
  reason: story.reason,
  status: "waiting",
  notes: [],
  removedParagraphs: 0,
});

/**
 * Prepares one more story for a section and adds it to today's page. When the verifier holds one
 * back, the next best is tried, up to `tries`. Returns what happened to each.
 */
export async function prepareTopicStory(
  topic: StoryTopic,
  options: { now?: Date; tries?: number; tools?: DailyTools } = {},
): Promise<DailyItem[]> {
  const { now = new Date(), tries = 2, tools = liveTools } = options;
  await assertDailyEnabled();
  const settings = await getDailySettings();
  const candidates = await recentCandidates(now, 72);
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const ranked = rankTopic(candidates, topic, {
    now,
    limit: tries,
    covered: await recentlyCovered(now, true),
  });
  const results: DailyItem[] = [];
  for (const story of ranked) {
    const item = toItem(story, topic);
    const run = await addDailyItems(now, [{ ...item, status: "writing" }]);
    const sources = item.candidateIds.flatMap((id) => byId.get(id) ?? []);
    let ready = false;
    try {
      ready = await writeStory(run, item, sources, settings.covers, tools);
    } catch (error) {
      const code = error instanceof Error ? error.message : "UNKNOWN";
      await updateDailyItem(run.id, item.id, { status: "failed", error: code.slice(0, 200) });
      if (blocking.has(code)) throw error;
    }
    const saved = (await getDailyRun(run.id))?.items.find((entry) => entry.id === item.id);
    if (saved) results.push(saved);
    if (ready) break;
  }
  return results;
}

async function notifyOwner(run: DailyRun, ready: number): Promise<void> {
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) return;
  const to = await claimOwnerNotice(run.id);
  if (!to) return;
  const url = new URL("/newsroom/daily", appUrl()).toString();
  const count = `${ready} ${ready === 1 ? "story is" : "stories are"}`;
  await emailProvider().send({
    to,
    subject: `${count} ready for you to approve`,
    html: `<p>Today's ${count} written, checked and waiting for you.</p><p><a href="${url}">Read and publish</a></p>`,
    idempotencyKey: `daily-ready-${run.id}`,
  });
}

/** Prepares today's stories when they are due. Safe to call often. */
export async function runDailyStories(
  now = new Date(),
  tools: DailyTools = liveTools,
): Promise<"idle" | "done"> {
  const run = await claimDailyRun(now);
  if (!run) return "idle";
  const settings = await getDailySettings();
  const retry = (error: string) =>
    finishDailyRun(run.id, {
      status: "failed",
      error,
      nextAttemptAt: new Date(now.getTime() + 20 * 60_000).toISOString(),
    });
  try {
    const candidates = await recentCandidates(now);
    const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
    let items = run.items;
    if (!items.length) {
      const covered = await recentlyCovered(now);
      items = rankTrending(newsOnly(candidates), {
        now,
        limit: settings.storiesPerDay + reserveStories,
        covered,
      }).map((story) => toItem(story));
      // One opening that Africans can apply for, each day there is a new one.
      if (settings.storiesPerDay > 1)
        items.splice(
          1,
          0,
          ...rankTopic(candidates, "opportunities", { now, limit: 1, covered }).map((story) =>
            toItem(story, "opportunities"),
          ),
        );
      if (!items.length) {
        await retry("NO_NEW_STORIES");
        return "done";
      }
      await setDailyItems(run.id, items);
    }
    let blocked: string | undefined;
    let written = items.filter((item) => item.status === "ready").length;
    for (const item of items) {
      if (written >= settings.storiesPerDay) break;
      if (!["waiting", "writing", "failed"].includes(item.status)) continue;
      const sources = item.candidateIds.flatMap((id) => byId.get(id) ?? []);
      await updateDailyItem(run.id, item.id, { status: "writing" });
      try {
        if (await writeStory(run, item, sources, settings.covers, tools)) written += 1;
      } catch (error) {
        const code = error instanceof Error ? error.message : "UNKNOWN";
        await updateDailyItem(run.id, item.id, { status: "failed", error: code.slice(0, 200) });
        if (blocking.has(code)) {
          blocked = code;
          break;
        }
      }
    }
    const finished = await getDailyRun(run.id);
    const ready = finished?.items.filter((item) => item.status === "ready").length ?? 0;
    if (!ready) {
      const failed = finished?.items.some((item) => ["failed", "waiting"].includes(item.status));
      if (failed) await retry(blocked ?? "STORIES_FAILED");
      else await finishDailyRun(run.id, { status: "ready", readyAt: new Date().toISOString() });
      return "done";
    }
    // Stories that were not needed today stay available for tomorrow.
    await dropWaitingItems(run.id);
    await finishDailyRun(run.id, {
      status: "ready",
      readyAt: new Date().toISOString(),
      error: blocked,
    });
    // The stories are safe either way; the page shows them even if this email fails.
    await notifyOwner(run, ready).catch(() => undefined);
    return "done";
  } catch (error) {
    await retry(error instanceof Error ? error.message.slice(0, 200) : "UNKNOWN");
    throw error;
  }
}
