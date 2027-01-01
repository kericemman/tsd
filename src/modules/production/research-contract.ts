import { createHash } from "node:crypto";
import { z } from "zod";
import type { EvidencePack } from "./evidence";

const id = z.uuid();
const line = z.string().trim().min(1).max(1000);
const sourceBound = z.strictObject({
  text: line,
  claimIds: z.array(id).min(1).max(12),
  documentIds: z.array(id).min(1).max(12),
});

export const researchSchemaVersion = "production-research-schema-v2";
export const researchOutputSchema = z.strictObject({
  event: sourceBound,
  timeline: z
    .array(z.strictObject({ eventId: id, significance: line }))
    .min(1)
    .max(20),
  supportedFacts: z.array(sourceBound).min(1).max(20),
  contestedFacts: z.array(sourceBound).max(20),
  context: z.array(sourceBound).max(12),
  kenyaAfricaImpact: z.strictObject({
    status: z.enum(["supported", "not_established"]),
    text: line,
    claimIds: z.array(id).max(12),
    documentIds: z.array(id).max(12),
  }),
  previousCoverage: z.array(z.strictObject({ storyId: id, relevance: line })).max(10),
  openQuestions: z.array(line).max(20),
  editorialAngle: sourceBound,
  risks: z.array(line).max(20),
});
export type ResearchOutput = z.infer<typeof researchOutputSchema>;

export function researchEvidenceIssues(evidence: EvidencePack): string[] {
  if (evidence.status !== "ready") return ["Evidence pack is not ready."];
  const reviewed = new Set(
    evidence.documents
      .filter((document) => document.kind === "document_extract")
      .map((document) => document.id),
  );
  if (!reviewed.size)
    return ["Add a reviewed source document extract; collector summaries are leads only."];
  if (
    !evidence.claims.some(
      (claim) =>
        claim.important &&
        claim.evidence.some(
          (link) => link.relation === "supports" && reviewed.has(link.documentId),
        ),
    )
  )
    return ["Link an important claim to a reviewed document extract."];
  return [];
}

export const productionResearchSchema = researchOutputSchema.extend({
  id,
  jobId: id,
  evidencePackId: id,
  evidenceHash: z.string().regex(/^[0-9a-f]{64}$/),
  status: z.literal("advisory_unverified"),
  agentVersion: z.string().min(1),
  model: z.string().min(1),
  promptVersion: z.string().min(1),
  usage: z.object({
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
  }),
  createdAt: z.iso.datetime({ offset: true }),
});
export type ProductionResearch = z.infer<typeof productionResearchSchema>;

export function validateResearchOutput(
  output: ResearchOutput,
  evidence: EvidencePack,
  coverageIds: string[],
): ResearchOutput {
  const value = researchOutputSchema.parse(output);
  const claims = new Map(evidence.claims.map((claim) => [claim.id, claim]));
  const documents = new Set(evidence.documents.map((document) => document.id));
  const timeline = new Set(evidence.timeline.map((event) => event.id));
  const coverage = new Set(coverageIds);
  const check = (
    item: { claimIds: string[]; documentIds: string[] },
    kind: "supported" | "contested" | "any",
  ) => {
    for (const claimId of item.claimIds) {
      const claim = claims.get(claimId);
      if (!claim) throw new Error("UNSUPPORTED_CLAIM_REFERENCE");
      const relations =
        kind === "contested"
          ? ["contradicts"]
          : kind === "supported"
            ? ["supports"]
            : ["supports", "contradicts", "context"];
      if (
        !claim.evidence.some(
          (link) => item.documentIds.includes(link.documentId) && relations.includes(link.relation),
        )
      )
        throw new Error("UNSUPPORTED_FACT_REFERENCE");
    }
    if (item.documentIds.some((documentId) => !documents.has(documentId)))
      throw new Error("UNSUPPORTED_DOCUMENT_REFERENCE");
  };
  check(value.event, "supported");
  value.supportedFacts.forEach((item) => check(item, "supported"));
  value.contestedFacts.forEach((item) => check(item, "contested"));
  value.context.forEach((item) => check(item, "any"));
  check(value.editorialAngle, "supported");
  if (value.timeline.some((item) => !timeline.has(item.eventId)))
    throw new Error("UNSUPPORTED_TIMELINE_REFERENCE");
  if (value.previousCoverage.some((item) => !coverage.has(item.storyId)))
    throw new Error("UNSUPPORTED_COVERAGE_REFERENCE");
  if (value.kenyaAfricaImpact.status === "supported") {
    if (!value.kenyaAfricaImpact.claimIds.length || !value.kenyaAfricaImpact.documentIds.length)
      throw new Error("UNSUPPORTED_IMPACT_REFERENCE");
    check(value.kenyaAfricaImpact, "supported");
  } else if (value.kenyaAfricaImpact.claimIds.length || value.kenyaAfricaImpact.documentIds.length)
    throw new Error("UNSUPPORTED_IMPACT_REFERENCE");
  return value;
}

