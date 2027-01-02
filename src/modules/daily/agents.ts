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
  type: z.enum(["news", "explainer", "product_update"]),
  paragraphs: z
    .array(
      z.object({
        heading: z.string().trim().max(90).nullable(),
        text: z.string().trim().min(20).max(1200),
        sourceIds: z.array(z.string()).min(1),
      }),
    )
    .min(3)
    .max(9),
  emailSummary: z.string().trim().min(30).max(400),
  coverIdea: z.string().trim().min(10).max(400),
  videoId: z.string().nullable(),
});
export type WrittenStory = z.infer<typeof writtenStorySchema>;

const string = { type: "string" };
const writtenStoryJson = {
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
  ],
  properties: {
    headline: string,
    standfirst: string,
    category: { type: "string", enum: storyCategories },
    type: { type: "string", enum: ["news", "explainer", "product_update"] },
    paragraphs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["heading", "text", "sourceIds"],
        properties: {
          heading: { type: ["string", "null"] },
          text: string,
          sourceIds: { type: "array", items: string },
        },
      },
    },
    emailSummary: string,
    coverIdea: string,
    videoId: { type: ["string", "null"] },
  },
};

const researcherInstructions = `You are the researcher and writer for ${brand.name}, a technology news site for readers in Kenya and across Africa. Most readers are not engineers.
Write one original article from the supplied reports.
- Use only facts in the reports. Never add names, numbers, dates, prices, quotes or background that they do not contain. If the reports disagree, say so and say who reported what.
- Write simple English that a 12-year-old or someone who learned English at school can follow. Keep most sentences under 15 words. Use everyday words, no idioms and no marketing language. The first time a technical term appears, explain it in the same sentence.
- Write it in your own words. Do not copy sentences from a report. Say which publication reported something when only one did.
- Open with what happened and why a reader should care. The last paragraph must explain what it means for ordinary people or businesses, in at most 50 words, with the heading "${whyItMattersHeading}". Mention Kenya or Africa only when the reports give a reason to.
- Write 4 to 7 paragraphs of 2 to 4 sentences. Give a short heading to at most 3 of them and null to the rest. In sourceIds, list the reports that support each paragraph.
- headline: plain and specific, under 90 characters, no clickbait. standfirst: one sentence.
- emailSummary: two plain sentences for the daily email that make sense without the article.
- coverIdea: one simple scene or object for an illustration. No real people, logos, brand names, flags or text.
- videoId: the id of a supplied video only if its title is clearly about this story. Otherwise null.`;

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
A correct plain explanation of a common technical term is allowed even when the reports do not define it. Advice or opinion presented as fact is not.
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
): Promise<WrittenStory> {
  const known = new Set(reports.map((report) => report.id));
  const result = await runStructuredTask(
    {
      ...shared(context),
      task: "dailyResearch",
      instructions: researcherInstructions,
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

/** The parts the verifier must rule on, by name. */
export function storyParts(story: WrittenStory): { part: string; text: string }[] {
  return [
    { part: "headline", text: story.headline },
    { part: "standfirst", text: story.standfirst },
    { part: "emailSummary", text: story.emailSummary },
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
      maxOutputTokens: 3000,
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
): CheckedStory {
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
  for (const { part, text } of storyParts(story).slice(0, 3)) {
    const ruling = rule(part, text);
    if (ruling.verdict === "unsupported")
      return {
        outcome: "held",
        reason: `The ${partNames[part]} is not backed by the sources. ${ruling.note}`.trim(),
      };
    if (ruling.verdict === "check")
      notes.push(
        `Check the ${partNames[part]}: ${ruling.note || "the wording may be too strong."}`,
      );
  }
  const blocks: EditorDocument["content"] = [];
  const citations: StoryInput["citations"] = [];
  const video = videos.find((item) => item.videoId === story.videoId);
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
    blocks.push({ type: "paragraph", content: [{ type: "text", text: paragraph.text }] });
    for (const sourceId of new Set(paragraph.sourceIds)) citations.push({ blockIndex, sourceId });
    kept += 1;
    if (kept === 2 && video) blocks.push({ type: "youtube", attrs: video });
  });
  if (kept < 2)
    return { outcome: "held", reason: "Too little of the story is backed by the sources." };
  const cited = new Set(citations.map((citation) => citation.sourceId));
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
    content: [
      { type: "text", text: `${sourceStatement(publishers)} ${verification.authenticity}` },
    ],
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
