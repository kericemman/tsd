import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { SourceSnapshot } from "./workflow";
import { evidenceReadiness } from "./evidence-review";
export { claimAssessment, evidenceReadiness } from "./evidence-review";

const id = z.uuid();
const time = z.iso.datetime({ offset: true });
const text = (max: number) => z.string().trim().min(1).max(max);
const webUrl = z.url().refine((value) => ["http:", "https:"].includes(new URL(value).protocol));

export const evidenceDocumentSchema = z.object({
  id,
  candidateId: id.optional(),
  url: webUrl,
  title: text(500),
  publisher: text(160),
  authority: z.enum(["primary", "trusted_secondary", "specialist_secondary"]),
  kind: z.enum(["feed_excerpt", "document_extract"]),
  excerpt: text(6000),
  locator: text(300),
  retrievedAt: time,
  addedAt: time,
  addedBy: id,
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
});
export type EvidenceDocument = z.infer<typeof evidenceDocumentSchema>;

export const claimEvidenceSchema = z.object({
  id,
  documentId: id,
  relation: z.enum(["supports", "contradicts", "context"]),
  passage: text(1000),
  locator: text(300),
});
export const evidenceClaimSchema = z.object({
  id,
  text: text(1000),
  important: z.boolean(),
  evidence: z.array(claimEvidenceSchema).max(30),
  addedAt: time,
  addedBy: id,
});
export type EvidenceClaim = z.infer<typeof evidenceClaimSchema>;

export const evidenceTimelineSchema = z.object({
  id,
  at: time,
  precision: z.enum(["exact", "day", "approximate"]),
  description: text(1000),
  documentIds: z.array(id).min(1).max(20),
  addedAt: time,
  addedBy: id,
});

export const sourceRelationshipSchema = z.object({
  id,
  firstDocumentId: id,
  secondDocumentId: id,
  relation: z.enum(["independent", "same_origin", "derivative", "unknown"]),
  basis: text(500),
  addedAt: time,
  addedBy: id,
});

export const evidencePackSchema = z
  .object({
    id,
    jobId: id,
    sourceFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    revisionRequestId: id.optional(),
    version: z.number().int().positive(),
    status: z.enum(["collecting", "ready"]),
    documents: z.array(evidenceDocumentSchema).max(100),
    claims: z.array(evidenceClaimSchema).max(100),
    timeline: z.array(evidenceTimelineSchema).max(100),
    relationships: z.array(sourceRelationshipSchema).max(100),
    createdAt: time,
    updatedAt: time,
    updatedBy: id,
  })
  .superRefine((pack, context) => {
    const documents = new Map(pack.documents.map((document) => [document.id, document]));
    if (documents.size !== pack.documents.length)
      context.addIssue({ code: "custom", message: "Duplicate document ID" });
    for (const claim of pack.claims)
      for (const link of claim.evidence) {
        const document = documents.get(link.documentId);
        if (!document || !document.excerpt.includes(link.passage))
          context.addIssue({ code: "custom", message: "Claim passage is not in its document" });
      }
    for (const item of pack.timeline)
      if (item.documentIds.some((documentId) => !documents.has(documentId)))
        context.addIssue({ code: "custom", message: "Timeline source is missing" });
    for (const relationship of pack.relationships)
      if (
        relationship.firstDocumentId === relationship.secondDocumentId ||
        !documents.has(relationship.firstDocumentId) ||
        !documents.has(relationship.secondDocumentId)
      )
        context.addIssue({ code: "custom", message: "Source relationship is invalid" });
    if (pack.status === "ready" && evidenceReadiness(pack).length)
      context.addIssue({ code: "custom", message: "Evidence pack is not ready" });
  });
export type EvidencePack = z.infer<typeof evidencePackSchema>;

export type EvidenceAction =
  | {
      type: "add_document";
      url: string;
      title: string;
      publisher: string;
      authority: EvidenceDocument["authority"];
      excerpt: string;
      locator: string;
    }
  | { type: "add_claim"; text: string; important: boolean }
  | { type: "remove_claim"; claimId: string }
  | {
      type: "link_claim";
      claimId: string;
      documentId: string;
      relation: "supports" | "contradicts" | "context";
      passage: string;
      locator: string;
    }
  | { type: "unlink_claim"; claimId: string; evidenceId: string }
  | {
      type: "add_timeline";
      at: string;
      precision: "exact" | "day" | "approximate";
      description: string;
      documentIds: string[];
    }
  | { type: "remove_timeline"; timelineId: string }
  | {
      type: "add_relationship";
      firstDocumentId: string;
      secondDocumentId: string;
      relation: "independent" | "same_origin" | "derivative" | "unknown";
      basis: string;
    }
  | { type: "remove_relationship"; relationshipId: string }
  | { type: "remove_document"; documentId: string };

export function documentHash(value: Pick<EvidenceDocument, "url" | "excerpt" | "locator">): string {
  return createHash("sha256")
    .update(`${value.url}\n${value.locator}\n${value.excerpt}`)
    .digest("hex");
}

export function newEvidencePack(input: {
  jobId: string;
  sourceFingerprint: string;
  sources: { snapshot: SourceSnapshot; summary: string }[];
  actorId: string;
  at: string;
}): EvidencePack {
  return evidencePackSchema.parse({
    id: randomUUID(),
    jobId: input.jobId,
    sourceFingerprint: input.sourceFingerprint,
    version: 1,
    status: "collecting",
    documents: input.sources
      .filter(({ summary }) => summary.trim())
      .map(({ snapshot, summary }) => {
        const document = {
          id: randomUUID(),
          candidateId: snapshot.candidateId,
          url: snapshot.url,
          title: snapshot.title,
          publisher: snapshot.publisher,
          authority: snapshot.authority,
          kind: "feed_excerpt" as const,
          excerpt: summary.trim().slice(0, 6000),
          locator: "Collector feed summary",
          retrievedAt: snapshot.detectedAt,
          addedAt: input.at,
          addedBy: input.actorId,
        };
        return { ...document, contentHash: documentHash(document) };
      }),
    claims: [],
    timeline: [],
    relationships: [],
    createdAt: input.at,
    updatedAt: input.at,
    updatedBy: input.actorId,
  });
}

