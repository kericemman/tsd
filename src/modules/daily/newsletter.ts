import { setTimeout as wait } from "node:timers/promises";
import { appUrl, publicSiteUrl } from "@/lib/public-urls";
import { brand } from "@/modules/domain/brand";
import { emailProvider } from "@/modules/email/provider";
import {
  deliveryFinished,
  deliveryStarted,
  getDelivery,
  isActiveSubscriber,
  preferencesToken,
  newsletterRecipients,
  unsubscribeToken,
} from "@/modules/email/store";
import { wantsStory, type Region } from "@/modules/email/preferences";
import { getNewsroomStory } from "@/modules/newsroom/store";
import type { EmailProvider } from "@/modules/providers/contracts";
import { categoryLabel } from "@/modules/publication/presentation";
import type { DailyRun } from "./contracts";
import { claimDailyEmail, updateDailyEmail } from "./store";
import { storyPlace } from "./trending";

/** The day's stories, free of any channel. Email uses it now; WhatsApp can use the same one. */
export type DailyDigest = {
  day: string;
  stories: {
    headline: string;
    summary: string;
    category: string;
    /** The section and place that reader preferences are matched with. */
    section: string;
    region: Region;
    url: string;
    picture?: { url: string; alt: string };
  }[];
};

export function storyRegion(story: {
  category: string;
  headline: string;
  standfirst: string;
}): Region {
  const place = storyPlace({ title: story.headline, summary: story.standfirst })?.name;
  if (story.category === "kenya" || place === "Kenya") return "kenya";
  if (place === "East Africa") return "east-africa";
  return story.category === "africa" || place ? "africa" : "global";
}

export async function buildDigest(run: DailyRun): Promise<DailyDigest> {
  const stories: DailyDigest["stories"] = [];
  for (const item of run.items) {
    if (item.status !== "published" || !item.storyId) continue;
    const story = await getNewsroomStory(item.storyId);
    if (!story || !["published", "updated"].includes(story.status)) continue;
    stories.push({
      headline: story.headline,
      summary: item.emailSummary ?? story.standfirst,
      category: categoryLabel(story.category),
      section: story.category,
      region: storyRegion(story),
      url: `${publicSiteUrl()}/article/${encodeURIComponent(story.slug)}`,
      picture: story.hero
        ? { url: new URL(story.hero.src, publicSiteUrl()).toString(), alt: story.hero.alt }
        : undefined,
    });
  }
  return { day: run.day, stories };
}

