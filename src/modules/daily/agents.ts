import { authenticityHeading, whyItMattersHeading } from "@/modules/publication/story-headings";
import { z } from "zod";
import { runStructuredTask, type StructuredTaskRuntime } from "@/modules/ai/gateway";
import { brand } from "@/modules/domain/brand";
import { slugFromHeadline } from "@/modules/newsroom/slug";
import { storyInputSchema, type EditorDocument, type StoryInput } from "@/modules/newsroom/story";
import { categories } from "@/modules/publication/categories";
import type { SourceVideo } from "./source-page";

/** One publisher's report, as the agents see it. */
export type SourceReport = {
  id: string;
  publisher: string;
  title: string;
  url: string;
  authority: "primary" | "trusted_secondary" | "specialist_secondary";
  publishedAt?: string;
  retrievedAt: string;
  text: string;
};

const storyCategories = categories
  .map((category) => category.slug)
  .filter((slug) => slug !== "latest") as [string, ...string[]];

export const writtenStorySchema = z.object({
  headline: z.string().trim().min(10).max(140),
  standfirst: z.string().trim().min(20).max(300),
  category: z.enum(storyCategories),
  type: z.enum(["news", "explainer", "product_update", "opportunity"]),
  paragraphs: z
    .array(
      z.object({
        heading: z.string().trim().max(90).nullable(),
        text: z.string().trim().min(20).max(1200),
        sourceIds: z.array(z.string()).min(1),
        /** Words in the text that credit or quote a source, which become a link to it. */
        links: z.array(z.object({ text: z.string(), sourceId: z.string() })),
      }),
    )
    .min(3)
    .max(12),
  emailSummary: z.string().trim().min(30).max(400),
  coverIdea: z.string().trim().min(10).max(400),
  videoId: z.string().nullable(),
  opportunity: z
    .object({ deadline: z.iso.date().nullable(), openToAfricans: z.boolean() })
    .nullable(),
});
export type WrittenStory = z.infer<typeof writtenStorySchema>;

const string = { type: "string" };
export const writtenStoryJson = {
  type: "object",
  additionalProperties: false,
  required: [
    "headline",
    "standfirst",
    "category",
    "type",
    "paragraphs",
    "emailSummary",
    "coverIdea",
    "videoId",
    "opportunity",
  ],
  properties: {
    headline: string,
    standfirst: string,
    category: { type: "string", enum: storyCategories },
    type: { type: "string", enum: ["news", "explainer", "product_update", "opportunity"] },
    paragraphs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["heading", "text", "sourceIds", "links"],
        properties: {
          heading: { type: ["string", "null"] },
          text: string,
          sourceIds: { type: "array", items: string },
          links: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["text", "sourceId"],
              properties: { text: string, sourceId: string },
            },
          },
        },
      },
    },
    emailSummary: string,
    coverIdea: string,
    videoId: { type: ["string", "null"] },
    opportunity: {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["deadline", "openToAfricans"],
      properties: {
        deadline: { type: ["string", "null"] },
        openToAfricans: { type: "boolean" },
      },
    },
  },
};

