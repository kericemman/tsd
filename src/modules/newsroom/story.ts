import { randomUUID } from "node:crypto";
import { z } from "zod";
import { categories } from "@/modules/publication/categories";
import { youtubeBlockAttrs } from "@/modules/publication/youtube";
import type {
  ArticleBlock,
  PublicSource,
  PublishedArticle,
  RichTextPart,
} from "@/modules/publication/repository";
import {
  editorialStatusSchema,
  sourceAuthoritySchema,
  claimStatusSchema,
} from "@/modules/editorial/contracts";

const text = z.string().trim();
const webUrl = z.url().refine((value) => {
  try {
    const protocol = new URL(value).protocol;
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}, "Use an HTTP(S) URL");
const managedMediaPath = z.string().refine((value) => {
  const match = /^\/api\/media\/(.+)$/.exec(value);
  return Boolean(match && z.uuid().safeParse(match[1]).success);
}, "Use a valid managed media reference");
const mediaUrl = z.union([webUrl, managedMediaPath]);
const inlineMark = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bold") }),
  z.object({ type: z.literal("italic") }),
  z.object({ type: z.literal("underline") }),
  z.object({ type: z.literal("strike") }),
  z.object({ type: z.literal("link"), attrs: z.object({ href: webUrl }).passthrough() }),
]);
const inline = z
  .object({
    type: z.literal("text"),
    text: z.string().max(20000),
    marks: z.array(inlineMark).optional(),
  })
  .strict();
const paragraph = z
  .object({ type: z.literal("paragraph"), content: z.array(inline).default([]) })
  .strict();
const heading = z
  .object({
    type: z.literal("heading"),
    attrs: z.object({ level: z.union([z.literal(2), z.literal(3)]) }),
    content: z.array(inline).default([]),
  })
  .strict();
const quote = z
  .object({ type: z.literal("blockquote"), content: z.array(paragraph).min(1) })
  .strict();
const listItem = z
  .object({ type: z.literal("listItem"), content: z.array(paragraph).min(1) })
  .strict();
const list = z
  .object({ type: z.enum(["bulletList", "orderedList"]), content: z.array(listItem).min(1) })
  .strict();
const inlineImage = z
  .object({
    type: z.literal("image"),
    attrs: z.object({
      mediaAssetId: z.uuid(),
      src: managedMediaPath,
      alt: text.max(500),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      caption: text.max(500),
      credit: text.max(300),
    }),
  })
  .strict();
const youtubeBlock = z
  .object({
    type: z.literal("youtube"),
    attrs: youtubeBlockAttrs,
  })
  .strict();
export const editorDocumentSchema = z
  .object({
    type: z.literal("doc"),
    content: z
      .array(z.union([paragraph, heading, quote, list, inlineImage, youtubeBlock]))
      .max(500),
  })
  .strict();
export type EditorDocument = z.infer<typeof editorDocumentSchema>;

const sourceSchema = z.object({
  id: z.uuid(),
  publisher: text.min(1).max(160),
  title: text.min(1).max(300),
  url: webUrl,
  authority: sourceAuthoritySchema,
  accessState: z.enum(["accessible", "restricted", "unavailable", "unknown"]),
  retrievedAt: z.iso.datetime({ offset: true }),
});
const citationSchema = z.object({ blockIndex: z.number().int().nonnegative(), sourceId: z.uuid() });
const claimSchema = z.object({
  id: z.uuid(),
  text: text.min(1).max(1000),
  status: claimStatusSchema,
  important: z.boolean(),
  sourceIds: z.array(z.uuid()),
  confidence: z.number().min(0).max(1).optional(),
  evidence: z
    .array(
      z.object({
        sourceId: z.uuid(),
        relation: z.enum(["supports", "contradicts", "context"]),
        note: text.max(1000).optional(),
      }),
    )
    .max(30)
    .optional(),
});

