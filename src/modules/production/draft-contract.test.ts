import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { buildDraft, draftJsonSchema, draftOutputSchema } from "./draft-contract";
import type { ProductionResearch } from "./research-contract";
import type { EvidencePack } from "./evidence";
import type { MediaPack } from "./media";
import type { VisualPack } from "./visual";

const claimId = randomUUID();
const documentId = randomUUID();
const jobId = randomUUID();
const research = {
  supportedFacts: [
    {
      text: "GitHub expanded secret detection coverage.",
      claimIds: [claimId],
      documentIds: [documentId],
    },
  ],
  kenyaAfricaImpact: {
    status: "not_established",
    text: "No established local effect.",
    claimIds: [],
    documentIds: [],
  },
  risks: [],
} as unknown as ProductionResearch;
const evidence = {
  documents: [
    {
      id: documentId,
      kind: "document_extract",
      title: "Official announcement",
      publisher: "GitHub",
      url: "https://github.blog/example",
      authority: "primary",
      retrievedAt: new Date().toISOString(),
    },
  ],
  claims: [
    {
      id: claimId,
      text: "GitHub expanded secret detection coverage.",
      important: true,
      evidence: [{ documentId, relation: "supports" }],
    },
  ],
} as EvidencePack;
const media = { candidates: [], decision: "no_suitable_media" } as unknown as MediaPack;
const visual = { decision: "not_needed" } as VisualPack;
const output = draftOutputSchema.parse({
  headline: "GitHub expands secret detection",
  standfirst: "GitHub has expanded its secret detection coverage.",
  type: "news",
  category: "cybersecurity",
  sections: [
    { heading: null, text: "GitHub expanded secret detection coverage.", factIndexes: [0] },
  ],
});

test("provider schema requires supporting fact indexes in every section", () => {
  const section = draftJsonSchema.properties.sections.items.properties.factIndexes;
  assert.equal(section.minItems, 1);
  assert.equal(section.maxItems, 8);
  assert.equal(section.items.minimum, 0);
  assert.equal(
    draftOutputSchema.safeParse({
      ...output,
      sections: [{ heading: null, text: "Unsupported paragraph.", factIndexes: [] }],
    }).success,
    false,
  );
});

test("draft maps each paragraph to reviewed evidence and keeps claims unverified", () => {
  const result = buildDraft({ output, research, evidence, media, visual, jobId });
  assert.deepEqual(result.story.citations, [{ blockIndex: 0, sourceId: documentId }]);
  assert.equal(result.story.claims[0].status, "unverified");
  assert.equal(result.story.authorName, "Tech Stories Daily Team");
  assert.equal(result.story.hero, undefined);
  assert.ok(result.warnings.some((item) => item.includes("unverified")));
});

test("draft rejects invented fact indexes and feed-only evidence", () => {
  assert.throws(
    () =>
      buildDraft({
        output: { ...output, sections: [{ text: "Unverified claim.", factIndexes: [2] }] },
        research,
        evidence,
        media,
        visual,
        jobId,
      }),
    /DRAFT_UNSUPPORTED_FACT/,
  );
  const feed = {
    ...evidence,
    documents: [{ ...evidence.documents[0], kind: "feed_excerpt" }],
  } as EvidencePack;
  assert.throws(
    () => buildDraft({ output, research, evidence: feed, media, visual, jobId }),
    /DRAFT_UNREVIEWED_SOURCE/,
  );
});
