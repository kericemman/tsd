import assert from "node:assert/strict";
import test from "node:test";
import { checkStoryQuality } from "@/modules/newsroom/quality";
import { newDraft } from "@/modules/newsroom/story";
import type { MediaAsset } from "@/modules/media/contracts";
import {
  applyVerification,
  linkText,
  storyParts,
  unknownNumbers,
  writtenStoryJson,
  writtenStorySchema,
  type Verification,
  type WrittenStory,
} from "./agents";
import { dailyRunDue, nairobiClock } from "./contracts";
import { renderDailyEmail } from "./newsletter";
import { suitsCover, withSourcePicture } from "./story-picture";
import { readSourcePage } from "./source-page";
import { matchesTopic } from "./topics";
import type { CandidateRecord } from "@/modules/collector/store";
import { rankTrending, sameStory, storyPlace, type TrendInput } from "./trending";

const now = new Date("2027-01-01T06:00:00Z");
let next = 0;
function lead(title: string, sourceName: string, hoursAgo = 2, summary = ""): TrendInput {
  next += 1;
  return {
    id: `c${next}`,
    title,
    summary,
    sourceName,
    sourceId: sourceName,
    canonicalUrl: `https://example.org/${next}`,
    sourceAuthority: "trusted_secondary",
    detectedAt: now.toISOString(),
    publishedAt: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(),
  };
}

test("differently worded headlines about one event count as one trending story", () => {
  assert.ok(
    sameStory(
      "Safaricom launches satellite internet pilot in Turkana",
      "Safaricom to pilot satellite internet for Turkana schools",
    ),
  );
  assert.equal(sameStory("Apple launches new iPad", "Apple launches new Watch in Kenya"), false);
  const ranked = rankTrending(
    [
      lead("Startup raises funding for delivery robots", "A"),
      lead("Safaricom launches satellite internet pilot in Turkana", "B"),
      lead("Safaricom to pilot satellite internet for Turkana schools", "C"),
    ],
    { now, limit: 5 },
  );
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].candidates.length, 2);
  assert.match(ranked[0].reason, /Covered by 2 sources/);
});

test("a story counts as local by what it is about, not by who published it", () => {
  const place = (title: string, summary = "") => storyPlace({ title, summary })?.name;
  const argentina = "Banks block cards after breach at Visa-owned company in Argentina";
  assert.equal(place(argentina), undefined);
  assert.equal(
    place(argentina, `The post ${argentina} appeared first on Tech-ish Kenya.`),
    undefined,
  );
  assert.equal(place("Ugandan startup wins funding"), "East Africa");
  assert.equal(place("M-PESA fees to fall"), "Kenya");
  assert.equal(place("Phone now costs KSh20,000"), "Kenya");
  assert.equal(place("South African banks adopt passkeys"), "Africa");
  assert.equal(place("African-American founders raise more"), undefined);
  const ranked = rankTrending(
    [
      lead(argentina, "Tech-ish"),
      lead("New app helps farmers sell milk", "Engadget", 2, "Farmers in Nakuru are testing it."),
      lead("Nairobi buses accept card payments", "TechCrunch"),
    ],
    { now, limit: 3 },
  );
  assert.deepEqual(
    ranked.map((story) => story.reason),
    [
      "New Kenya story from TechCrunch",
      "New story from Engadget that mentions Kenya",
      "New story from Tech-ish",
    ],
  );
});

test("old, future and already covered stories are left out, and one source cannot fill the day", () => {
  const titles = [
    "Banks adopt passkeys widely",
    "Chip plant opens near Kigali",
    "Browser adds reader mode",
    "Drone rules change tomorrow",
  ];
  const ranked = rankTrending(
    [
      ...titles.map((title) => lead(title, "A")),
      lead("Older story about fibre cables", "B", 80),
      lead("Story dated in the future somehow", "B", -5),
      lead("Mobile money fees fall across Uganda", "B"),
    ],
    { now, limit: 4, covered: ["Mobile money fees fall across Uganda today"] },
  );
  assert.equal(ranked.length, 2);
  assert.ok(ranked.every((story) => story.lead.sourceName === "A"));
});