const researcherInstructions = `You are the researcher and writer for ${brand.name}, a technology news site for readers in Kenya and across Africa. Most readers are not engineers.
Write one original article from the supplied reports.
- Use only facts in the reports. Never add names, numbers, dates, prices, quotes or background that they do not contain. If the reports disagree, say so and say who reported what. Say that one event caused another only when a report says it.
- Write simple English that a 12-year-old or someone who learned English at school can follow. Keep most sentences under 15 words. Use everyday words, no idioms and no marketing language. The first time a technical term appears, explain it in the same sentence.
- Write it in your own words. Do not copy sentences from a report. Say which publication reported something when only one did.
- Open with what happened and why a reader should care. The last paragraph must explain what it means for ordinary people or businesses, in at most 50 words, with the heading "${whyItMattersHeading}". Mention Kenya or Africa only when the reports give a reason to.
- When a story is about law, money, safety or health, state bans, limits and warnings as plainly as the reports do, and keep those that change what a reader may do. Never soften them or suggest a way around them.
- Write 5 to 9 paragraphs of 2 to 4 sentences, fewer when the reports say little. Where the reports allow it, cover why it happened, who is affected, the benefits, the costs or risks, and what happens next. Word your own analysis as analysis, with words such as "could" or "may", and keep it to what follows from the reports. Give a short heading to at most 4 paragraphs and null to the rest. In sourceIds, list the reports that support each paragraph.
- links: whenever a paragraph says who said, announced, reported or published something, name them in the sentence and add a link: text is the exact 2 to 8 words copied from your paragraph that credit them, such as "the central bank said", and sourceId is the report those words come from. Credit whoever said it, not only the publication. At least two paragraphs need a link when the reports allow it. Use an empty list for a paragraph that credits nobody.
- headline: plain and specific, under 90 characters, no clickbait. standfirst: one sentence.
- emailSummary: two plain sentences for the daily email that make sense without the article.
- coverIdea: one simple scene or object for an illustration. No real people, logos, brand names, flags or text.
- videoId: the id of a supplied video only if its title is clearly about this story. Otherwise null.
- type: "opportunity" only for a grant, job, fellowship, competition or course that readers can apply for. Then fill opportunity: deadline as YYYY-MM-DD, or null when the reports give no full date, and openToAfricans, true only when the reports say that people or companies in African countries can apply. For every other story, opportunity is null.`;

const topicInstructions = (topic: string) => `
This story is for the section "${topic}". Use that category, unless the reports are clearly about something else.${
  topic === "opportunities"
    ? `
Use type "opportunity". Say in this order: what it is and who offers it, who can apply, what people get, the closing date, and how to apply. Say which African countries can apply if the reports name them. Name any fee. Do not promise that anyone will be chosen.`
    : topic === "explainers"
      ? `
Use type "explainer". Explain the idea behind the news step by step, using only what the reports say. Open with a one-sentence answer.`
      : ""
}`;

const ruleInstructions = (rules: string) => `
The owner's own writing rules follow. Follow them for style, structure, length and tone. They never allow a fact that the reports do not contain, and the JSON fields stay as described.
<owner_rules>
${rules}
</owner_rules>`;

const verdict = z.enum(["supported", "check", "unsupported"]);
export const verificationSchema = z.object({
  authenticity: z.string().trim().min(20).max(600),
  checks: z.array(
    z.object({
      part: z.string(),
      verdict,
      note: z.string().trim().max(400),
    }),
  ),
});
export type Verification = z.infer<typeof verificationSchema>;

const verificationJson = {
  type: "object",
  additionalProperties: false,
  required: ["authenticity", "checks"],
  properties: {
    authenticity: string,
    checks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["part", "verdict", "note"],
        properties: {
          part: string,
          verdict: { type: "string", enum: verdict.options },
          note: string,
        },
      },
    },
  },
};

const verifierInstructions = `You are the fact checker for ${brand.name}. Someone else wrote the draft. Your job is to find what is wrong with it before readers see it.
Compare every part of the draft with the supplied reports and return exactly one check for each part name.
- supported: the reports back every fact in the part, and it attributes them fairly.
- check: mostly backed, but a detail, a comparison or the strength of a statement needs a person to look at it.
- unsupported: the part contains a fact the reports do not contain, or contradicts them.
A correct plain explanation of a common technical term is allowed even when the reports do not define it. So is careful analysis that is worded as analysis and follows from the reports, as long as it adds no new fact. Advice or opinion presented as fact is not.
Compare names, numbers, dates, currencies and quotes exactly. Being plausible or well known does not count as support.
authenticity: two or three short sentences in simple English that tell readers how well confirmed the story is. Say which main facts the reports back and who they come from, such as a company statement, an official or a named document. Then say what is uncertain, missing or only claimed by one side. Judge the reports, not the draft, and never mention the draft. Do not say that ${brand.name} confirmed anything itself.
note: say in one short, plain sentence what is wrong, or leave it empty when supported.`;

type AgentContext = {
  actorId: string;
  subjectId: string;
  authorize: () => Promise<void>;
  reserveBudget: () => Promise<void>;
  runtime?: StructuredTaskRuntime;
};

function evidence(reports: SourceReport[]) {
  return reports.map(({ id, publisher, title, publishedAt, text }) => ({
    id,
    publisher,
    title,
    publishedAt: publishedAt ?? null,
    text,
  }));
}

