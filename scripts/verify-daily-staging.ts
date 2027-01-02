/**
 * Runs the whole daily flow against an empty test database with stand-in AI, web pages and email.
 * It never calls a paid service or sends an email.
 */
import assert from "node:assert/strict";
import mongoose from "mongoose";

const uri = process.env.MONGODB_URI ?? "";
const name = new URL(uri).pathname.slice(1);
if (!/^tsd_daily_test/.test(name)) throw new Error("Use a database named tsd_daily_test...");
process.env.PUBLICATION_LIVE = "true";
process.env.EMAIL_TOKEN_SECRET ||= "test-only-secret-test-only-secret-test";
delete process.env.RESEND_API_KEY;

async function main() {
  const { connectMongoDB } = await import("../src/lib/mongodb");
  const { createStaffUser, getNewsroomStory, getPublicStory } =
    await import("../src/modules/newsroom/store");
  const { hashPassword } = await import("../src/modules/newsroom/security");
  const { addStarterSources } = await import("../src/modules/daily/starter-sources");
  const { listSources, storeFeedEntries } = await import("../src/modules/collector/store");
  const store = await import("../src/modules/daily/store");
  const { runDailyStories } = await import("../src/modules/daily/pipeline");
  const { publishDaily, skipDailyStory } = await import("../src/modules/daily/publish");
  const { sendDailyEmail } = await import("../src/modules/daily/newsletter");
  const email = await import("../src/modules/email/store");

  await connectMongoDB();
  const db = mongoose.connection.db!;
  if (!process.env.KEEP_DATABASE) await db.dropDatabase();
  const owner = await createStaffUser({
    name: "Test Owner",
    email: "owner@example.com",
    passwordHash: await hashPassword(process.env.TEST_PASSWORD ?? "a-long-test-password"),
    role: "super_admin",
  });
  assert.equal(await addStarterSources(owner), 11);
  assert.equal(await addStarterSources(owner), 0, "adding feeds twice changes nothing");

  const sources = await listSources();
  const entries: [string, string][] = [
    ["Tech-ish", "Safaricom tests satellite internet for homes in Turkana"],
    ["TechTrendsKE", "Turkana homes join Safaricom satellite internet tests"],
    ["Techpoint Africa", "Nigerian startup opens electric bus charging stations"],
    ["TechCrunch", "New browser setting blocks tracking by default"],
    ["Engadget", "Phone makers agree on replaceable batteries"],
  ];
  const now = new Date();
  for (const [index, [source, title]] of entries.entries())
    await storeFeedEntries(
      sources.find((item) => item.name === source)!,
      [
        {
          externalId: `e${index}`,
          title,
          canonicalUrl: `https://news.example.org/${index}`,
          summary: `${title}.`,
          publishedAt: new Date(now.getTime() - 3_600_000).toISOString(),
          contentHash: `h${index}`,
        },
      ],
      { status: 200 },
    );

  const settings = {
    enabled: true,
    runHour: 0,
    storiesPerDay: 4,
    covers: true,
    dailyBudgetCents: 100,
  };
  await assert.rejects(
    store.saveDailySettings({ ...settings, dailyBudgetCents: 0 }, owner),
    /DAILY_BUDGET_REQUIRED/,
  );
  await store.saveDailySettings({ ...settings, enabled: false }, owner);
  assert.equal(await runDailyStories(now), "idle", "nothing runs while it is off");
  await store.saveDailySettings(settings, owner);

  let calls = 0;
  type Evidence = {
    reports: { id: string; title: string; text: string }[];
    draft?: { part: string; text: string }[];
  };
  const runtime = {
    reserveCall: async () => undefined,
    createResponse: async (request: Record<string, unknown>) => {
      calls += 1;
      // The gateway refuses longer answers, a check that this stand-in would otherwise skip.
      assert.ok(Number(request.max_output_tokens) <= 4000);
      const evidence = JSON.parse(String(request.input)) as Evidence;
      const title = evidence.reports[0].title;
      const output = evidence.draft
        ? {
            authenticity:
              "Both reports quote the company's own announcement. Nobody outside the company has confirmed the price.",
            checks: evidence.draft.map(({ part }) => ({
              part,
              verdict:
                (/browser/.test(title) && part === "headline") || part === "paragraph-4"
                  ? "unsupported"
                  : /electric/.test(title) && part === "paragraph-2"
                    ? "check"
                    : "supported",
              note: part === "paragraph-2" ? "Only one source gives the price." : "",
            })),
          }
        : {
            headline: title,
            standfirst: "Here is what changed, who it affects and what happens next.",
            category: /Safaricom|Turkana/.test(title) ? "kenya" : "products",
            type: "news",
            paragraphs: [
              "The service reaches homes that have no cable or mobile signal. A small dish on the roof talks to a satellite, which passes the connection on.",
              "People taking part pay a monthly fee, and the company says it will review the price after the test.",
              "For families and small shops, a steady connection means mobile payments and school work no longer depend on a trip to town.",
              "The company will certainly cover the entire country soon.",
            ].map((text, index) => ({
              heading: index === 2 ? "What it means for you" : null,
              text,
              sourceIds: evidence.reports.map((report) => report.id),
              links:
                index === 1 ? [{ text: "the company says", sourceId: evidence.reports[0].id }] : [],
            })),
            emailSummary: `${title}. It could bring a steady connection to places that have none.`,
            coverIdea: "A small satellite dish on a village roof at sunrise",
            videoId: /Safaricom|Turkana/.test(title) ? "abcdefghijk" : null,
            opportunity: null,
          };
      return {
        id: `r${calls}`,
        status: "completed",
        output_text: JSON.stringify(output),
        usage: { input_tokens: 1000, output_tokens: 500 },
      };
    },
  };
  const tools = {
    runtime,
    page: async (url: string) => {
      if (url.endsWith("/4")) throw new Error("HTTP_403");
      return {
        text: "A detailed report about the event with enough words to write from. ".repeat(8),
        picture: { url: "https://news.example.org/lead.jpg", alt: "The launch" },
        videoIds: ["abcdefghijk"],
      };
    },
    video: async (videoId: string) => ({
      videoId,
      title: "How satellite internet works",
      attribution: "Example Channel",
    }),
    coversReady: () => true,
    // Only the Nigerian story's source has a picture that can be used.
    sourceCover: async (picture: { url: string; publisher: string; pageUrl: string }) => {
      if (!picture.pageUrl.endsWith("/2")) throw new Error("PICTURE_UNSUITABLE");
      return {
        src: "https://news.example.org/lead.jpg",
        alt: "The launch",
        width: 1200,
        height: 630,
        caption: "The launch",
        credit: `Picture: ${picture.publisher}`,
        rightsStatus: "approved" as const,
        originUrl: picture.pageUrl,
        creator: picture.publisher,
        licence: "Source picture, credited. Licence not checked",
        verificationNote: "Test source picture for the daily flow.",
      };
    },
    cover: async ({ reserveBudget }: { reserveBudget: () => Promise<void> }) => {
      await reserveBudget();
      if (!process.env.TEST_COVER_URL) throw new Error("PROVIDER_FAILURE");
      return {
        src: process.env.TEST_COVER_URL,
        alt: "Illustration: a small satellite dish",
        width: 1536,
        height: 1024,
        caption: "AI-generated illustration",
        credit: "AI-generated illustration · Tech Stories Daily",
        rightsStatus: "approved" as const,
        originUrl: "https://techstoriesdaily.com",
        creator: "Tech Stories Daily",
        licence: "Generated for Tech Stories Daily",
        generated: true,
        verificationNote: "Test illustration for the daily flow.",
      };
    },
  };

  assert.deepEqual(
    (await Promise.all([runDailyStories(now, tools), runDailyStories(now, tools)])).sort(),
    ["done", "idle"],
    "two workers never prepare the same day",
  );
  const [run] = await store.listDailyRuns(1);
  const state = run.items.map((item) => `${item.status}: ${item.title}`);
  console.log(state.join("\n"));
  assert.equal(run.status, "ready");
  const ready = run.items.filter((item) => item.status === "ready");
  assert.equal(ready.length, 2);
  assert.match(run.items[0].reason, /Covered by 2 sources/);
  assert.equal(run.items.filter((item) => item.status === "held").length, 2);
  assert.equal(ready[0].removedParagraphs, 1);
  assert.equal(calls, 6);
  assert.equal(await runDailyStories(now, tools), "idle", "one run a day");
  const draft = (await getNewsroomStory(ready[0].storyId!))!;
  assert.equal(draft.status, "ready_for_review");
  assert.equal(await getPublicStory(draft.slug), null, "nothing is public before approval");
  const text = JSON.stringify(draft.document);
  assert.match(text, /"text":"the company says","marks":\[\{"type":"link"/);
  const electric = (await getNewsroomStory(ready[1].storyId!))!;
  assert.equal(electric.hero?.credit, "Picture: Techpoint Africa");
  if (process.env.STOP_AT_REVIEW) return;

  const { replaceDailyCover } = await import("../src/modules/daily/cover");
  const swap = { runId: run.id, itemId: ready[1].id, revision: electric.revision };
  await assert.rejects(
    replaceDailyCover({ ...swap, revision: 99, from: "ai" }, owner, tools),
    /REVISION_CONFLICT/,
  );
  let idea = "";
  const aiCover = async (input: { idea: string; reserveBudget: () => Promise<void> }) => {
    idea = input.idea;
    await input.reserveBudget();
    return { ...electric.hero!, caption: "Illustration", generated: true };
  };
  const spent = await store.dailySpend();
  await replaceDailyCover({ ...swap, from: "ai" }, owner, { ...tools, cover: aiCover });
  assert.match(idea, /satellite dish/);
  assert.equal(await store.dailySpend(), spent + 10);
  const swapped = (await getNewsroomStory(electric.id))!;
  assert.equal(swapped.hero?.generated, true);
  await replaceDailyCover({ ...swap, revision: swapped.revision, from: "source" }, owner, tools);
  assert.equal((await getNewsroomStory(electric.id))!.hero?.credit, "Picture: Techpoint Africa");

  for (const [index, address] of ["a", "b", "c", "d"].entries()) {
    const { token } = await email.requestEmailSubscription(`${address}@example.com`);
    if (index < 3) await email.confirmEmailSubscription(token!);
  }
  const choices = (topics: "ai" | "cybersecurity" | "all") => ({
    name: "Jane Wanjiru",
    topics: [topics],
    regions: ["global" as const],
    delivery: ["daily" as const],
  });
  const saved = () => db.collection("emailSubscribers").findOne({ email: "e@example.com" });
  await email.requestEmailSubscription("e@example.com", choices("ai"));
  const again = await email.requestEmailSubscription(" E@example.com", choices("cybersecurity"));
  await email.confirmEmailSubscription(again.token!);
  assert.equal(await db.collection("emailSubscribers").countDocuments({ email: /^e@/ }), 1);
  assert.deepEqual((await saved())!.preferences.topics, ["cybersecurity"]);
  // Anyone can type a subscriber's address, so that alone changes nothing.
  const repeat = await email.requestEmailSubscription("e@example.com", choices("all"));
  assert.deepEqual([repeat.existing, repeat.token], [true, undefined]);
  assert.deepEqual((await saved())!.preferences.topics, ["cybersecurity"]);
  const wrongLink = email.unsubscribeToken(repeat.subscriberId!);
  assert.equal(await email.savePreferences(wrongLink, choices("all")), false);
  const request = async (items: typeof ready) =>
    Promise.all(
      items.map(async (item) => ({
        itemId: item.id,
        revision: (await getNewsroomStory(item.storyId!))!.revision,
        useSourcePicture: false,
      })),
    );
  const writer = { ...owner, role: "editor" as const };
  await assert.rejects(
    publishDaily({ runId: run.id, stories: [], sendEmail: true }, writer),
    /FORBIDDEN/,
  );
  const stale = await publishDaily(
    {
      runId: run.id,
      stories: [{ itemId: ready[0].id, revision: 99, useSourcePicture: false }],
      sendEmail: true,
    },
    owner,
  );
  assert.equal(stale.problems[0].code, "REVISION_CONFLICT");
  assert.equal(stale.emailQueued, false);
  const sentTo: string[] = [];
  let refuse = "b@example.com";
  const provider = () => ({
    send: async (message: {
      to: string;
      headers?: Record<string, string>;
      idempotencyKey: string;
    }) => {
      assert.ok(message.headers?.["List-Unsubscribe"]);
      if (message.to === refuse) throw new Error("rate_limit_exceeded");
      sentTo.push(message.to);
      return { providerMessageId: `m-${message.idempotencyKey}` };
    },
  });
  assert.equal(await sendDailyEmail(now, provider, 0), "idle", "no email before approval");

  await skipDailyStory(run.id, ready[1].id, owner);
  const result = await publishDaily(
    { runId: run.id, stories: await request([ready[0]]), sendEmail: true },
    owner,
  );
  assert.deepEqual(result, { published: [ready[0].id], problems: [], emailQueued: true });
  assert.ok(await getPublicStory(draft.slug));
  const later = new Date();
  await sendDailyEmail(later, provider, 0);
  assert.equal(sentTo.length, 2, "the unconfirmed address gets nothing");
  const subscriber = await db.collection("emailSubscribers").findOne({ email: "c@example.com" });
  const token = email.unsubscribeToken(subscriber!.id);
  assert.equal(await email.unsubscribeEmail(token), true);
  refuse = "";
  assert.equal(await sendDailyEmail(later, provider, 0), "idle", "it waits before trying again");
  await sendDailyEmail(new Date(later.getTime() + 2 * 3_600_000), provider, 0);
  assert.deepEqual([...sentTo].sort(), ["a@example.com", "b@example.com", "c@example.com"]);
  const [done] = await store.listDailyRuns(1);
  assert.equal(done.email?.status, "sent");

  const { prepareTopicStory } = await import("../src/modules/daily/pipeline");
  const beforeTopic = (await store.getDailyRun(run.id))!;
  const added = await prepareTopicStory("cybersecurity", { now, tools });
  assert.equal(added.length, 0, "nothing is written when no headline fits");
  await storeFeedEntries(
    sources.find((item) => item.name === "TechMoran")!,
    [
      {
        externalId: "t1",
        title: "Hackers breach a cloud backup company",
        canonicalUrl: "https://news.example.org/hack",
        summary: "A breach.",
        publishedAt: now.toISOString(),
        contentHash: "t1",
      },
    ],
    { status: 200 },
  );
  const [topicItem] = await prepareTopicStory("cybersecurity", { now, tools });
  assert.equal(topicItem.status, "ready");
  const afterTopic = (await store.getDailyRun(run.id))!;
  assert.equal(afterTopic.items.length, beforeTopic.items.length + 1);
  assert.equal(afterTopic.status, "ready");

  const tomorrow = new Date(now.getTime() + 24 * 3_600_000);
  for (const [index, title] of [
    "Ethiopia begins digital passport rollout",
    "Rwanda drones carry blood supplies overnight",
  ].entries())
    await storeFeedEntries(
      sources.find((item) => item.name === "Disrupt Africa")!,
      [
        {
          externalId: `n${index}`,
          title,
          canonicalUrl: `https://news.example.org/next-${index}`,
          summary: title,
          publishedAt: now.toISOString(),
          contentHash: `n${index}`,
        },
      ],
      { status: 200 },
    );
  await store.saveDailySettings({ ...settings, storiesPerDay: 1 }, owner);
  await store.requestDailyRun(owner, tomorrow);
  await runDailyStories(tomorrow, tools);
  const [second] = await store.listDailyRuns(1);
  assert.deepEqual(
    second.items.map((item) => item.status),
    ["ready"],
    "it stops at the chosen number and keeps the rest for later",
  );

  const { sendWaitingConfirmations } = await import("../src/modules/email/messages");
  await db.collection("emailSubscribers").deleteMany({});
  for (const name of ["early", "later"])
    await email.requestEmailSubscription(`${name}@example.com`);
  assert.equal(await email.countWaitingSignups(), 2);
  assert.equal(await email.countActiveSubscribers(), 0, "saved signups are not confirmed");
  const { token: active } = await email.requestEmailSubscription("f@example.com", choices("ai"));
  await email.confirmEmailSubscription(active!);
  const known = await email.requestEmailSubscription("f@example.com", choices("all"));
  const confirmations: { to: string; html: string }[] = [];
  let broken = true;
  const confirmProvider = () => ({
    send: async (message: { to: string; html: string }) => {
      if (broken) throw new Error("refused");
      confirmations.push(message);
      return { providerMessageId: message.to };
    },
  });
  const soon = new Date(Date.now() + 1000);
  assert.equal(await sendWaitingConfirmations(soon, confirmProvider, 0), 0);
  broken = false;
  assert.equal(await sendWaitingConfirmations(soon, confirmProvider, 0), 0, "a retry waits");
  const nextTry = new Date(soon.getTime() + 2 * 3_600_000);
  assert.equal(await sendWaitingConfirmations(nextTry, confirmProvider, 0), 3);
  assert.equal(await sendWaitingConfirmations(nextTry, confirmProvider, 0), 0, "only one each");
  assert.equal(await email.countWaitingSignups(), 0);
  const link = /token=([^"]+)"/.exec(
    confirmations.find((item) => item.to !== "f@example.com")!.html,
  )![1];
  assert.equal((await email.confirmEmailSubscription(link))?.status, "active");
  const change = confirmations.find((item) => item.to === "f@example.com")!;
  const own = decodeURIComponent(/preferences\?token=([^"]+)"/.exec(change.html)![1]);
  assert.equal(own, email.preferencesToken(known.subscriberId!));
  const subscriberF = (await email.subscriberForPreferences(own))!;
  assert.equal(await email.savePreferences(own, subscriberF.requestedPreferences!), true);
  const updated = (await email.subscriberForPreferences(own))!;
  assert.deepEqual(updated.preferences?.topics, ["all"]);
  assert.equal(updated.requestedPreferences, undefined);

  await store.reserveDailyBudget(100 - (await store.dailySpend()));
  await assert.rejects(store.reserveDailyBudget(1), /DAILY_BUDGET_USED/);
  console.log("Daily flow verified.");
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