test("the run starts at the chosen Nairobi hour and recovers from a stopped worker", () => {
  assert.deepEqual(nairobiClock(new Date("2026-12-31T22:30:00Z")), { day: "2027-01-01", hour: 1 });
  const on = { enabled: true, runHour: 9 };
  assert.equal(dailyRunDue(on, null, now), true);
  assert.equal(dailyRunDue({ ...on, runHour: 10 }, null, now), false);
  assert.equal(dailyRunDue({ ...on, enabled: false }, null, now), false);
  const run = { attempts: 1, updatedAt: "2027-01-01T05:50:00Z" };
  assert.equal(dailyRunDue(on, { ...run, status: "running" }, now), false);
  assert.equal(
    dailyRunDue(on, { ...run, status: "running", updatedAt: "2027-01-01T05:30:00Z" }, now),
    true,
  );
  assert.equal(dailyRunDue(on, { ...run, status: "ready" }, now), false);
  const failed = { ...run, status: "failed" as const, nextAttemptAt: "2027-01-01T05:59:00Z" };
  assert.equal(dailyRunDue(on, failed, now), true);
  assert.equal(dailyRunDue(on, { ...failed, attempts: 6 }, now), false);
});

test("a source page gives its article text, lead picture and YouTube videos only", () => {
  const page = readSourcePage(
    `<html><head><meta property="og:image" content="/lead.jpg"><meta content="A mast" property="og:image:alt"></head>
    <body><nav><p>Menu text that is long enough to look like a paragraph.</p></nav>
    <article><p>Safaricom&#8217;s new mast serves <b>1,200</b> homes &amp; two schools in Turkana.</p>
    <script>var a = "<p>script text that must never appear in the article</p>"</script>
    <iframe src="https://www.youtube.com/embed/abcdefghijk?rel=0"></iframe>
    <a href="/apply">Apply tips</a><a href="https://official.example.net/form">Click here to apply</a>
    <iframe src="https://ads.example.com/embed/abcdefghijk"></iframe></article></body></html>`,
    "https://news.example.org/story",
  );
  assert.equal(page.text, "Safaricom’s new mast serves 1,200 homes & two schools in Turkana.");
  assert.deepEqual(page.picture, { url: "https://news.example.org/lead.jpg", alt: "A mast" });
  assert.deepEqual(page.videoIds, ["abcdefghijk"]);
  assert.equal(page.applyUrl, "https://official.example.net/form");
});

const sourceId = "11111111-1111-4111-8111-111111111111";
const reports = [
  {
    id: sourceId,
    publisher: "Example News",
    title: "Safaricom pilots satellite internet",
    url: "https://news.example.org/story",
    authority: "trusted_secondary" as const,
    retrievedAt: now.toISOString(),
    text: "Safaricom will connect 1,200 homes in Turkana. The pilot costs Sh50 million.",
  },
];
const written: WrittenStory = {
  headline: "Safaricom tests satellite internet in Turkana",
  standfirst: "A pilot will bring internet by satellite to homes in the county.",
  category: "kenya",
  type: "news",
  paragraphs: [
    {
      heading: null,
      text: "Safaricom will connect 1,200 homes in Turkana by satellite.",
      sourceIds: [sourceId],
      links: [],
    },
    {
      heading: "What it costs",
      text: "The pilot costs Sh50 million, the report says.",
      sourceIds: [sourceId],
      links: [],
    },
    {
      heading: "What is next",
      text: "The company will cover the whole country by June.",
      sourceIds: [sourceId],
      links: [],
    },
  ],
  emailSummary: "Safaricom is testing satellite internet in Turkana. It will reach 1,200 homes.",
  coverIdea: "A small satellite dish on a village roof",
  videoId: "abcdefghijk",
  opportunity: null,
};
const allSupported = {
  authenticity: "The company announced the pilot. The price comes from one report only.",
  checks: storyParts(written).map(({ part }) => ({
    part,
    verdict: "supported" as const,
    note: "",
  })),
};
const video = [{ videoId: "abcdefghijk", title: "How it works", attribution: "Safaricom" }];

test("unsupported paragraphs are removed with their heading and the rest passes the quality gate", () => {
  const checks = allSupported.checks.map((check) =>
    check.part === "paragraph-3"
      ? { ...check, verdict: "unsupported" as const, note: "No report mentions June." }
      : check,
  );
  const result = applyVerification(written, { ...allSupported, checks }, reports, video, "abc123");
  assert.ok(result.outcome === "ready");
  assert.equal(result.removedParagraphs, 1);
  assert.deepEqual(
    result.input.document.content.map((block) => block.type),
    ["paragraph", "heading", "paragraph", "youtube", "heading", "paragraph"],
  );
  const body = JSON.stringify(result.input.document);
  assert.ok(!body.includes("What is next"));
  assert.ok(
    /by Example News. We have not confirmed it separately\./.test(
      result.input.document.content
        .flatMap((block) => (block.type === "paragraph" ? block.content : []))
        .map((node) => node.text)
        .join(""),
    ),
  );
  assert.equal(
    checkStoryQuality(newDraft(result.input)).filter((issue) => issue.blocking).length,
    0,
  );
});