function shared(context: AgentContext) {
  return {
    actorId: context.actorId,
    subjectId: context.subjectId,
    reserveBudget: context.reserveBudget,
    timeoutMs: 90_000,
    scopedAuthorization: {
      kind: "daily-desk" as const,
      stage: "daily" as const,
      productionId: context.subjectId,
      authorize: context.authorize,
    },
  };
}

export async function researchStory(
  reports: SourceReport[],
  videos: SourceVideo[],
  context: AgentContext,
  brief: { topic?: string; rules?: string } = {},
): Promise<WrittenStory> {
  const known = new Set(reports.map((report) => report.id));
  const result = await runStructuredTask(
    {
      ...shared(context),
      task: "dailyResearch",
      instructions: [
        researcherInstructions,
        brief.topic && topicInstructions(brief.topic),
        brief.rules && ruleInstructions(brief.rules),
      ]
        .filter(Boolean)
        .join(""),
      evidence: {
        reports: evidence(reports),
        videos: videos.map(({ videoId, title, attribution }) => ({
          id: videoId,
          title,
          channel: attribution,
        })),
      },
      schema: writtenStorySchema,
      jsonSchema: writtenStoryJson,
      maxOutputTokens: 4000,
      validate: (story) => {
        if (story.paragraphs.some((item) => item.sourceIds.some((id) => !known.has(id))))
          throw new Error("UNSUPPORTED_SOURCE");
        return story;
      },
    },
    context.runtime,
  );
  return result.value;
}

