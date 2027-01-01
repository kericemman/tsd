import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { appUrl } from "@/lib/public-urls";
import type { StructuredTaskRuntime } from "@/modules/ai/gateway";
import { readConfig } from "@/lib/config";
import type { CandidateRecord } from "@/modules/collector/store";
import { emailProvider } from "@/modules/email/provider";
import { insertProductionDraft } from "@/modules/newsroom/store";
import { newDraft, storyRecordSchema } from "@/modules/newsroom/story";
import { applyVerification, researchStory, verifyStory, type SourceReport } from "./agents";
import type { DailyItem, DailyRun } from "./contracts";
import { createCover, pictureStorageReady } from "./pictures";
import { fetchSourcePage, fetchVideo, type SourcePage, type SourceVideo } from "./source-page";
import {
  addDailySpend,
  assertDailyEnabled,
  claimDailyRun,
  claimOwnerNotice,
  finishDailyRun,
  getDailyRun,
  getDailySettings,
  recentCandidates,
  recentlyCovered,
  reserveDailyBudget,
  setDailyItems,
  updateDailyItem,
} from "./store";
import { rankTrending } from "./trending";

/** Recorded as the author of automated changes in the audit log. */
export const dailyActorId = "system:daily";

/** Upper bound for one researcher or verifier request at GPT-6 Luna prices. */
const textCents = 2;
/** Set aside for one medium cover. The real token cost is added afterwards if it is higher. */
const coverCents = 10;
const imageOutputCentsPerMillion = 3000;
/** Extra stories to fall back on when the verifier holds one back. */
const reserveStories = 3;

export type DailyTools = {
  page: (url: string) => Promise<SourcePage>;
  video: (id: string) => Promise<SourceVideo | null>;
  cover: typeof createCover;
  coversReady: () => boolean;
  runtime?: StructuredTaskRuntime;
};
const liveTools: DailyTools = {
  page: fetchSourcePage,
  video: fetchVideo,
  cover: createCover,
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
  let picture: DailyItem["sourcePicture"];
  for (const candidate of candidates.slice(0, 3)) {
    const page = await tools.page(candidate.canonicalUrl).catch(() => null);
    const text =
      page && page.text.length > candidate.summary.length ? page.text : candidate.summary;
    if (!picture && page?.picture)
      picture = {
        ...page.picture,
        publisher: candidate.sourceName,
        pageUrl: candidate.canonicalUrl,
      };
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
  return { reports, videos, picture };
}

async function writeStory(
  run: DailyRun,
  item: DailyItem,
  candidates: CandidateRecord[],
  covers: boolean,
  tools: DailyTools,
): Promise<boolean> {
  const { reports, videos, picture } = await gather(candidates, tools);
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
  const written = await researchStory(reports, videos, context);
  const verification = await verifyStory(written, reports, context);
  const checked = applyVerification(written, verification, reports, videos, item.id.slice(0, 6));
  if (checked.outcome === "held") {
    await updateDailyItem(run.id, item.id, { status: "held", error: checked.reason });
    return false;
  }
  const draft = newDraft(checked.input);
  const notes = [...checked.notes];
  let hero: typeof draft.hero;
  if (covers && tools.coversReady())
    try {
      hero = await tools.cover({
        actorId: dailyActorId,
        storyId: draft.id,
        idea: checked.coverIdea,
        authorize: assertDailyEnabled,
        reserveBudget: () => reserveDailyBudget(coverCents),
        recordUsage: async (tokens) => {
          if (tokens)
            await addDailySpend(
              Math.ceil((tokens * imageOutputCentsPerMillion) / 1_000_000) - coverCents,
            );
        },
      });
    } catch (error) {
      // A missing picture never holds a story back.
      notes.push(
        error instanceof Error && error.message === "DAILY_BUDGET_USED"
          ? "No cover picture: today's AI budget is used up."
          : "No cover picture: it could not be created this time.",
      );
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
    sourcePicture: picture,
  });
  return true;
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
      items = rankTrending(candidates, {
        now,
        limit: settings.storiesPerDay + reserveStories,
        covered: await recentlyCovered(now),
      }).map((story) => ({
        id: randomUUID(),
        title: story.lead.title,
        candidateIds: story.candidates.map((candidate) => candidate.id),
        sourceNames: story.candidates.map((candidate) => candidate.sourceName),
        reason: story.reason,
        status: "waiting" as const,
        notes: [],
        removedParagraphs: 0,
      }));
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
    await setDailyItems(
      run.id,
      finished!.items.filter((item) => item.status !== "waiting"),
    );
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
