import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { slugFromHeadline } from "@/modules/newsroom/slug";
import { storyInputSchema, type StoryInput } from "@/modules/newsroom/story";
import type { EvidencePack } from "./evidence";
import type { ProductionResearch } from "./research-contract";
import type { MediaPack } from "./media";
import type { VisualPack } from "./visual";
import { brand } from "@/modules/domain/brand";

const id = z.uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
export const draftOutputSchema = z.object({
  headline: text(180),
  standfirst: text(500),
  type: z.enum(["news", "analysis", "explainer"]),
  category: z.enum([
    "ai",
    "africa",
    "kenya",
    "business",
    "startups",
    "products",
    "developers",
    "cybersecurity",
    "explainers",
  ]),
  sections: z
    .array(
      z.object({
        heading: text(100).nullish(),
        text: text(1200),
        factIndexes: z.array(z.number().int().nonnegative()).min(1).max(8),
      }),
    )
    .min(1)
    .max(8),
});
export type DraftOutput = z.infer<typeof draftOutputSchema>;

export const draftJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "standfirst", "type", "category", "sections"],
  properties: {
    headline: { type: "string" },
    standfirst: { type: "string" },
    type: { type: "string", enum: ["news", "analysis", "explainer"] },
    category: {
      type: "string",
      enum: [
        "ai",
        "africa",
        "kenya",
        "business",
        "startups",
        "products",
        "developers",
        "cybersecurity",
        "explainers",
      ],
    },
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["heading", "text", "factIndexes"],
        properties: {
          heading: { type: ["string", "null"] },
          text: { type: "string" },
          factIndexes: {
            type: "array",
            items: { type: "integer", minimum: 0 },
            minItems: 1,
            maxItems: 8,
          },
        },
      },
    },
  },
};

export const draftPackSchema = z.object({
  id,
  jobId: id,
  storyId: id,
  sourceFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  stageInputHash: z.string().regex(/^[0-9a-f]{64}$/),
  output: draftOutputSchema,
  model: text(100),
  promptVersion: text(100),
  factMappings: z.array(
    z.object({
      blockIndex: z.number().int().nonnegative(),
      text: text(1200),
      factIndexes: z.array(z.number().int().nonnegative()),
      documentIds: z.array(id),
    }),
  ),
  suggestedCover: z
    .object({ kind: z.enum(["official", "illustration"]), ref: text(200), note: text(500) })
    .optional(),
  warnings: z.array(text(500)).max(30),
  createdAt: z.iso.datetime({ offset: true }),
});
export type DraftPack = z.infer<typeof draftPackSchema>;

export function draftPackHash(pack: DraftPack): string {
  return createHash("sha256").update(JSON.stringify(pack)).digest("hex");
}