export function researchHash(research: ProductionResearch): string {
  return createHash("sha256").update(JSON.stringify(research)).digest("hex");
}

const baseResearchJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    event: { $ref: "#/$defs/bound" },
    timeline: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { eventId: { type: "string" }, significance: { type: "string" } },
        required: ["eventId", "significance"],
      },
    },
    supportedFacts: { type: "array", items: { $ref: "#/$defs/bound" } },
    contestedFacts: { type: "array", items: { $ref: "#/$defs/bound" } },
    context: { type: "array", items: { $ref: "#/$defs/bound" } },
    kenyaAfricaImpact: {
      type: "object",
      additionalProperties: false,
      properties: {
        status: { type: "string", enum: ["supported", "not_established"] },
        text: { type: "string" },
        claimIds: { type: "array", items: { type: "string" } },
        documentIds: { type: "array", items: { type: "string" } },
      },
      required: ["status", "text", "claimIds", "documentIds"],
    },
    previousCoverage: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { storyId: { type: "string" }, relevance: { type: "string" } },
        required: ["storyId", "relevance"],
      },
    },
    openQuestions: { type: "array", items: { type: "string" } },
    editorialAngle: { $ref: "#/$defs/bound" },
    risks: { type: "array", items: { type: "string" } },
  },
  required: [
    "event",
    "timeline",
    "supportedFacts",
    "contestedFacts",
    "context",
    "kenyaAfricaImpact",
    "previousCoverage",
    "openQuestions",
    "editorialAngle",
    "risks",
  ],
  $defs: {
    bound: {
      type: "object",
      additionalProperties: false,
      properties: {
        text: { type: "string" },
        claimIds: { type: "array", items: { type: "string" } },
        documentIds: { type: "array", items: { type: "string" } },
      },
      required: ["text", "claimIds", "documentIds"],
    },
  },
} as const;

// Keep provider constraints aligned with the local contract. Whitespace-only text
// still requires the local trim validation.
const boundedIds = (minItems = 0, maxItems = 12) => ({
  type: "array",
  items: { type: "string", format: "uuid" },
  minItems,
  maxItems,
});
const boundedLine = { type: "string", minLength: 1, maxLength: 1000 };
export const researchJsonSchema = {
  ...baseResearchJsonSchema,
  properties: {
    ...baseResearchJsonSchema.properties,
    timeline: {
      ...baseResearchJsonSchema.properties.timeline,
      minItems: 1,
      maxItems: 20,
      items: {
        ...baseResearchJsonSchema.properties.timeline.items,
        properties: { eventId: { type: "string", format: "uuid" }, significance: boundedLine },
      },
    },
    supportedFacts: {
      ...baseResearchJsonSchema.properties.supportedFacts,
      minItems: 1,
      maxItems: 20,
    },
    contestedFacts: { ...baseResearchJsonSchema.properties.contestedFacts, maxItems: 20 },
    context: { ...baseResearchJsonSchema.properties.context, maxItems: 12 },
    kenyaAfricaImpact: {
      ...baseResearchJsonSchema.properties.kenyaAfricaImpact,
      properties: {
        ...baseResearchJsonSchema.properties.kenyaAfricaImpact.properties,
        text: boundedLine,
        claimIds: boundedIds(),
        documentIds: boundedIds(),
      },
    },
    previousCoverage: {
      ...baseResearchJsonSchema.properties.previousCoverage,
      maxItems: 10,
      items: {
        ...baseResearchJsonSchema.properties.previousCoverage.items,
        properties: { storyId: { type: "string", format: "uuid" }, relevance: boundedLine },
      },
    },
    openQuestions: { type: "array", items: boundedLine, maxItems: 20 },
    risks: { type: "array", items: boundedLine, maxItems: 20 },
  },
  $defs: {
    bound: {
      ...baseResearchJsonSchema.$defs.bound,
      properties: { text: boundedLine, claimIds: boundedIds(1), documentIds: boundedIds(1) },
    },
  },
};