test("a story is held when its headline is unsupported or the verifier skipped a part", () => {
  const wrong = allSupported.checks.map((check) =>
    check.part === "headline"
      ? { ...check, verdict: "unsupported" as const, note: "Wrong." }
      : check,
  );
  assert.equal(
    applyVerification(written, { ...allSupported, checks: wrong }, reports, [], "a").outcome,
    "held",
  );
  assert.equal(
    applyVerification(
      written,
      { ...allSupported, checks: allSupported.checks.slice(1) },
      reports,
      [],
      "a",
    ).outcome,
    "held",
  );
});

test("figures missing from the sources are flagged even when the verifier passes them", () => {
  assert.deepEqual(unknownNumbers("It reaches 1200 homes for Sh60 million", reports), ["60"]);
  const story = structuredClone(written);
  story.paragraphs[1].text = "The pilot costs Sh60 million, the report says.";
  const result = applyVerification(story, allSupported, reports, [], "a");
  assert.ok(result.outcome === "ready");
  assert.match(result.notes.join(" "), /not in the sources: 60/);
});

test("adding a source picture keeps citations on their own paragraphs", () => {
  const result = applyVerification(written, allSupported, reports, video, "a");
  assert.ok(result.outcome === "ready");
  const asset = {
    id: "22222222-2222-4222-8222-222222222222",
    alt: "A mast",
    credit: "Picture: Example News",
    width: 800,
    height: 500,
  } as MediaAsset;
  const story = withSourcePicture(result.input, asset);
  assert.equal(story.document.content[1].type, "image");
  for (const citation of story.citations)
    assert.equal(story.document.content[citation.blockIndex].type, "paragraph");
  assert.equal(checkStoryQuality(newDraft(story)).filter((issue) => issue.blocking).length, 0);
});

test("the daily email escapes story text and always offers a way out", () => {
  const email = renderDailyEmail(
    {
      day: "2027-01-01",
      stories: [
        {
          headline: 'Chips & "AI" <b>',
          summary: "Plain words.",
          category: "AI",
          section: "ai",
          region: "global",
          url: "https://x.org/a",
        },
        {
          headline: "Second story",
          summary: "More words.",
          category: "Kenya",
          section: "kenya",
          region: "kenya",
          url: "https://x.org/b",
        },
      ],
    },
    "https://x.org/email/unsubscribe?token=t",
    "https://x.org/email/preferences?token=p",
  );
  assert.ok(email.html.includes("https://x.org/email/preferences?token=p"));
  assert.ok(email.html.includes("Chips &amp; &quot;AI&quot; &lt;b&gt;"));
  assert.ok(!email.html.includes("<b>"));
  assert.ok(email.html.includes("https://x.org/email/unsubscribe?token=t"));
  assert.ok(email.text.includes("Unsubscribe: https://x.org/email/unsubscribe?token=t"));
  assert.match(email.html, /Friday/);
});

test("an opportunity needs an open deadline, African applicants and an application link", () => {
  const grant: WrittenStory = {
    ...written,
    category: "opportunities",
    type: "opportunity",
    opportunity: { deadline: "2027-01-24", openToAfricans: true },
  };
  const sources = [{ ...reports[0], text: `${reports[0].text} Deadline: January 24, 2027.` }];
  const checks = storyParts(grant).map(({ part }) => ({
    part,
    verdict: "supported" as const,
    note: "",
  }));
  const check = (story: WrittenStory, url?: string, given: Verification["checks"] = checks) =>
    applyVerification(story, { ...allSupported, checks: given }, sources, [], "a", { now, url });
  const open = check(grant, "https://apply.example.org/form");
  assert.ok(open.outcome === "ready");
  assert.ok(JSON.stringify(open.input.document).includes("Apply at apply.example.org"));
  assert.equal(checkStoryQuality(newDraft(open.input)).filter((issue) => issue.blocking).length, 0);
  assert.ok(!open.notes.join().includes("not in the sources"));
  const closed = { ...grant, opportunity: { deadline: "2026-12-31", openToAfricans: true } };
  assert.equal(check(closed).outcome, "held");
  const others = { ...grant, opportunity: { deadline: null, openToAfricans: false } };
  assert.equal(check(others).outcome, "held");
  const unproven = checks.map((item) =>
    item.part === "eligibility" ? { ...item, verdict: "unsupported" as const } : item,
  );
  const doubtful = check(grant, undefined, unproven);
  assert.ok(doubtful.outcome === "ready" && doubtful.notes.some((note) => /can apply/.test(note)));
});