export function buildDraft(input: {
  output: DraftOutput;
  research: ProductionResearch;
  evidence: EvidencePack;
  media: MediaPack;
  visual: VisualPack;
  jobId: string;
  slugSuffix?: string;
}): {
  story: StoryInput;
  mappings: DraftPack["factMappings"];
  warnings: string[];
  suggestedCover?: DraftPack["suggestedCover"];
} {
  const { output, research, evidence, media, visual, jobId } = input;
  const verifiedDocuments = new Map(
    evidence.documents
      .filter((item) => item.kind === "document_extract")
      .map((item) => [item.id, item]),
  );
  const claims = new Map(evidence.claims.map((item) => [item.id, item]));
  const mappings: DraftPack["factMappings"] = [];
  const blocks: StoryInput["document"]["content"] = [];
  const usedFacts = new Set<number>();
  const usedDocuments = new Set<string>();
  for (const section of output.sections) {
    if (section.heading)
      blocks.push({
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: section.heading }],
      });
    const ids = new Set<string>();
    for (const index of section.factIndexes) {
      const fact = research.supportedFacts[index];
      if (!fact) throw new Error("DRAFT_UNSUPPORTED_FACT");
      for (const documentId of fact.documentIds) {
        const document = verifiedDocuments.get(documentId);
        if (!document) throw new Error("DRAFT_UNREVIEWED_SOURCE");
        if (
          !fact.claimIds.some((claimId) =>
            claims
              .get(claimId)
              ?.evidence.some(
                (link) => link.documentId === documentId && link.relation === "supports",
              ),
          )
        )
          throw new Error("DRAFT_UNSUPPORTED_FACT");
        ids.add(documentId);
      }
      usedFacts.add(index);
    }
    if (!ids.size) throw new Error("DRAFT_UNSUPPORTED_FACT");
    const blockIndex = blocks.length;
    blocks.push({ type: "paragraph", content: [{ type: "text", text: section.text }] });
    ids.forEach((id) => usedDocuments.add(id));
    mappings.push({
      blockIndex,
      text: section.text,
      factIndexes: [...new Set(section.factIndexes)],
      documentIds: [...ids],
    });
  }
  if (research.kenyaAfricaImpact.status === "supported") {
    const ids = research.kenyaAfricaImpact.documentIds.filter((id) => verifiedDocuments.has(id));
    if (
      ids.length &&
      research.kenyaAfricaImpact.claimIds.some((claimId) =>
        claims
          .get(claimId)
          ?.evidence.some((link) => ids.includes(link.documentId) && link.relation === "supports"),
      )
    ) {
      blocks.push({
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Kenya and Africa context" }],
      });
      const blockIndex = blocks.length;
      blocks.push({
        type: "paragraph",
        content: [{ type: "text", text: research.kenyaAfricaImpact.text }],
      });
      ids.forEach((id) => usedDocuments.add(id));
      mappings.push({
        blockIndex,
        text: research.kenyaAfricaImpact.text,
        factIndexes: [],
        documentIds: ids,
      });
    }
  }
  const sources = [...usedDocuments].map((id) => {
    const document = verifiedDocuments.get(id)!;
    return {
      id,
      publisher: document.publisher,
      title: document.title.slice(0, 300),
      url: document.url,
      authority: document.authority,
      accessState: "accessible" as const,
      retrievedAt: document.retrievedAt,
    };
  });
  const storyClaims = [...usedFacts].flatMap((index) => {
    const fact = research.supportedFacts[index];
    return fact.claimIds.map((claimId) => {
      const claim = claims.get(claimId)!;
      const sourceIds = [
        ...new Set(
          claim.evidence
            .filter((link) => link.relation === "supports" && usedDocuments.has(link.documentId))
            .map((link) => link.documentId),
        ),
      ];
      return {
        id: randomUUID(),
        text: claim.text,
        status: "unverified" as const,
        important: claim.important,
        sourceIds,
        evidence: sourceIds.map((sourceId) => ({
          sourceId,
          relation: "supports" as const,
          note: "Suggested from reviewed evidence; editor verification required.",
        })),
      };
    });
  });
  const uniqueClaims = [...new Map(storyClaims.map((claim) => [claim.text, claim])).values()];
  const chosen = media.candidates.find(
    (candidate) =>
      candidate.id === media.selectedCandidateId && candidate.rightsStatus === "approved",
  );
  const suggestedCover = chosen
    ? {
        kind: "official" as const,
        ref: chosen.id,
        note: `Approved candidate from ${chosen.publisher}; verify placement and dimensions.`,
      }
    : visual.decision === "conceptual_illustration" && visual.assetId
      ? {
          kind: "illustration" as const,
          ref: visual.assetId,
          note: "Private TSD illustration; public delivery and placement require editor review.",
        }
      : undefined;
  const warnings = [
    "AI draft is unverified. Check every statement and its source before review.",
    ...research.risks.slice(0, 15).map((risk) => risk.slice(0, 500)),
  ];
  const slug = slugFromHeadline(output.headline);
  if (!slug) throw new Error("DRAFT_HEADLINE_INVALID");
  const story = storyInputSchema.parse({
    slug: `${slug.slice(0, 90)}-${(input.slugSuffix ?? jobId).slice(0, 8)}`,
    headline: output.headline,
    standfirst: output.standfirst,
    type: output.type,
    category: output.category,
    authorName: brand.byline,
    document: { type: "doc", content: blocks },
    sources,
    citations: mappings.flatMap((mapping) =>
      mapping.documentIds.map((sourceId) => ({ blockIndex: mapping.blockIndex, sourceId })),
    ),
    claims: uniqueClaims,
    riskLevel: "standard",
  });
  return { story, mappings, warnings, suggestedCover };
}
