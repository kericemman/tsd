import { redirect } from "next/navigation";
import { DailyDesk, type DailyStoryView } from "@/components/daily-desk";
import { DeskHeader } from "@/components/newsroom-desk";
import { nairobiClock } from "@/modules/daily/contracts";
import { pictureStorageReady } from "@/modules/daily/pictures";
import {
  activeFeedCount,
  dailySpend,
  getDailySettings,
  listDailyRuns,
} from "@/modules/daily/store";
import { emailReady } from "@/modules/email/provider";
import { countActiveSubscribers, countWaitingSignups } from "@/modules/email/store";
import { currentStaff } from "@/modules/newsroom/auth";
import { getNewsroomStory } from "@/modules/newsroom/store";
import { toPublishedArticle } from "@/modules/newsroom/story";
import { categoryLabel } from "@/modules/publication/presentation";

export const dynamic = "force-dynamic";
export const metadata = { title: "Today", robots: { index: false, follow: false } };

export default async function DailyPage() {
  const actor = await currentStaff();
  if (!actor?.active) redirect("/newsroom/sign-in");
  if (actor.role !== "super_admin") redirect("/newsroom");
  const [settings, runs, feeds, spent, subscribers, waitingSignups] = await Promise.all([
    getDailySettings(),
    listDailyRuns(1),
    activeFeedCount(),
    dailySpend(),
    countActiveSubscribers(),
    countWaitingSignups(),
  ]);
  const run = runs[0] ?? null;
  const today = nairobiClock(new Date()).day;
  const stories: DailyStoryView[] = [];
  for (const item of run?.items ?? []) {
    const story = item.storyId ? await getNewsroomStory(item.storyId) : null;
    const article = story && toPublishedArticle(story);
    stories.push({
      ...item,
      // A story edited or published elsewhere in the newsroom keeps this page right.
      status:
        item.status === "ready" && story && ["published", "updated"].includes(story.status)
          ? "published"
          : item.status,
      story:
        story && article
          ? {
              id: story.id,
              slug: story.slug,
              revision: story.revision,
              headline: story.headline,
              standfirst: story.standfirst,
              category: categoryLabel(story.category),
              blocks: article.blocks,
              sources: article.sources,
              cover: story.hero
                ? {
                    src: story.hero.mediaAssetId
                      ? `/api/newsroom/media/${story.hero.mediaAssetId}/preview`
                      : story.hero.src,
                    alt: story.hero.alt,
                    width: story.hero.width,
                    height: story.hero.height,
                    from: story.hero.generated
                      ? ("ai" as const)
                      : story.sources.some((source) => source.url === story.hero?.originUrl)
                        ? ("source" as const)
                        : undefined,
                    publisher: story.hero.creator,
                    pageUrl: story.hero.originUrl,
                  }
                : undefined,
            }
          : undefined,
    });
  }
  return (
    <main className="newsroom-shell desk-page daily-page">
      <DeskHeader
        title="Today"
        description="Stories are found, written and checked for you. Read each one, then publish."
      />
      <DailyDesk
        settings={{
          enabled: settings.enabled,
          runHour: settings.runHour,
          storiesPerDay: settings.storiesPerDay,
          covers: settings.covers,
          dailyBudgetCents: settings.dailyBudgetCents,
        }}
        run={
          run && {
            id: run.id,
            day: run.day,
            isToday: run.day === today,
            status: run.status,
            error: run.error,
            email: run.email,
          }
        }
        stories={stories}
        setup={{
          feeds,
          spentCents: spent,
          subscribers,
          waitingSignups,
          aiReady: Boolean(process.env.OPENAI_API_KEY),
          emailReady: emailReady(),
          signupOpen: process.env.EMAIL_SIGNUP_OPEN === "true",
          picturesReady: pictureStorageReady(),
          siteLive: process.env.PUBLICATION_LIVE === "true",
        }}
      />
    </main>
  );
}