test("sections are recognised by the headline, and opportunities must be about technology", () => {
  const item = (title: string, topics: string[] = ["kenya"]) =>
    ({ ...lead(title, "A"), topics }) as CandidateRecord;
  assert.ok(matchesTopic(item("M-Pesa payments get cheaper"), "fintech"));
  assert.ok(matchesTopic(item("Hackers breach a hospital group"), "cybersecurity"));
  assert.ok(matchesTopic(item("OpenAI shows a new model"), "ai"));
  assert.ok(!matchesTopic(item("Farmers said rain is late"), "ai"));
  assert.ok(matchesTopic(item("Ugandan startup opens new office"), "africa"));
  const listed = ["opportunities"];
  assert.ok(matchesTopic(item("AfricaTech Prize for African Startups", listed), "opportunities"));
  assert.ok(!matchesTopic(item("AfricaTech Prize for African Startups", listed), "startups"));
  assert.ok(!matchesTopic(item("Journalism Awards for reporters", listed), "opportunities"));
  assert.ok(!matchesTopic(item("20 Hot Tech Jobs Currently Open", listed), "opportunities"));
});

test("the format sent to the AI service names every field the writer must return", () => {
  // The service refuses a strict format whose required and listed fields differ.
  const check = (json: unknown) => {
    if (!json || typeof json !== "object") return;
    const { required, properties } = json as { required?: string[]; properties?: object };
    if (properties) assert.deepEqual(Object.keys(properties).sort(), [...required!].sort());
    Object.values(json).forEach(check);
  };
  check(writtenStoryJson);
  assert.deepEqual(
    Object.keys(writtenStoryJson.properties).sort(),
    Object.keys(writtenStorySchema.shape).sort(),
  );
});

test("words that credit a source link to it inside the paragraph", () => {
  const url = "https://example.org/report";
  assert.deepEqual(linkText("Prices fell, the bank said.", [{ text: "the bank said", url }]), [
    { type: "text", text: "Prices fell, " },
    { type: "text", text: "the bank said", marks: [{ type: "link", attrs: { href: url } }] },
    { type: "text", text: "." },
  ]);
  // Words that are missing, inside another word or already linked change nothing.
  const plain = [{ type: "text" as const, text: "Airtel's Verged prices" }];
  assert.deepEqual(
    linkText("Airtel's Verged prices", [
      { text: "Verge", url },
      { text: "the bank", url },
    ]),
    plain,
  );
  const overlap = linkText("the bank said", [
    { text: "the bank said", url },
    { text: "bank", url },
  ]);
  assert.equal(overlap.length, 1);

  const story = structuredClone(written);
  story.paragraphs[1].links = [
    { text: "the report says", sourceId },
    { text: "Sh50 million", sourceId: "unknown" },
  ];
  const result = applyVerification(story, allSupported, reports, [], "a");
  assert.equal(result.outcome, "ready");
  if (result.outcome !== "ready") return;
  const links = result.input.document.content.flatMap((block) =>
    block.type === "paragraph" ? block.content.filter((node) => node.marks?.length) : [],
  );
  // The second one is the publisher's name in the closing section about the sources.
  assert.deepEqual(
    links.map((node) => node.text),
    ["the report says", reports[0].publisher],
  );
});

test("only a large, wide source picture that is not a logo becomes a cover", () => {
  assert.equal(suitsCover("https://example.org/a.jpg", 1200, 630), true);
  assert.equal(suitsCover("https://example.org/a.jpg", 400, 225), false);
  assert.equal(suitsCover("https://example.org/a.jpg", 1000, 1000), false);
  assert.equal(suitsCover("https://example.org/site-logo.png", 1200, 630), false);
  assert.equal(suitsCover("https://example.org/a.jpg"), false);
});