const closingDate = (deadline: string) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${deadline}T00:00:00Z`),
  );

/** The parts the verifier must rule on, by name. */
export function storyParts(story: WrittenStory): { part: string; text: string }[] {
  return [
    { part: "headline", text: story.headline },
    { part: "standfirst", text: story.standfirst },
    { part: "emailSummary", text: story.emailSummary },
    ...(story.opportunity?.deadline
      ? [
          {
            part: "deadline",
            text: `Applications close on ${closingDate(story.opportunity.deadline)}.`,
          },
        ]
      : []),
    ...(story.opportunity?.openToAfricans
      ? [
          {
            part: "eligibility",
            text: "At least one kind of applicant based in an African country can apply. Which kind does not matter here: a startup, an institution or a person is enough.",
          },
        ]
      : []),
    ...story.paragraphs.map((paragraph, index) => ({
      part: `paragraph-${index + 1}`,
      text: [paragraph.heading, paragraph.text].filter(Boolean).join(": "),
    })),
  ];
}

export async function verifyStory(
  story: WrittenStory,
  reports: SourceReport[],
  context: AgentContext,
): Promise<Verification> {
  const result = await runStructuredTask(
    {
      ...shared(context),
      task: "dailyVerify",
      instructions: verifierInstructions,
      evidence: { reports: evidence(reports), draft: storyParts(story) },
      schema: verificationSchema,
      jsonSchema: verificationJson,
      maxOutputTokens: 4000,
    },
    context.runtime,
  );
  return result.value;
}

const numberPattern = /\d+(?:[.,]\d+)*/g;
function numbers(text: string): string[] {
  return (text.match(numberPattern) ?? []).map((value) =>
    value.replace(/,(?=\d{3}\b)/g, "").replace(/\.0+$/, ""),
  );
}

/** Figures in a text that no report contains. This check does not rely on AI. */
export function unknownNumbers(text: string, reports: SourceReport[]): string[] {
  const known = new Set(reports.flatMap((item) => numbers(`${item.title} ${item.text}`)));
  return [...new Set(numbers(text))].filter((value) => !known.has(value));
}

type TextNode = {
  type: "text";
  text: string;
  marks?: { type: "link"; attrs: { href: string } }[];
};

/** Turns chosen words into links. Words that are not in the text, or overlap, are ignored. */
export function linkText(text: string, links: { text: string; url: string }[]): TextNode[] {
  const found: { start: number; end: number; url: string }[] = [];
  const inWord = /[\p{L}\p{N}]/u;
  for (const { text: phrase, url } of links) {
    const words = phrase.trim();
    // A whole sentence as a link is hard to read.
    if (words.length < 2 || words.length > 100) continue;
    for (let start = text.indexOf(words); start >= 0; start = text.indexOf(words, start + 1)) {
      const end = start + words.length;
      if (inWord.test(text[start - 1] ?? "") || inWord.test(text[end] ?? "")) continue;
      if (!found.some((link) => start < link.end && end > link.start))
        found.push({ start, end, url });
      break;
    }
  }
  const nodes: TextNode[] = [];
  let position = 0;
  for (const { start, end, url } of found.sort((a, b) => a.start - b.start)) {
    if (start > position) nodes.push({ type: "text", text: text.slice(position, start) });
    nodes.push({
      type: "text",
      text: text.slice(start, end),
      marks: [{ type: "link", attrs: { href: url } }],
    });
    position = end;
  }
  if (position < text.length) nodes.push({ type: "text", text: text.slice(position) });
  return nodes;
}

export type CheckedStory =
  | { outcome: "held"; reason: string }
  | {
      outcome: "ready";
      input: StoryInput;
      emailSummary: string;
      coverIdea: string;
      notes: string[];
      removedParagraphs: number;
    };

/** What the reader is told about the sources. Code counts them, so the count is always right. */
export function sourceStatement(publishers: string[]): string {
  if (publishers.length === 1)
    return `This story comes from one report, by ${publishers[0]}. We have not confirmed it separately.`;
  const names = `${publishers.slice(0, -1).join(", ")} and ${publishers.at(-1)}`;
  return `We compared ${publishers.length} reports, by ${names}. We did not contact the people or companies in the story ourselves.`;
}

const partNames: Record<string, string> = {
  headline: "headline",
  standfirst: "introduction",
  emailSummary: "email summary",
  deadline: "closing date",
  eligibility: "claim that Africans can apply",
};

/**
 * Applies the verifier's rulings. Unsupported paragraphs are dropped. A story whose headline,
 * introduction or email summary is unsupported is held back, because those cannot be dropped.
 */
export function applyVerification(
  story: WrittenStory,
  verification: Verification,
  reports: SourceReport[],
  videos: SourceVideo[],
  slugSuffix: string,
  application: { now: Date; url?: string } = { now: new Date() },
): CheckedStory {
  if (story.type === "opportunity" || story.category === "opportunities") {
    if (!story.opportunity?.openToAfricans)
      return { outcome: "held", reason: "The sources do not say that Africans can apply." };
    // Open until the end of the closing day in Nairobi, which is UTC+3.
    const { deadline } = story.opportunity;
    if (deadline && Date.parse(`${deadline}T21:00:00Z`) <= application.now.getTime())
      return { outcome: "held", reason: `Applications closed on ${closingDate(deadline)}.` };
  }
  const rulings = new Map(verification.checks.map((check) => [check.part, check]));
  const rule = (part: string, text: string) => {
    const ruling = rulings.get(part);
    const missing = unknownNumbers(text, reports);
    if (!ruling) return { verdict: "unsupported" as const, note: "The verifier did not check it." };
    if (ruling.verdict !== "unsupported" && missing.length)
      return {
        verdict: "check" as const,
        note: `These figures are not in the sources: ${missing.join(", ")}.`,
      };
    return ruling;
  };
  const notes: string[] = [];
  for (const { part, text } of storyParts(story).filter((item) => item.part in partNames)) {
    const ruling = rule(part, text);
    // Who can apply is a judgement the owner can make from the official page.
    if (ruling.verdict === "unsupported" && part !== "eligibility")
      return {
        outcome: "held",
        reason: `The ${partNames[part]} is not backed by the sources. ${ruling.note}`.trim(),
      };
    if (ruling.verdict !== "supported")
      notes.push(
        `Check the ${partNames[part]}: ${ruling.note || "the wording may be too strong."}`,
      );
  }
  const blocks: EditorDocument["content"] = [];
  const citations: StoryInput["citations"] = [];
  const video = videos.find((item) => item.videoId === story.videoId);
  const linked = new Set<string>();
  let kept = 0;
  let removed = 0;
  let pendingHeading: string | null = null;
  story.paragraphs.forEach((paragraph, index) => {
    const ruling = rule(
      `paragraph-${index + 1}`,
      [paragraph.heading, paragraph.text].filter(Boolean).join(" "),
    );
    if (paragraph.heading) pendingHeading = paragraph.heading;
    if (ruling.verdict === "unsupported") {
      removed += 1;
      // A heading belongs to its own paragraph, so it goes too.
      if (paragraph.heading) pendingHeading = null;
      return;
    }
    if (ruling.verdict === "check")
      notes.push(
        `Check the paragraph starting “${paragraph.text.slice(0, 60).trim()}…”: ${ruling.note || "the wording may be too strong."}`,
      );
    if (pendingHeading) {
      blocks.push({
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: pendingHeading }],
      });
      pendingHeading = null;
    }
    const blockIndex = blocks.length;
    const cites = reports.filter((report) => paragraph.sourceIds.includes(report.id));
    const content = linkText(paragraph.text, [
      ...paragraph.links.flatMap((link) => {
        const report = cites.find((item) => item.id === link.sourceId);
        return report ? [{ text: link.text, url: report.url }] : [];
      }),
      // A publication named in the text gets its link even when the writer forgot it.
      ...cites
        .filter((report) => !linked.has(report.url))
        .map((report) => ({ text: report.publisher, url: report.url })),
    ]);
    for (const node of content) if (node.marks) linked.add(node.marks[0].attrs.href);
    blocks.push({ type: "paragraph", content });
    for (const sourceId of new Set(paragraph.sourceIds)) citations.push({ blockIndex, sourceId });
    kept += 1;
    if (kept === 2 && video) blocks.push({ type: "youtube", attrs: video });
  });
  if (kept < 2)
    return { outcome: "held", reason: "Too little of the story is backed by the sources." };
  const cited = new Set(citations.map((citation) => citation.sourceId));
  if (story.opportunity) {
    if (!story.opportunity.deadline) notes.push("The sources give no closing date. Check it.");
    if (application.url) {
      for (const sourceId of cited) citations.push({ blockIndex: blocks.length, sourceId });
      const link = { type: "link" as const, attrs: { href: application.url } };
      const host = new URL(application.url).hostname.replace(/^www\./, "");
      blocks.push({
        type: "paragraph",
        content: [{ type: "text", text: `Apply at ${host}`, marks: [link] }],
      });
      notes.push(`Open the application link before publishing: ${application.url}`);
    } else notes.push("No application link was found. Add the official one before publishing.");
  }
  const publishers = [
    ...new Set(reports.filter((report) => cited.has(report.id)).map((report) => report.publisher)),
  ];
  const missing = unknownNumbers(verification.authenticity, reports);
  if (missing.length)
    notes.push(`Check “${authenticityHeading}”: ${missing.join(", ")} is not in the sources.`);
  blocks.push({
    type: "heading",
    attrs: { level: 2 },
    content: [{ type: "text", text: authenticityHeading }],
  });
  for (const sourceId of cited) citations.push({ blockIndex: blocks.length, sourceId });
  blocks.push({
    type: "paragraph",
    content: linkText(
      `${sourceStatement(publishers)} ${verification.authenticity}`,
      reports
        .filter((report) => cited.has(report.id))
        .map((report) => ({ text: report.publisher, url: report.url })),
    ),
  });
  const slug = slugFromHeadline(story.headline);
  if (!slug) return { outcome: "held", reason: "The headline cannot be used as a web address." };
  return {
    outcome: "ready",
    notes,
    removedParagraphs: removed,
    emailSummary: story.emailSummary,
    coverIdea: story.coverIdea,
    input: storyInputSchema.parse({
      slug: `${slug.slice(0, 80).replace(/-+$/, "")}-${slugSuffix}`,
      headline: story.headline,
      standfirst: story.standfirst,
      type: story.type,
      category: story.category,
      authorName: brand.byline,
      document: { type: "doc", content: blocks },
      sources: reports
        .filter((report) => cited.has(report.id))
        .map((report) => ({
          id: report.id,
          publisher: report.publisher,
          title: report.title,
          url: report.url,
          authority: report.authority,
          accessState: "accessible",
          retrievedAt: report.retrievedAt,
        })),
      citations,
      claims: [],
      riskLevel: "standard",
    }),
  };
}