export function evidenceHash(pack: EvidencePack): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        sourceFingerprint: pack.sourceFingerprint,
        ...(pack.revisionRequestId ? { revisionRequestId: pack.revisionRequestId } : {}),
        documents: pack.documents,
        claims: pack.claims,
        timeline: pack.timeline,
        relationships: pack.relationships,
      }),
    )
    .digest("hex");
}

export function applyEvidenceAction(
  pack: EvidencePack,
  action: EvidenceAction,
  actorId: string,
  at: string,
): EvidencePack {
  if (pack.status !== "collecting") throw new Error("EVIDENCE_LOCKED");
  const next = { ...pack, version: pack.version + 1, updatedAt: at, updatedBy: actorId };
  switch (action.type) {
    case "add_document": {
      const document = evidenceDocumentSchema.parse({
        id: randomUUID(),
        kind: "document_extract",
        url: action.url,
        title: action.title,
        publisher: action.publisher,
        authority: action.authority,
        excerpt: action.excerpt,
        locator: action.locator,
        retrievedAt: at,
        addedAt: at,
        addedBy: actorId,
        contentHash: documentHash(action),
      });
      return evidencePackSchema.parse({ ...next, documents: [...pack.documents, document] });
    }
    case "add_claim":
      return evidencePackSchema.parse({
        ...next,
        claims: [
          ...pack.claims,
          evidenceClaimSchema.parse({
            id: randomUUID(),
            text: action.text,
            important: action.important,
            evidence: [],
            addedAt: at,
            addedBy: actorId,
          }),
        ],
      });
    case "remove_claim":
      if (!pack.claims.some((claim) => claim.id === action.claimId))
        throw new Error("CLAIM_NOT_FOUND");
      return evidencePackSchema.parse({
        ...next,
        claims: pack.claims.filter((claim) => claim.id !== action.claimId),
      });
    case "link_claim": {
      const document = pack.documents.find((item) => item.id === action.documentId);
      if (!document || !document.excerpt.includes(action.passage.trim()))
        throw new Error("PASSAGE_NOT_IN_DOCUMENT");
      if (!pack.claims.some((claim) => claim.id === action.claimId))
        throw new Error("CLAIM_NOT_FOUND");
      return evidencePackSchema.parse({
        ...next,
        claims: pack.claims.map((claim) =>
          claim.id === action.claimId
            ? {
                ...claim,
                evidence: [
                  ...claim.evidence,
                  claimEvidenceSchema.parse({
                    id: randomUUID(),
                    documentId: action.documentId,
                    relation: action.relation,
                    passage: action.passage,
                    locator: action.locator,
                  }),
                ],
              }
            : claim,
        ),
      });
    }
    case "unlink_claim": {
      const claim = pack.claims.find((item) => item.id === action.claimId);
      if (!claim || !claim.evidence.some((item) => item.id === action.evidenceId))
        throw new Error("CLAIM_EVIDENCE_NOT_FOUND");
      return evidencePackSchema.parse({
        ...next,
        claims: pack.claims.map((item) =>
          item.id === action.claimId
            ? { ...item, evidence: item.evidence.filter((link) => link.id !== action.evidenceId) }
            : item,
        ),
      });
    }
    case "add_timeline":
      return evidencePackSchema.parse({
        ...next,
        timeline: [
          ...pack.timeline,
          evidenceTimelineSchema.parse({
            id: randomUUID(),
            ...action,
            addedAt: at,
            addedBy: actorId,
          }),
        ],
      });
    case "remove_timeline":
      if (!pack.timeline.some((item) => item.id === action.timelineId))
        throw new Error("TIMELINE_NOT_FOUND");
      return evidencePackSchema.parse({
        ...next,
        timeline: pack.timeline.filter((item) => item.id !== action.timelineId),
      });
    case "add_relationship":
      return evidencePackSchema.parse({
        ...next,
        relationships: [
          ...pack.relationships,
          sourceRelationshipSchema.parse({
            id: randomUUID(),
            ...action,
            addedAt: at,
            addedBy: actorId,
          }),
        ],
      });
    case "remove_relationship":
      if (!pack.relationships.some((item) => item.id === action.relationshipId))
        throw new Error("RELATIONSHIP_NOT_FOUND");
      return evidencePackSchema.parse({
        ...next,
        relationships: pack.relationships.filter((item) => item.id !== action.relationshipId),
      });
    case "remove_document":
      if (!pack.documents.some((item) => item.id === action.documentId))
        throw new Error("DOCUMENT_NOT_FOUND");
      if (
        pack.claims.some((claim) =>
          claim.evidence.some((link) => link.documentId === action.documentId),
        ) ||
        pack.timeline.some((item) => item.documentIds.includes(action.documentId)) ||
        pack.relationships.some(
          (item) =>
            item.firstDocumentId === action.documentId ||
            item.secondDocumentId === action.documentId,
        )
      )
        throw new Error("DOCUMENT_IN_USE");
      return evidencePackSchema.parse({
        ...next,
        documents: pack.documents.filter((item) => item.id !== action.documentId),
      });
  }
}