const storyFieldsSchema = z.object({
  id: z.uuid(),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  headline: text.min(1).max(180),
  standfirst: text.min(1).max(500),
  type: z.enum([
    "news",
    "analysis",
    "explainer",
    "product_update",
    "opportunity",
    "research_report",
  ]),
  category: z
    .string()
    .refine(
      (value) => categories.some((category) => category.slug === value && value !== "latest"),
      "Choose a coverage category",
    ),
  // Keep the historical institutional byline readable while new stories use TSD.
  authorName: z.enum(["Tech Stories Daily Team", "TDAG News Team"]),
  status: editorialStatusSchema,
  revision: z.number().int().positive(),
  document: editorDocumentSchema,
  sources: z.array(sourceSchema).max(100),
  citations: z.array(citationSchema).max(1000),
  claims: z.array(claimSchema).max(500),
  riskLevel: z.enum(["standard", "high"]).optional(),
  hero: z
    .object({
      src: mediaUrl,
      mediaAssetId: z.uuid().optional(),
      alt: text.min(1),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      caption: text.min(1),
      credit: text.min(1),
      rightsStatus: z.enum(["pending", "approved", "rejected", "expired"]),
      originUrl: webUrl.optional(),
      creator: text.max(160).optional(),
      licence: text.max(160).optional(),
      generated: z.boolean().optional(),
      verificationNote: text.max(1000).optional(),
    })
    .optional(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  publishedAt: z.iso.datetime({ offset: true }).optional(),
  scheduledAt: z.iso.datetime({ offset: true }).optional(),
  approvedBy: z.uuid().optional(),
  approvedAt: z.iso.datetime({ offset: true }).optional(),
  correction: z
    .object({ publishedAt: z.iso.datetime({ offset: true }), note: text.min(1) })
    .optional(),
});

/**
 * Empty fields are dropped before reading and saving. MongoDB stores an undefined value as null,
 * which would make the whole story unreadable, for example after the owner rejects it.
 */
export const storyRecordSchema = z.preprocess(
  (record) =>
    record && typeof record === "object" && !Array.isArray(record)
      ? Object.fromEntries(Object.entries(record).filter(([, value]) => value != null))
      : record,
  storyFieldsSchema,
);
export type StoryRecord = z.infer<typeof storyRecordSchema>;

export const storyInputSchema = storyFieldsSchema.pick({
  slug: true,
  headline: true,
  standfirst: true,
  type: true,
  category: true,
  authorName: true,
  document: true,
  sources: true,
  citations: true,
  claims: true,
  riskLevel: true,
  hero: true,
});
export type StoryInput = z.infer<typeof storyInputSchema>;

function prose(parts: { text: string }[]): string {
  return parts.map((part) => part.text).join("");
}
function richParts(
  parts: { text: string; marks?: z.infer<typeof inlineMark>[] }[],
): RichTextPart[] {
  return parts.map((part) => ({
    text: part.text,
    marks: part.marks
      ?.map((mark) => mark.type)
      .filter((mark): mark is "bold" | "italic" | "underline" | "strike" => mark !== "link"),
    href: part.marks?.find((mark) => mark.type === "link")?.attrs.href,
  }));
}

export function storyBlocks(story: StoryRecord): ArticleBlock[] {
  return story.document.content.flatMap((node, index): ArticleBlock[] => {
    const id = `block-${index}`;
    const sourceIds = story.citations
      .filter((citation) => citation.blockIndex === index)
      .map((citation) => citation.sourceId);
    if (node.type === "paragraph") {
      return [
        {
          kind: "paragraph",
          id,
          parts: richParts(node.content).map((part, partIndex) => ({
            ...part,
            sourceIds: partIndex === node.content.length - 1 ? sourceIds : [],
          })),
        },
      ];
    }
    if (node.type === "heading")
      return [{ kind: "heading", id, level: node.attrs.level, text: prose(node.content) }];
    if (node.type === "youtube") return [{ kind: "youtube", id, ...node.attrs }];
    if (node.type === "image")
      return [
        {
          kind: "media",
          id,
          assetId: node.attrs.mediaAssetId,
          src: node.attrs.src,
          alt: node.attrs.alt,
          width: node.attrs.width,
          height: node.attrs.height,
          caption: node.attrs.caption,
          credit: node.attrs.credit,
        },
      ];
    if (node.type === "blockquote")
      return [
        {
          kind: "quote",
          id,
          text: node.content.map((item) => prose(item.content)).join("\n"),
          sourceIds,
        },
      ];
    return [
      {
        kind: "list",
        id,
        ordered: node.type === "orderedList",
        items: node.content.map((item, itemIndex) =>
          richParts(item.content.flatMap((line) => line.content)).map((part, partIndex, parts) => ({
            ...part,
            sourceIds:
              itemIndex === node.content.length - 1 && partIndex === parts.length - 1
                ? sourceIds
                : [],
          })),
        ),
      },
    ];
  });
}

export function toPublishedArticle(story: StoryRecord): PublishedArticle {
  const sourceNumbers = new Map(story.sources.map((source, index) => [source.id, index + 1]));
  const sources: PublicSource[] = story.sources.map((source, index) => ({
    id: source.id,
    number: index + 1,
    publisher: source.publisher,
    title: source.title,
    url: source.url,
    authority:
      source.authority === "primary"
        ? "Primary"
        : source.authority === "trusted_secondary"
          ? "Trusted secondary"
          : "Specialist secondary",
  }));
  const blocks = storyBlocks(story).map((block) =>
    block.kind === "paragraph"
      ? {
          ...block,
          parts: block.parts.map((part) => ({
            ...part,
            sourceIds: part.sourceIds?.filter((id) => sourceNumbers.has(id)),
          })),
        }
      : block,
  );
  const words = blocks
    .map((block) =>
      block.kind === "paragraph"
        ? block.parts.map((part) => part.text).join(" ")
        : block.kind === "heading" || block.kind === "quote"
          ? block.text
          : block.kind === "list"
            ? block.items
                .flat()
                .map((part) => part.text)
                .join(" ")
            : "",
    )
    .join(" ")
    .trim()
    .split(/\s+/).length;
  return {
    id: story.id,
    slug: story.slug,
    headline: story.headline,
    standfirst: story.standfirst,
    type: story.type,
    category: story.category,
    authorName: story.authorName,
    publishedAt: story.publishedAt!,
    updatedAt: story.updatedAt,
    blocks,
    sources,
    topics: [],
    readingMinutes: Math.max(1, Math.ceil(words / 220)),
    hero: story.hero
      ? {
          src: story.hero.src,
          alt: story.hero.alt,
          width: story.hero.width,
          height: story.hero.height,
          caption: story.hero.caption,
          credit: story.hero.credit,
        }
      : undefined,
    correction: story.correction,
  };
}

export function newDraft(input: StoryInput): StoryRecord {
  const now = new Date().toISOString();
  return storyRecordSchema.parse({
    ...input,
    id: randomUUID(),
    status: "draft",
    revision: 1,
    createdAt: now,
    updatedAt: now,
  });
}