function escape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderDailyEmail(
  digest: DailyDigest,
  unsubscribeUrl: string,
  preferencesUrl: string,
): { subject: string; html: string; text: string } {
  const date = new Intl.DateTimeFormat("en-KE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${digest.day}T12:00:00Z`));
  const [lead, ...rest] = digest.stories;
  const subject = lead.headline;
  const preview = rest.length
    ? `Also today: ${rest.map((story) => story.headline).join(" · ")}`
    : lead.summary;
  const serif = "Georgia,'Times New Roman',serif";
  const sans = "Arial,Helvetica,sans-serif";
  const story = (item: DailyDigest["stories"][number], first: boolean) => `
<tr><td style="padding:${first ? "28px" : "24px"} 28px 0">
${item.picture ? `<a href="${escape(item.url)}"><img src="${escape(item.picture.url)}" alt="${escape(item.picture.alt)}" width="544" style="display:block;width:100%;height:auto;border:0;margin-bottom:16px"></a>` : ""}
<p style="margin:0 0 6px;font:bold 12px ${sans};color:#516173">${escape(item.category)}</p>
<h2 style="margin:0 0 8px;font:bold ${first ? "26px/1.2" : "20px/1.25"} ${serif}"><a href="${escape(item.url)}" style="color:#101820;text-decoration:none">${escape(item.headline)}</a></h2>
<p style="margin:0 0 10px;font:16px/1.55 ${sans};color:#33414d">${escape(item.summary)}</p>
<p style="margin:0;padding-bottom:24px;border-bottom:1px solid #cbd4d7;font:bold 15px ${sans}"><a href="${escape(item.url)}" style="color:#101820">Read the full story</a></p>
</td></tr>`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#f6f5f2">
<div style="display:none;max-height:0;overflow:hidden">${escape(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f5f2"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff">
<tr><td style="padding:22px 28px;background:#101820"><p style="margin:0;font:bold 20px ${serif};color:#ffffff">${brand.name}</p><p style="margin:4px 0 0;font:14px ${sans};color:#cbd4d7">${escape(date)}</p></td></tr>
${digest.stories.map((item, index) => story(item, index === 0)).join("")}
<tr><td style="padding:22px 28px 28px;font:13px/1.55 ${sans};color:#516173">
<p style="margin:0 0 8px">You get this email because you subscribed at ${escape(new URL(publicSiteUrl()).hostname)}. Stories are written with AI help, checked against their sources and approved by a person.</p>
<p style="margin:0"><a href="${escape(preferencesUrl)}" style="color:#516173">Change what you receive</a> &nbsp; <a href="${escape(unsubscribeUrl)}" style="color:#516173">Unsubscribe</a></p>
</td></tr></table></td></tr></table></body></html>`;
  const text = [
    `${brand.name}, ${date}`,
    ...digest.stories.map((item) => `${item.headline}\n${item.summary}\n${item.url}`),
    `Change what you receive: ${preferencesUrl}`,
    `Unsubscribe: ${unsubscribeUrl}`,
  ].join("\n\n");
  return { subject, html, text };
}

/** Resend allows 10 requests a second, so this stays well below it. */
const pauseMs = 150;
const maxRounds = 4;

/** Stops a round when the provider refuses everyone, such as at the daily quota. */
const maxFailuresInARow = 5;

/** Sends a queued daily email. Nobody receives the same edition twice. */
export async function sendDailyEmail(
  now = new Date(),
  provider: () => EmailProvider = emailProvider,
  pause = pauseMs,
): Promise<"idle" | "done"> {
  const run = await claimDailyEmail(now);
  if (!run?.email) return "idle";
  let client: EmailProvider;
  try {
    client = provider();
    unsubscribeToken(run.id);
  } catch {
    await updateDailyEmail(run.id, { status: "stopped", error: "EMAIL_NOT_CONFIGURED" });
    return "done";
  }
  const digest = await buildDigest(run);
  if (!digest.stories.length) {
    await updateDailyEmail(run.id, { status: "stopped", error: "NO_PUBLISHED_STORIES" });
    return "done";
  }
  let sent = 0;
  let failed = 0;
  let inARow = 0;
  let lastProgress = Date.now();
  for await (const subscriber of await newsletterRecipients(run.email.queuedAt)) {
    const stories = digest.stories.filter((story) => wantsStory(subscriber.preferences, story));
    if (!stories.length) continue;
    const key = `daily:${run.id}:${subscriber.id}`;
    const earlier = await getDelivery(key);
    if (earlier && !["queued", "failed"].includes(earlier.status)) {
      sent += 1;
      continue;
    }
    if (!(await isActiveSubscriber(subscriber.id))) continue;
    if (inARow >= maxFailuresInARow) {
      failed += 1;
      continue;
    }
    const token = encodeURIComponent(unsubscribeToken(subscriber.id));
    const message = renderDailyEmail(
      { ...digest, stories },
      `${appUrl()}/email/unsubscribe?token=${token}`,
      `${appUrl()}/email/preferences?token=${encodeURIComponent(preferencesToken(subscriber.id))}`,
    );
    await deliveryStarted(subscriber.id, "newsletter", key);
    try {
      const result = await client.send({
        to: subscriber.email,
        ...message,
        headers: {
          "List-Unsubscribe": `<${appUrl()}/api/email/one-click?token=${token}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
        idempotencyKey: key,
      });
      await deliveryFinished(key, result.providerMessageId);
      sent += 1;
      inARow = 0;
    } catch (error) {
      await deliveryFinished(key, undefined, error instanceof Error ? error.message : "Unknown");
      failed += 1;
      inARow += 1;
    }
    if (Date.now() - lastProgress > 30_000) {
      lastProgress = Date.now();
      // Also keeps another worker from picking up the same email.
      await updateDailyEmail(run.id, {
        sent,
        nextAttemptAt: new Date(lastProgress + 15 * 60_000).toISOString(),
      });
    }
    await wait(pause);
  }
  const again = failed > 0 && run.email.rounds < maxRounds;
  await updateDailyEmail(run.id, {
    status: again ? "sending" : failed ? "stopped" : "sent",
    sent,
    failed,
    error: failed ? "SOME_NOT_SENT" : "",
    ...(again
      ? { nextAttemptAt: new Date(now.getTime() + run.email.rounds * 60 * 60_000).toISOString() }
      : { finishedAt: new Date().toISOString() }),
  });
  return "done";
}
